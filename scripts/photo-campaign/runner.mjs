#!/usr/bin/env node
/**
 * Resumora fortnightly photo campaign runner (hardened + crash-safe).
 *
 * Schedule: anchored to the first campaign (Dec 4, 2026 09:00 America/Toronto).
 * A cycle is due every 14 days: cycle 2 = Dec 18, cycle 3 = Jan 1, ...
 *
 * Reliability:
 *  - Anchor-based 14-day cadence (no weekly+guard drift).
 *  - Atomic, per-language receipt writes.
 *  - Overlap lock (a second concurrent run exits immediately).
 *  - Resume incomplete cycles using the existing image; skip published languages.
 *  - Upload-intent is recorded BEFORE the upload, so an interrupted upload can be
 *    recovered by searching Facebook for the original post (even without its ID).
 *  - Reconcile intent/uncertain outcomes via Facebook search before any retry;
 *    a missing/ambiguous result stays "uncertain" and is never auto-reposted.
 *  - Read-back verification (HTTP + target account + caption + permalink) before
 *    marking a post "published".
 *
 * The Facebook API + clock + generator are injectable (see runCampaign) so the
 * recovery path can be tested against a mock without creating real posts.
 *
 * Usage:
 *   node runner.mjs            # normal run (idempotent)
 *   node runner.mjs --dry-run  # report what WOULD happen, publish nothing
 */
import {
  readFileSync, writeFileSync, existsSync, mkdirSync, statSync, unlinkSync, renameSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CAMPAIGN_DIR = path.join(ROOT, 'artifacts', 'photo-campaign');
const GEN_SCRIPT = path.join(ROOT, 'scripts', 'photo-campaign', 'gen-photo.py');
const PYTHON = 'C:\\Python313\\python.exe';

const ANCHOR_MS = Date.parse('2026-12-04T09:00:00-05:00'); // America/Toronto (EST)
const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
const RECONCILE_WINDOW_MS = 30 * 60 * 1000; // search window before the intent time

const LANGS = ['en', 'fr', 'es'];
const CAPTIONS = {
  en: 'Your next chapter starts here. Create a CV that tells your story. Discover Resumora: https://resumora.net',
  fr: 'Votre prochain chapitre commence ici. Créez un CV qui raconte votre parcours. Découvrez Resumora : https://resumora.net',
  es: 'Tu próximo capítulo empieza aquí. Crea un currículum que cuente tu historia. Descubre Resumora: https://resumora.net',
};
const PROMPTS = [
  'A professional career photograph, confident business person in a tailored suit at a modern conference table, bright office with large windows, navy blue and gold accent tones, cinematic natural lighting, photorealistic, high quality',
  'A professional woman in business attire reviewing documents at a clean modern desk with a laptop, soft window light, navy and gold brand tones, photorealistic',
  'A job interview scene, two professionals shaking hands in a bright contemporary office, warm confident lighting, navy and gold accents, photorealistic',
  'A career professional standing by a large window in a modern office, city view, natural light, navy suit, cinematic, photorealistic',
  'A team meeting in a contemporary boardroom with a presentation screen and natural light, professional attire, navy and gold tones, photorealistic',
  'A professional at a standing desk presenting at a large monitor, modern office, warm lighting, navy and gold accents, photorealistic',
];

const DRY_RUN = process.argv.includes('--dry-run');

function envVal(name) {
  const env = readFileSync(path.join(ROOT, '.env'), 'utf8');
  const l = env.split(/\r?\n/).map((x) => x.trim()).find((x) => x.startsWith(name + '='));
  return l ? l.split('=').slice(1).join('=').trim() : '';
}

// ---------------------------------------------------------------- pure helpers
function cycleKey(c, l) { return `campaign${String(c).padStart(3, '0')}_${l}`; }
function imgName(c) { return `campaign-${String(c).padStart(3, '0')}.png`; }
function dueCycleFor(anchorMs, nowMs) { return Math.floor((nowMs - anchorMs) / TWO_WEEKS_MS) + 1; }
function isPublished(ledger, c, l) { return ledger[cycleKey(c, l)]?.status === 'published'; }
function allPublished(ledger, c) { return LANGS.every((l) => isPublished(ledger, c, l)); }
function activeCycle(ledger, due) { for (let c = due; c >= 2; c--) if (!allPublished(ledger, c)) return c; return 0; }

/** Normalize whitespace for caption comparison. */
function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
/**
 * Exact caption match. Captions carry a unique, stable campaign-code suffix
 * (`rc{cycle}{lang}`), so an unrelated post sharing only the base ad text can
 * never false-match this upload attempt.
 */
function captionMatches(postMsg, caption) { return norm(postMsg).includes(norm(caption)); }
/** Caption with the unique recovery code appended (searchable correlation token). */
function fullCaption(cycle, lang) { return `${CAPTIONS[lang]}  rc${cycle}${lang}`; }

// ---------------------------------------------------------------- real Facebook API
const realGraph = {
  async upload(pageId, token, imgBuf, filename, caption) {
    const form = new FormData();
    form.append('source', new Blob([imgBuf], { type: 'image/png' }), filename);
    form.append('message', caption);
    form.append('access_token', token);
    const res = await fetch(`https://graph.facebook.com/v21.0/${pageId}/photos`, { method: 'POST', body: form });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || (!j.post_id && !j.id)) return { ok: false, error: `HTTP ${res.status}: ${JSON.stringify(j).slice(0, 200)}` };
    return { ok: true, postId: j.post_id || j.id };
  },
  async readBack(pageId, token, postId) {
    const r = await fetch(`https://graph.facebook.com/v21.0/${postId}?fields=id,permalink_url,message,from{id}&access_token=${token}`);
    if (!r.ok) return { ok: false, error: `read-back HTTP ${r.status}` };
    const j = await r.json().catch(() => ({}));
    if (j.error) return { ok: false, error: `read-back ${j.error.message || ''}` };
    return { ok: true, id: j.id, permalink_url: j.permalink_url, message: j.message, fromId: j.from?.id };
  },
  async search(pageId, token, caption, sinceMs) {
    const r = await fetch(`https://graph.facebook.com/v21.0/${pageId}/feed?fields=id,message,permalink_url,created_time&limit=50&access_token=${token}`);
    if (!r.ok) return { ok: false, error: `search HTTP ${r.status}` };
    const j = await r.json().catch(() => ({}));
    if (j.error) return { ok: false, error: `search ${j.error.message || ''}` };
    return { ok: true, posts: (j.data || []) };
  },
};

// ---------------------------------------------------------------- reconcile
/**
 * Find the original post for a prior intent/uncertain attempt by searching
 * Facebook for the caption within a window around the intent time.
 * Returns { status: 'published'|'uncertain', postId?, url?, reason? }.
 */
async function reconcileIntent(graph, pageId, token, caption, intentAt) {
  const since = Date.parse(intentAt) - RECONCILE_WINDOW_MS;
  const res = await graph.search(pageId, token, caption, since);
  if (!res.ok) return { status: 'uncertain', reason: 'search_unavailable' };
  const matches = res.posts.filter((p) => captionMatches(p.message, caption) && Date.parse(p.created_time) >= since);
  if (matches.length === 1) return { status: 'published', postId: matches[0].id, url: matches[0].permalink_url };
  if (matches.length === 0) return { status: 'uncertain', reason: 'not_found_yet' };
  return { status: 'uncertain', reason: 'ambiguous', count: matches.length };
}

// ---------------------------------------------------------------- core (injectable)
/**
 * @param {object} deps
 * @param {object} deps.graph  { upload, readBack, search } — Facebook API
 * @param {() => number} deps.now  current epoch ms
 * @param {boolean} deps.dryRun
 * @param {() => Promise<void>} deps.generate  (imgPath, prompt) => writes the image
 * @param {string} deps.campaignDir  state dir (ledger / cycle / lock / images)
 * @param {string} deps.token  FACEBOOK_PAGE_ACCESS_TOKEN
 * @param {string} deps.pageId  FACEBOOK_PAGE_ID
 * @param {(m: string) => void} [deps.log]
 */
async function runCampaign(deps) {
  const { graph, now, dryRun, generate, campaignDir, token, pageId } = deps;
  const log = deps.log || ((m) => console.log(m));
  const LEDGER = path.join(campaignDir, 'photo-ledger.json');
  const CYCLE = path.join(campaignDir, 'cycle.txt');
  const LOCK = path.join(campaignDir, '.lock');

  const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {});
  const atomicWrite = (p, text) => { const tmp = p + '.tmp'; writeFileSync(tmp, text); renameSync(tmp, p); };
  const saveLedger = (l) => atomicWrite(LEDGER, JSON.stringify(l, null, 2));

  // Overlap protection.
  if (existsSync(LOCK)) {
    const age = now() - statSync(LOCK).mtimeMs;
    if (age < 60 * 60 * 1000) { log('[runner] locked — another run in progress'); return { result: 'locked' }; }
    unlinkSync(LOCK);
  }
  writeFileSync(LOCK, 'locked');

  try {
    mkdirSync(campaignDir, { recursive: true });
    const ledger = readJson(LEDGER);
    const due = dueCycleFor(ANCHOR_MS, now());
    log(`[runner] dueCycle=${due}${dryRun ? ' (DRY RUN)' : ''}`);

    if (due < 2) { log('[runner] cycle 1 is the manual baseline — nothing due'); return { result: 'not_due' }; }

    const active = activeCycle(ledger, due);
    if (!active) { log(`[runner] all cycles ≤ ${due} complete — nothing to do`); return { result: 'nothing_due' }; }

    const imgPath = path.join(campaignDir, imgName(active));
    const prompt = PROMPTS[(active - 1) % PROMPTS.length];
    log(`[runner] active cycle ${active}`);

    if (!existsSync(imgPath)) {
      if (dryRun) {
        log(`[dry-run] would generate ${imgName(active)}`);
      } else {
        await generate(imgPath, prompt);
        if (!existsSync(imgPath)) { log('[runner] generation failed'); return { result: 'gen_failed' }; }
      }
    } else {
      log(`[runner] reusing existing image ${imgName(active)}`);
    }

    for (const lang of LANGS) {
      const key = cycleKey(active, lang);
      const caption = fullCaption(active, lang);
      let rec = ledger[key];

      if (rec && rec.status === 'published') { log(`${key}: already published — skip`); continue; }

      // Reconcile a prior intent/uncertain attempt before anything else.
      if (rec && (rec.status === 'intent' || rec.status === 'uncertain')) {
        const r = await reconcileIntent(graph, pageId, token, caption, rec.intentAt || rec.at);
        if (r.status === 'published') {
          ledger[key] = { ...rec, status: 'published', postId: r.postId, url: r.url, reconciledAt: new Date(now()).toISOString() };
          saveLedger(ledger);
          log(`${key}: RECONCILED → published ${r.url}`);
          continue;
        }
        ledger[key] = { ...rec, status: 'uncertain', reason: r.reason, lastReconcileAt: new Date(now()).toISOString() };
        saveLedger(ledger);
        log(`${key}: UNCERTAIN (${r.reason}) — not reposting`);
        continue;
      }

      if (dryRun) { log(`[dry-run] would publish ${key}: "${caption.slice(0, 40)}..."`); continue; }

      // Record the upload intent BEFORE sending, so an interrupted upload is recoverable.
      const intentRec = {
        platform: 'facebook', lang, kind: 'photo', image: imgName(active), cycle: active,
        pageId, intentId: key, status: 'intent', intentAt: new Date(now()).toISOString(),
      };
      ledger[key] = intentRec;
      saveLedger(ledger); // atomic — durable before the network call

      const up = await graph.upload(pageId, token, readFileSync(imgPath), imgName(active), caption);
      if (!up.ok) {
        ledger[key] = { ...intentRec, status: 'failed', error: up.error, at: new Date(now()).toISOString() };
        saveLedger(ledger);
        log(`${key}: FAILED ${up.error}`);
        continue;
      }

      const rb = await graph.readBack(pageId, token, up.postId);
      if (rb.ok && rb.fromId === pageId && rb.permalink_url && captionMatches(rb.message, caption)) {
        ledger[key] = { ...intentRec, status: 'published', postId: up.postId, url: rb.permalink_url, at: new Date(now()).toISOString() };
        saveLedger(ledger);
        log(`${key}: PUBLISHED ${rb.permalink_url}`);
      } else {
        ledger[key] = { ...intentRec, status: 'uncertain', postId: up.postId, reason: rb.error || 'readback_unavailable', at: new Date(now()).toISOString() };
        saveLedger(ledger);
        log(`${key}: UNCERTAIN (${rb.error || 'readback unavailable'}) — recorded for reconciliation`);
      }
    }

    let completed = 0;
    for (let c = 1; c <= due; c++) if (allPublished(ledger, c)) completed = c;
    atomicWrite(CYCLE, String(completed));
    log(`[runner] done. last completed cycle = ${completed}`);
    return { result: 'ok', ledger, active };
  } finally {
    try { unlinkSync(LOCK); } catch { /* ignore */ }
  }
}

// ---------------------------------------------------------------- real entry point
function realGenerate(imgPath, prompt) {
  return new Promise((resolve, reject) => {
    const r = spawnSync(PYTHON, [GEN_SCRIPT, prompt, imgPath], { cwd: ROOT, encoding: 'utf8', timeout: 45 * 60 * 1000 });
    if (r.status === 0) resolve();
    else reject(new Error((r.stderr || r.stdout || '').slice(0, 400)));
  });
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('runner.mjs')) {
  runCampaign({
    graph: realGraph,
    now: Date.now,
    dryRun: DRY_RUN,
    generate: realGenerate,
    campaignDir: CAMPAIGN_DIR,
    token: envVal('FACEBOOK_PAGE_ACCESS_TOKEN'),
    pageId: envVal('FACEBOOK_PAGE_ID'),
  }).then((r) => { if (r.result === 'gen_failed') process.exit(1); }).catch((e) => { console.error('[runner] error', e); process.exit(1); });
}

export {
  dueCycleFor, ANCHOR_MS, TWO_WEEKS_MS, cycleKey, imgName, isPublished, allPublished,
  activeCycle, captionMatches, fullCaption, reconcileIntent, runCampaign, realGraph,
  LANGS, CAPTIONS,
};

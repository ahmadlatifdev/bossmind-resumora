#!/usr/bin/env node
/**
 * Resumora fortnightly photo campaign runner (hardened).
 *
 * Schedule: anchored to the first campaign (Dec 4, 2026 09:00 America/Toronto).
 * A cycle is due every 14 days: cycle 2 = Dec 18, cycle 3 = Jan 1, ...
 *
 * Reliability:
 *  - Anchor-based 14-day cadence (no weekly+guard drift).
 *  - Atomic, per-language receipt writes (a crash never loses a successful post).
 *  - Overlap lock (a second concurrent run exits immediately).
 *  - Resume incomplete cycles using the existing image; skip published languages.
 *  - Reconcile "uncertain" outcomes via read-back before any repost.
 *  - Read-back verification (HTTP + target account + caption + permalink) before
 *    marking a post "published".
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
const LEDGER = path.join(CAMPAIGN_DIR, 'photo-ledger.json');
const CYCLE = path.join(CAMPAIGN_DIR, 'cycle.txt');
const LOCK = path.join(CAMPAIGN_DIR, '.lock');
const GEN_SCRIPT = path.join(ROOT, 'scripts', 'photo-campaign', 'gen-photo.py');

// Absolute interpreter paths (verified on this machine).
const PYTHON = 'C:\\Python313\\python.exe';

const ANCHOR_MS = Date.parse('2026-12-04T09:00:00-05:00'); // America/Toronto (EST)
const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;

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

function readJson(p) { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {}; }
function atomicWrite(p, text) { const tmp = p + '.tmp'; writeFileSync(tmp, text); renameSync(tmp, p); }
function saveLedger(ledger) { atomicWrite(LEDGER, JSON.stringify(ledger, null, 2)); }
function cycleKey(c, l) { return `campaign${String(c).padStart(3, '0')}_${l}`; }
function imgName(c) { return `campaign-${String(c).padStart(3, '0')}.png`; }

/** Pure: which 14-day cycle is due at `nowMs` for a given anchor. */
function dueCycleFor(anchorMs, nowMs) {
  return Math.floor((nowMs - anchorMs) / TWO_WEEKS_MS) + 1;
}
function isPublished(ledger, c, l) { return ledger[cycleKey(c, l)]?.status === 'published'; }
function allPublished(ledger, c) { return LANGS.every((l) => isPublished(ledger, c, l)); }

/** Verify a post exists and matches (read-back), before trusting it as published. */
async function verifyPost(token, pageId, postId, caption) {
  const r = await fetch(
    `https://graph.facebook.com/v21.0/${postId}?fields=id,permalink_url,message,from{id}&access_token=${token}`
  );
  if (!r.ok) return { ok: false, error: `read-back HTTP ${r.status}` };
  const j = await r.json().catch(() => ({}));
  if (j.error) return { ok: false, error: `read-back ${j.error.message || ''}` };
  const fromId = j.from?.id;
  const permalink = j.permalink_url;
  const msg = (j.message || '').trim();
  if (fromId !== pageId) return { ok: false, error: `from ${fromId} != page ${pageId}` };
  if (!permalink) return { ok: false, error: 'no permalink returned' };
  const want = caption.replace(/\s+/g, ' ').trim().slice(0, 60);
  const got = msg.replace(/\s+/g, ' ').trim();
  if (!got.includes(want.slice(0, 40))) return { ok: false, error: `caption mismatch: "${got.slice(0, 50)}"` };
  return { ok: true, url: permalink, id: j.id };
}

async function publishOne(token, pageId, imgPath, lang, caption) {
  const form = new FormData();
  form.append('source', new Blob([readFileSync(imgPath)], { type: 'image/png' }), path.basename(imgPath));
  form.append('message', caption);
  form.append('access_token', token);
  const res = await fetch(`https://graph.facebook.com/v21.0/${pageId}/photos`, { method: 'POST', body: form });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || (!j.post_id && !j.id)) {
    return { ok: false, error: `HTTP ${res.status}: ${JSON.stringify(j).slice(0, 200)}` };
  }
  return { ok: true, postId: j.post_id || j.id };
}

async function main() {
  // Overlap protection.
  if (existsSync(LOCK)) {
    const age = Date.now() - statSync(LOCK).mtimeMs;
    if (age < 60 * 60 * 1000) { console.log('[runner] locked — another run in progress'); return; }
    unlinkSync(LOCK); // stale
  }
  writeFileSync(LOCK, String(process.pid));

  try {
    mkdirSync(CAMPAIGN_DIR, { recursive: true });
    const ledger = readJson(LEDGER);
    const due = dueCycleFor(ANCHOR_MS, Date.now());
    console.log(`[runner] now=${new Date().toISOString()} dueCycle=${due}${DRY_RUN ? ' (DRY RUN)' : ''}`);

    if (due < 2) { console.log('[runner] cycle 1 is the manual baseline — nothing due'); return; }

    // Active cycle = highest incomplete cycle <= due (resume crash, no catch-up burst).
    let active = 0;
    for (let c = due; c >= 2; c--) if (!allPublished(ledger, c)) { active = c; break; }
    if (!active) { console.log(`[runner] all cycles ≤ ${due} complete — nothing to do`); return; }

    const imgPath = path.join(CAMPAIGN_DIR, imgName(active));
    const prompt = PROMPTS[(active - 1) % PROMPTS.length];
    console.log(`[runner] active cycle ${active} (prompt: ${prompt.slice(0, 60)}...)`);

    // Generate only if the image is missing (resume reuses the existing one).
    if (!existsSync(imgPath)) {
      if (DRY_RUN) {
        console.log(`[dry-run] would generate ${imgName(active)}`);
      } else {
        const gen = spawnSync(PYTHON, [GEN_SCRIPT, prompt, imgPath], { cwd: ROOT, encoding: 'utf8', timeout: 45 * 60 * 1000 });
        if (gen.status !== 0 || !existsSync(imgPath)) {
          console.error('[runner] generation failed:', (gen.stderr || gen.stdout || '').slice(0, 400));
          return;
        }
        console.log('[runner] generated', imgPath);
      }
    } else {
      console.log('[runner] reusing existing image', imgName(active));
    }

    const token = envVal('FACEBOOK_PAGE_ACCESS_TOKEN');
    const pageId = envVal('FACEBOOK_PAGE_ID');
    if (!DRY_RUN && (!token || !pageId)) { console.error('[runner] FB credentials missing'); return; }

    for (const lang of LANGS) {
      const key = cycleKey(active, lang);
      const rec = ledger[key];

      if (rec && rec.status === 'published') { console.log(`${key}: already published — skip`); continue; }

      // Reconcile an uncertain prior attempt (verify read-back; never blind-repost).
      if (rec && (rec.status === 'uncertain' || rec.status === 'failed') && rec.postId) {
        const v = await verifyPost(token, pageId, rec.postId, CAPTIONS[lang]);
        if (v.ok) {
          ledger[key] = { ...rec, status: 'published', url: v.url, verifiedAt: new Date().toISOString() };
          saveLedger(ledger);
          console.log(`${key}: RECONCILED → published ${v.url}`);
          continue;
        }
        console.log(`${key}: prior post not found — will (re)publish`);
      }

      if (DRY_RUN) { console.log(`[dry-run] would publish ${key}: "${CAPTIONS[lang].slice(0, 40)}..."`); continue; }

      const pub = await publishOne(token, pageId, imgPath, lang, CAPTIONS[lang]);
      if (!pub.ok) {
        ledger[key] = { platform: 'facebook', lang, kind: 'photo', image: imgName(active), cycle: active, status: 'failed', error: pub.error, at: new Date().toISOString() };
        saveLedger(ledger);
        console.log(`${key}: FAILED ${pub.error}`);
        continue;
      }
      const v = await verifyPost(token, pageId, pub.postId, CAPTIONS[lang]);
      if (v.ok) {
        ledger[key] = { platform: 'facebook', lang, kind: 'photo', image: imgName(active), cycle: active, status: 'published', postId: pub.postId, url: v.url, at: new Date().toISOString() };
        saveLedger(ledger); // atomic, per-language, immediate
        console.log(`${key}: PUBLISHED ${v.url}`);
      } else {
        ledger[key] = { platform: 'facebook', lang, kind: 'photo', image: imgName(active), cycle: active, status: 'uncertain', postId: pub.postId, error: v.error, at: new Date().toISOString() };
        saveLedger(ledger);
        console.log(`${key}: UNCERTAIN (${v.error}) — recorded for reconciliation`);
      }
    }

    let completed = 0;
    for (let c = 1; c <= due; c++) if (allPublished(ledger, c)) completed = c;
    atomicWrite(CYCLE, String(completed));
    console.log(`[runner] done. last completed cycle = ${completed}`);
  } finally {
    try { unlinkSync(LOCK); } catch { /* ignore */ }
  }
}

main().catch((e) => { console.error('[runner] error', e); process.exit(1); });

export { dueCycleFor, ANCHOR_MS, TWO_WEEKS_MS, cycleKey, imgName, isPublished, allPublished };

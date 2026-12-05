#!/usr/bin/env node
/**
 * Local Facebook photo campaign. Publishing is deliberately conservative:
 * a durable submitting record is written BEFORE dispatch; an unknown outcome
 * blocks automatic resubmission, including when no remote ID was returned.
 * This cannot provide exactly-once execution across a filesystem and Facebook.
 */
import {
  readFileSync, writeFileSync, existsSync, mkdirSync, openSync, closeSync,
  fsyncSync, renameSync, unlinkSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireLock } from './lock.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TIME_ZONE = 'America/Toronto';
const ANCHOR_MS = Date.parse('2026-12-04T09:00:00-05:00');
const TWO_WEEKS_MS = 14 * 86400000; // compatibility export; NOT used for timezone scheduling
const EXPECTED_PAGE_ID = '1029999840194518';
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
const cycleKey = (c, l) => 'campaign' + String(c).padStart(3, '0') + '_' + l;
const imgName = (c) => 'campaign-' + String(c).padStart(3, '0') + '.png';
const isPublished = (ledger, c, l) => ledger[cycleKey(c, l)]?.status === 'published';
const allPublished = (ledger, c) => LANGS.every((l) => isPublished(ledger, c, l));
const clone = (value) => structuredClone(value);
const normalizeText = (value) => String(value || '').replace(/\s+/g, ' ').trim();

/** Only legacy intent records used a public rc{cycle}{lang} caption suffix. */
function expectedCaption(record, cycle, lang) {
  if (typeof record?.caption === 'string' && record.caption.trim()) return record.caption;
  if (record?.intentId || record?.intentAt) return CAPTIONS[lang] + '  rc' + cycle + lang;
  return CAPTIONS[lang];
}

function localParts(ms, timeZone = TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  return Object.fromEntries(parts.filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
}
const dayNumber = (p) => Math.floor(Date.UTC(p.year, p.month - 1, p.day) / 86400000);
const wallSeconds = (p) => p.hour * 3600 + p.minute * 60 + p.second;

/** Calendar fortnights at the anchor's Toronto wall-clock time, including DST. */
function dueCycleFor(anchorMs, nowMs, timeZone = TIME_ZONE) {
  const a = localParts(anchorMs, timeZone), n = localParts(nowMs, timeZone);
  const days = dayNumber(n) - dayNumber(a);
  let result = Math.floor(days / 14) + 1;
  if (days % 14 === 0 && wallSeconds(n) < wallSeconds(a)) result--;
  return result;
}
function cycleDueAt(cycle, anchorMs = ANCHOR_MS, timeZone = TIME_ZONE) {
  const a = localParts(anchorMs, timeZone);
  const day = new Date((dayNumber(a) + (cycle - 1) * 14) * 86400000);
  const desired = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), a.hour, a.minute, a.second);
  let guess = desired;
  for (let i = 0; i < 4; i++) {
    const p = localParts(guess, timeZone);
    const represented = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    if (represented === desired) return guess;
    guess += desired - represented;
  }
  throw new Error('Could not resolve the local campaign boundary');
}
function startedCycles(ledger) {
  return [...new Set(Object.keys(ledger).flatMap((key) => {
    const match = /^campaign(\d+)_(en|fr|es)$/.exec(key);
    return match && ledger[key] && typeof ledger[key] === 'object' ? [Number(match[1])] : [];
  }))].sort((a, b) => a - b);
}

/** Preserve legacy receipts verbatim; schedule metadata lives in its own key. */
function migrateLedger(input) {
  const ledger = clone(input || {});
  if (!ledger._campaign) ledger._campaign = { schemaVersion: 2, activeCycle: null, skippedThrough: 1 };
  if (ledger._campaign.schemaVersion !== 2) throw new Error('Unsupported campaign ledger version');
  return ledger;
}
/** Resume actually started work; never invent work for missed, unstarted cycles. */
function selectCycle(ledger, due) {
  if (due < 2) return { cycle: null, reason: 'baseline_not_due' };
  const started = startedCycles(ledger);
  const active = ledger._campaign?.activeCycle;
  if (active && !allPublished(ledger, active)) {
    return active <= due ? { cycle: active, reason: 'resume_active' } : { cycle: null, reason: 'clock_before_active_cycle' };
  }
  const incomplete = started.find((c) => c >= 2 && c <= due && !allPublished(ledger, c));
  if (incomplete) return { cycle: incomplete, reason: 'resume_legacy_started' };
  if (allPublished(ledger, due)) return { cycle: null, reason: 'current_cycle_complete' };
  if (started.some((c) => c > due)) return { cycle: null, reason: 'clock_before_recorded_cycle' };
  if (due <= (ledger._campaign?.skippedThrough || 1)) return { cycle: null, reason: 'cycle_previously_skipped' };
  return { cycle: due, reason: 'start_current_cycle' };
}
function atomicWrite(file, text) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.' + randomUUID() + '.tmp';
  let fd;
  try {
    fd = openSync(temporary, 'wx', 0o600);
    writeFileSync(fd, text);
    fsyncSync(fd);
    closeSync(fd); fd = undefined;
    renameSync(temporary, file);
    // Directory fsync is available on Unix; Windows disallows directory handles.
    if (process.platform !== 'win32') {
      const dir = openSync(path.dirname(file), 'r');
      try { fsyncSync(dir); } finally { closeSync(dir); }
    }
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}
function createFileStore(directory) {
  const ledgerFile = path.join(directory, 'photo-ledger.json');
  return {
    read: () => existsSync(ledgerFile) ? JSON.parse(readFileSync(ledgerFile, 'utf8')) : {},
    save: (ledger) => atomicWrite(ledgerFile, JSON.stringify(ledger, null, 2)),
    imagePath: (cycle) => path.join(directory, imgName(cycle)),
    imageExists: (cycle) => existsSync(path.join(directory, imgName(cycle))),
    imageHash: (cycle) => createHash('sha256').update(readFileSync(path.join(directory, imgName(cycle)))).digest('hex'),
    complete: (cycle) => atomicWrite(path.join(directory, 'cycle.txt'), String(cycle)),
  };
}

/** Entire HTTP exchange, including the body, has a bounded deadline. */
async function requestJson(fetchImpl, url, init, timeoutMs = 30000) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('Provider request timed out; outcome is unknown'));
    }, timeoutMs);
  });
  try {
    return await Promise.race([deadline, (async () => {
      const response = await fetchImpl(url, { ...init, signal: controller.signal, redirect: 'error' });
      const body = await response.json().catch(() => null);
      return { response, body };
    })()]);
  } finally { clearTimeout(timer); }
}
function createFacebookPublisher({ fetchImpl = fetch, timeoutMs = 30000, graphVersion = 'v21.0' } = {}) {
  const graph = 'https://graph.facebook.com/' + graphVersion;
  return {
    async publish({ token, pageId, imagePath, caption }) {
      const form = new FormData();
      form.append('source', new Blob([readFileSync(imagePath)], { type: 'image/png' }), path.basename(imagePath));
      form.append('message', caption);
      form.append('published', 'true');
      try {
        const { response, body } = await requestJson(fetchImpl, graph + '/' + pageId + '/photos',
          { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form }, timeoutMs);
        const postId = body?.post_id || body?.id;
        if (postId) return { outcome: 'accepted', postId: String(postId) };
        // Narrow allow-list: a complete Graph rejection for invalid parameters,
        // invalid credentials, or permissions. All other responses remain unknown.
        const definitive = [400, 401, 403, 404, 405, 413, 415, 422].includes(response.status)
          && [10, 100, 190, 200, 2500].includes(body?.error?.code)
          && body.error.is_transient !== true;
        return {
          outcome: definitive ? 'rejected' : 'unknown',
          definitive,
          error: 'Facebook response HTTP ' + response.status + (body?.error?.code ? ', code ' + body.error.code : ''),
        };
      } catch {
        return { outcome: 'unknown', error: 'No definitive Facebook response; submission outcome is unknown' };
      }
    },
    async verify({ token, pageId, postId, caption }) {
      try {
        const fields = 'id,permalink_url,message,from{id},is_published';
        const { response, body } = await requestJson(fetchImpl,
          graph + '/' + encodeURIComponent(postId) + '?fields=' + encodeURIComponent(fields),
          { headers: { Authorization: 'Bearer ' + token } }, timeoutMs);
        if (!response.ok || body?.error || !body) return { ok: false, error: 'Read-back failed (HTTP ' + response.status + ')' };
        if (String(body.from?.id || '') !== String(pageId)) return { ok: false, error: 'Read-back target account mismatch' };
        if (normalizeText(body.message) !== normalizeText(caption)) return { ok: false, error: 'Read-back caption mismatch' };
        if (!body.permalink_url || body.is_published !== true) return { ok: false, error: 'Read-back publication is not confirmed' };
        return { ok: true, id: String(body.id), url: body.permalink_url, visibility: 'not_independently_verified' };
      } catch { return { ok: false, error: 'Read-back unavailable; existing submission remains uncertain' }; }
    },
  };
}

/**
 * The CLI owns the filesystem lock while calling this function. Tests inject
 * durable storage, clock, generator and HTTP adapters; imports never run it.
 */
async function runCampaign({
  store, now = Date.now, getCredentials, publisher, generate, dryRun = false,
  newAttemptId = randomUUID, expectedPageId = EXPECTED_PAGE_ID, log = console.log,
}) {
  const ledger = migrateLedger(store.read());
  const due = dueCycleFor(ANCHOR_MS, now());
  const plan = selectCycle(ledger, due);
  if (dryRun) {
    log('[dry-run] due=' + due + ', selected=' + (plan.cycle || 'none') + ', ' + plan.reason);
    return { ...plan, due, dryRun: true }; // No credentials, writes, generation or HTTP.
  }
  if (!plan.cycle) return { ...plan, due };
  const cycle = plan.cycle;
  const { token, pageId } = await getCredentials();
  if (!token || !pageId || String(pageId) !== String(expectedPageId)) throw new Error('Configured Facebook target or credentials are not valid for this campaign');

  ledger._campaign = {
    ...ledger._campaign, activeCycle: cycle,
    skippedThrough: Math.max(ledger._campaign.skippedThrough || 1, cycle - 1),
    timeZone: TIME_ZONE, anchor: new Date(ANCHOR_MS).toISOString(),
  };
  store.save(ledger);
  if (!store.imageExists(cycle)) {
    // Never regenerate an image after a submission/receipt has bound this cycle.
    if (LANGS.some((lang) => ledger[cycleKey(cycle, lang)])) {
      return { cycle, due, reason: 'recorded_cycle_image_missing', blocked: true };
    }
    await generate({ cycle, prompt: PROMPTS[(cycle - 1) % PROMPTS.length], imagePath: store.imagePath(cycle) });
    if (!store.imageExists(cycle)) throw new Error('Generation did not produce the campaign image');
  }
  const imageHash = store.imageHash(cycle);
  if (LANGS.some((lang) => {
    const hash = ledger[cycleKey(cycle, lang)]?.imageHash;
    return hash && hash !== imageHash;
  })) return { cycle, due, reason: 'recorded_cycle_image_changed', blocked: true };

  for (const lang of LANGS) {
    const key = cycleKey(cycle, lang);
    let rec = ledger[key];
    if (rec?.status === 'published') continue; // Preserve existing receipts verbatim.
    const stamp = () => new Date(now()).toISOString();
    if (rec && !(rec.status === 'failed' && rec.definitiveRejection === true)) {
      rec = ledger[key] = { ...rec, status: 'uncertain', caption: expectedCaption(rec, cycle, lang) };
      if (!rec.postId) rec.error = 'Prior submission has no known ID; manual reconciliation is required';
      store.save(ledger);
      if (rec.postId) {
        if (rec.pageId && String(rec.pageId) !== String(pageId)) {
          rec.error = 'Recorded target differs from the configured Page';
        } else {
          let verified;
          try { verified = await publisher.verify({ token, pageId, postId: rec.postId, caption: rec.caption }); }
          catch { verified = { ok: false, error: 'Read-back unavailable' }; }
          if (verified.ok) {
            Object.assign(rec, { status: 'published', url: verified.url, visibility: verified.visibility || 'unknown', verifiedAt: stamp() });
          } else rec.error = verified.error || 'Read-back did not confirm this submission';
        }
        store.save(ledger);
      }
      continue; // Unknown, failed read-back and unknown-ID attempts NEVER resubmit.
    }

    const attempt = { id: newAttemptId(), status: 'submitting', at: stamp() };
    rec = ledger[key] = {
      ...(rec || {}), platform: 'facebook', pageId: String(pageId), lang, kind: 'photo',
      cycle, image: imgName(cycle), imageHash, caption: CAPTIONS[lang], status: 'submitting',
      definitiveRejection: false, attemptId: attempt.id, at: attempt.at,
      attempts: [...(rec?.attempts || []), attempt],
    };
    store.save(ledger); // Write-ahead intent MUST be durable before dispatch.
    let result;
    try {
      result = await publisher.publish({ token, pageId, imagePath: store.imagePath(cycle), caption: rec.caption, lang, attemptId: attempt.id });
    } catch { result = { outcome: 'unknown', error: 'Submission interrupted; outcome is unknown' }; }

    if (result?.postId) {
      rec.postId = String(result.postId);
      rec.status = 'uncertain';
      attempt.postId = rec.postId;
      attempt.status = 'accepted';
      store.save(ledger); // Persist known ID BEFORE any read-back or further I/O.
      let verified;
      try { verified = await publisher.verify({ token, pageId, postId: rec.postId, caption: rec.caption }); }
      catch { verified = { ok: false, error: 'Read-back unavailable' }; }
      if (verified.ok) {
        Object.assign(rec, { status: 'published', url: verified.url, visibility: verified.visibility || 'unknown', verifiedAt: stamp() });
        attempt.status = 'published';
      } else rec.error = verified.error || 'Read-back did not confirm this submission';
    } else if (result?.outcome === 'rejected' && result.definitive === true) {
      Object.assign(rec, { status: 'failed', definitiveRejection: true, error: result.error || 'Provider definitively rejected the submission' });
      attempt.status = 'rejected';
    } else {
      Object.assign(rec, { status: 'uncertain', error: result?.error || 'Submission outcome is unknown; manual reconciliation is required' });
      attempt.status = 'uncertain';
    }
    store.save(ledger);
  }
  const complete = allPublished(ledger, cycle);
  if (complete) {
    ledger._campaign.activeCycle = null;
    ledger._campaign.lastCompletedCycle = cycle;
    ledger._campaign.nextDueAt = new Date(cycleDueAt(Math.max(cycle + 1, due + 1))).toISOString();
    store.save(ledger);
    store.complete?.(cycle);
  }
  return { cycle, due, complete, blocked: !complete };
}

function readCredentials(root) {
  const text = readFileSync(path.join(root, '.env'), 'utf8');
  const values = Object.fromEntries(text.split(/\r?\n/).flatMap((line) => {
    const match = /^\s*(FACEBOOK_PAGE_ACCESS_TOKEN|FACEBOOK_PAGE_ID)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match) return [];
    const value = match[2].replace(/^(['"])(.*)\1$/, '$2');
    return [[match[1], value]];
  }));
  return { token: values.FACEBOOK_PAGE_ACCESS_TOKEN, pageId: values.FACEBOOK_PAGE_ID };
}
function parseArguments(argv) {
  if (argv.length === 0) return { dryRun: false };
  if (argv.length === 1 && argv[0] === '--dry-run') return { dryRun: true };
  throw new Error('Usage: node runner.mjs [--dry-run]');
}
async function main(argv = process.argv.slice(2)) {
  const options = parseArguments(argv);
  const directory = path.join(ROOT, 'artifacts', 'photo-campaign');
  const store = createFileStore(directory);
  if (options.dryRun) return runCampaign({ store, dryRun: true });
  const lock = acquireLock(path.join(directory, '.lock'));
  if (!lock.acquired) {
    console.log('[runner] ' + lock.reason);
    return { locked: true, reason: lock.reason };
  }
  try {
    const result = await runCampaign({
      store, getCredentials: () => readCredentials(ROOT), publisher: createFacebookPublisher(),
      generate: async ({ prompt, imagePath }) => {
        const temporary = imagePath + '.' + randomUUID() + '.png';
        const generated = spawnSync('C:\\Python313\\python.exe',
          [path.join(ROOT, 'scripts', 'photo-campaign', 'gen-photo.py'), prompt, temporary],
          { cwd: ROOT, encoding: 'utf8', timeout: 45 * 60 * 1000 });
        try {
          if (generated.status !== 0 || !existsSync(temporary)) throw new Error('Local image generation failed');
          const image = readFileSync(temporary);
          if (image.length < 20 || image.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
            || image.subarray(-8).toString('hex') !== '49454e44ae426082') throw new Error('Generated PNG is incomplete');
          renameSync(temporary, imagePath);
        } finally { if (existsSync(temporary)) unlinkSync(temporary); }
      },
    });
    console.log('[runner] ' + JSON.stringify(result));
    if (result.blocked) process.exitCode = 2;
    return result;
  } finally { lock.release(); }
}
const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) main().catch(() => { console.error('[runner] stopped; inspect the campaign ledger without exposing credentials'); process.exitCode = 1; });

export {
  main, parseArguments, runCampaign, dueCycleFor, cycleDueAt, ANCHOR_MS, TWO_WEEKS_MS, TIME_ZONE,
  CAPTIONS, EXPECTED_PAGE_ID, LANGS, cycleKey, imgName, isPublished, allPublished,
  migrateLedger, selectCycle, createFileStore, atomicWrite, createFacebookPublisher, requestJson, expectedCaption,
};

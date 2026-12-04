#!/usr/bin/env node
/**
 * Resumora fortnightly photo campaign runner.
 *
 * Each run: pick the next workplace-scene prompt, generate a fresh image with the
 * Resumora logo (SD 1.4 via Python), publish it to Facebook as ordinary public
 * posts with EN/FR/ES captions, and record receipts in the photo ledger.
 *
 * Idempotent: the ledger prevents duplicate posts; uncertain outcomes are marked
 * "failed" and re-attempted (never blindly re-posted) on the next run.
 *
 * Usage: node runner.mjs
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CAMPAIGN_DIR = path.join(ROOT, 'artifacts', 'photo-campaign');
const LEDGER = path.join(CAMPAIGN_DIR, 'photo-ledger.json');
const CYCLE = path.join(CAMPAIGN_DIR, 'cycle.txt');

const env = readFileSync(path.join(ROOT, '.env'), 'utf8');
function envVal(n) {
  const l = env.split(/\r?\n/).map((x) => x.trim()).find((x) => x.startsWith(n + '='));
  return l ? l.split('=').slice(1).join('=').trim() : '';
}
const token = envVal('FACEBOOK_PAGE_ACCESS_TOKEN');
const pageId = envVal('FACEBOOK_PAGE_ID');

const PROMPTS = [
  'A professional career photograph, confident business person in a tailored suit at a modern conference table, bright office with large windows, navy blue and gold accent tones, cinematic natural lighting, photorealistic, high quality',
  'A professional woman in business attire reviewing documents at a clean modern desk with a laptop, soft window light, navy and gold brand tones, photorealistic',
  'A job interview scene, two professionals shaking hands in a bright contemporary office, warm confident lighting, navy and gold accents, photorealistic',
  'A career professional standing by a large window in a modern office, city view, natural light, navy suit, cinematic, photorealistic',
  'A team meeting in a contemporary boardroom with a presentation screen and natural light, professional attire, navy and gold tones, photorealistic',
  'A professional at a standing desk presenting at a large monitor, modern office, warm lighting, navy and gold accents, photorealistic',
];

const CAPTIONS = {
  en: 'Your next chapter starts here. Create a CV that tells your story. Discover Resumora: https://resumora.net',
  fr: 'Votre prochain chapitre commence ici. Créez un CV qui raconte votre parcours. Découvrez Resumora : https://resumora.net',
  es: 'Tu próximo capítulo empieza aquí. Crea un currículum que cuente tu historia. Descubre Resumora: https://resumora.net',
};

function readLedger() {
  return existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : {};
}

async function main() {
  mkdirSync(CAMPAIGN_DIR, { recursive: true });
  const ledger = readLedger();

  // Enforce the 2-week cadence: skip if the last completed cycle is < 13 days old
  // (also prevents catch-up bursts after missed runs).
  const lastAt = Object.values(ledger)
    .filter((r) => r && r.at && r.status === 'published')
    .reduce((m, r) => Math.max(m, Date.parse(r.at)), 0);
  if (lastAt && Date.now() - lastAt < 13 * 24 * 60 * 60 * 1000) {
    console.log('[runner] last cycle < 13 days ago — not due yet, skipping.');
    return;
  }

  // Determine this cycle number.
  let cycle = 1;
  if (existsSync(CYCLE)) cycle = (parseInt(readFileSync(CYCLE, 'utf8').trim(), 10) || 0) + 1;

  const prompt = PROMPTS[(cycle - 1) % PROMPTS.length];
  const imgPath = path.join(CAMPAIGN_DIR, `campaign-${String(cycle).padStart(3, '0')}.png`);
  console.log(`[runner] cycle ${cycle} — prompt: ${prompt.slice(0, 70)}...`);

  // 1. Generate the image (Python / diffusers / CPU). This takes ~15 min.
  const gen = spawnSync('python', [path.join(ROOT, 'scripts', 'photo-campaign', 'gen-photo.py'), prompt, imgPath], {
    cwd: ROOT, encoding: 'utf8', timeout: 45 * 60 * 1000,
  });
  if (gen.status !== 0 || !existsSync(imgPath)) {
    console.error('[runner] generation failed:', (gen.stderr || gen.stdout || '').slice(0, 500));
    process.exit(1);
  }
  console.log('[runner] generated', imgPath);

  // 2. Publish EN/FR/ES to Facebook (photo upload).
  if (!token || !pageId) {
    console.error('[runner] FACEBOOK_PAGE_ACCESS_TOKEN / PAGE_ID missing — skipping publish');
    process.exit(1);
  }
  const buf = readFileSync(imgPath);
  for (const [lang, caption] of Object.entries(CAPTIONS)) {
    const key = `campaign${String(cycle).padStart(3, '0')}_${lang}`;
    if (ledger[key] && ledger[key].status === 'published') {
      console.log(`${key}: already published — skip`);
      continue;
    }
    const form = new FormData();
    form.append('source', new Blob([buf], { type: 'image/png' }), path.basename(imgPath));
    form.append('message', caption);
    form.append('access_token', token);
    const res = await fetch(`https://graph.facebook.com/v21.0/${pageId}/photos`, { method: 'POST', body: form });
    const j = await res.json().catch(() => ({}));
    const pid = j.post_id || j.id;
    if (pid) {
      const v = await fetch(`https://graph.facebook.com/v21.0/${pid}?fields=permalink_url&access_token=${token}`).then((r) => r.json());
      ledger[key] = { platform: 'facebook', lang, kind: 'photo', image: path.basename(imgPath), cycle, status: 'published', postId: pid, url: v.permalink_url || `https://facebook.com/${pid}`, at: new Date().toISOString() };
      console.log(`${key}: PUBLISHED ${ledger[key].url}`);
    } else {
      ledger[key] = { platform: 'facebook', lang, kind: 'photo', cycle, status: 'failed', error: JSON.stringify(j).slice(0, 220), at: new Date().toISOString() };
      console.log(`${key}: FAILED ${JSON.stringify(j).slice(0, 200)}`);
    }
  }

  writeFileSync(LEDGER, JSON.stringify(ledger, null, 2));
  writeFileSync(CYCLE, String(cycle));
  console.log(`[runner] cycle ${cycle} complete. ledger + cycle saved.`);
}

main().catch((e) => { console.error('[runner] error', e); process.exit(1); });

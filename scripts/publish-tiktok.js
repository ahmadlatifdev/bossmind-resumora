#!/usr/bin/env node
/**
 * publish-tiktok.js — publish a video to TikTok via the Content Posting API.
 *
 * Flow (PULL_FROM_URL — video is already hosted publicly at resumora.net):
 *   1. Initialize upload  POST /v2/post/publish/video/init/  → publish_id (+ upload_url)
 *   2. (PULL_FROM_URL → no binary upload step; the URL is fetched by TikTok)
 *   3. Check status       POST /v2/post/publish/status/fetch/ → until PUBLISH_COMPLETE / FAILED
 *
 * Credentials are read, in order:
 *   1. Env: TIKTOK_ACCESS_TOKEN
 *   2. Firestore: tiktokOAuth/current  (access_token) — written by tiktokOAuthCallback.
 *      Read via the Firestore REST API using the ambient gcloud ADC token.
 *
 * Usage:
 *   node scripts/publish-tiktok.js --video-url https://resumora.net/reels/tailor-en.mp4 --title "…"
 *   node scripts/publish-tiktok.js --lang en        # pre-baked URL + caption
 *   node scripts/publish-tiktok.js --dry-run        # plan only
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const PROJECT = 'resumora-live';

// Production Content Posting API endpoints.
const PROD_INIT_URL = 'https://open.tiktokapis.com/v2/post/publish/video/init/';
const PROD_STATUS_URL = 'https://open.tiktokapis.com/v2/post/publish/status/fetch/';
// Sandbox endpoints (TikTok issues separate sandbox client credentials).
const SANDBOX_INIT_URL = 'https://open-sandbox.tiktokapis.com/v2/post/publish/video/init/';
const SANDBOX_STATUS_URL = 'https://open-sandbox.tiktokapis.com/v2/post/publish/status/fetch/';

const LANGS = {
  en: { url: 'https://resumora.net/reels/tailor-en.mp4', captionFile: 'tiktok-tailor-en.txt' },
  fr: { url: 'https://resumora.net/reels/tailor-fr.mp4', captionFile: 'tiktok-tailor-fr.txt' },
  es: { url: 'https://resumora.net/reels/tailor-es.mp4', captionFile: 'tiktok-tailor-es.txt' },
};

function flag(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : '';
}
const has = (n) => process.argv.includes('--' + n);

function isSandbox() {
  const v = String(process.env.TIKTOK_SANDBOX || '')
    .trim()
    .toLowerCase();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on' || has('sandbox');
}

function initUrl() {
  return isSandbox() ? SANDBOX_INIT_URL : PROD_INIT_URL;
}
function statusUrl() {
  return isSandbox() ? SANDBOX_STATUS_URL : PROD_STATUS_URL;
}

function adcToken() {
  // `shell: true` is required on Windows where gcloud is a .cmd shim; args are
  // fixed literals (no user input), so the shell-safety warning does not apply.
  return execFileSync('gcloud', ['auth', 'print-access-token'], {
    encoding: 'utf8',
    shell: true,
  }).trim();
}

async function readFirestoreToken() {
  const tok = adcToken();
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/tiktokOAuth/current`,
    { headers: { Authorization: `Bearer ${tok}` } }
  );
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const doc = await res.json();
  const f = (doc.fields || {})['access_token'];
  return f && f.stringValue ? f.stringValue : null;
}

async function resolveToken() {
  if (isSandbox() && process.env.TIKTOK_SANDBOX_ACCESS_TOKEN) {
    return { token: process.env.TIKTOK_SANDBOX_ACCESS_TOKEN, source: 'env:sandbox' };
  }
  if (process.env.TIKTOK_ACCESS_TOKEN) {
    return { token: process.env.TIKTOK_ACCESS_TOKEN, source: 'env' };
  }
  const firestore = await readFirestoreToken();
  if (firestore) return { token: firestore, source: 'firestore:tiktokOAuth/current' };
  return null;
}

async function main() {
  const dryRun = has('dry-run');
  const lang = flag('lang') || '';
  const videoUrl = flag('video-url') || (lang ? LANGS[lang]?.url : '') || '';
  let title = flag('title') || '';

  if (!videoUrl) {
    console.error('Missing --video-url (or use --lang en|fr|es).');
    process.exit(2);
  }
  if (!title && lang && LANGS[lang]) {
    try {
      title = readFileSync(
        new URL(`../public/social-ready/${LANGS[lang].captionFile}`, import.meta.url),
        'utf8'
      ).trim();
    } catch {
      title = '';
    }
  }
  if (!title) title = 'Resumora — build a sharper resume. resumora.net';

  const creds = await resolveToken();
  if (!creds) {
    console.error(
      'TikTok access token not found. Set TIKTOK_ACCESS_TOKEN, or complete the OAuth flow ' +
        '(the tiktokOAuthCallback function writes tiktokOAuth/current in Firestore).'
    );
    process.exit(1);
  }
  console.log(`Using access token from: ${creds.source}`);

  if (dryRun) {
    console.log('DRY RUN — nothing published.');
    console.log(`  sandbox:    ${isSandbox()}`);
    console.log(`  init_url:   ${initUrl()}`);
    console.log(`  video_url:  ${videoUrl}`);
    console.log(`  title:      ${title.slice(0, 80)}…`);
    return;
  }

  // Step 1 — initialize upload.
  console.log(`Step 1/3: initializing upload (PULL_FROM_URL) — ${initUrl()}`);
  const initRes = await fetch(initUrl(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${creds.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      post_info: {
        title: title.slice(0, 2200),
        privacy_level: 'PUBLIC_TO_EVERYONE',
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
      },
      source_info: { source: 'PULL_FROM_URL', video_url: videoUrl },
    }),
  });
  const init = await initRes.json().catch(() => ({}));
  if (!initRes.ok || init.error || !init.data?.publish_id) {
    throw new Error(`init failed: ${JSON.stringify(init).slice(0, 400)}`);
  }
  const publishId = init.data.publish_id;
  console.log(`  publish_id: ${publishId}`);

  // Step 2 — PULL_FROM_URL requires no binary upload; note it and proceed.
  console.log('Step 2/3: (PULL_FROM_URL — TikTok will fetch the video; no upload needed)');

  // Step 3 — poll status.
  console.log('Step 3/3: polling status…');
  let status = '';
  let failReason = '';
  for (let i = 0; i < 40; i++) {
    const stRes = await fetch(statusUrl(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${creds.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ publish_id: publishId }),
    });
    const st = await stRes.json().catch(() => ({}));
    status = st.data?.status || '';
    failReason = st.data?.fail_reason || '';
    if (status === 'PUBLISH_COMPLETE') break;
    if (status === 'FAILED') {
      throw new Error(`publish FAILED: ${failReason || JSON.stringify(st).slice(0, 300)}`);
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  if (status !== 'PUBLISH_COMPLETE')
    throw new Error(`never reached PUBLISH_COMPLETE (last: ${status})`);

  console.log('\nPUBLISHED ✅');
  console.log(`  status: PUBLISH_COMPLETE`);
  console.log(`  publish_id: ${publishId}`);
  console.log(
    `  (view at https://www.tiktok.com/@your-handle — the final video URL is not returned by the API)`
  );
}

main().catch((err) => {
  console.error('ERROR: ' + (err && err.message ? err.message : err));
  process.exit(1);
});

#!/usr/bin/env node
/**
 * publish-instagram.js — publish a video Reel to Instagram via the Graph API.
 *
 * 3-step container approach (required for video/Reels):
 *   1. Create media container  POST /{ig-user-id}/media         (media_type=REELS)
 *   2. Poll container status   GET  /{container-id}?fields=status_code  (until FINISHED)
 *   3. Publish                 POST /{ig-user-id}/media_publish (creation_id)
 *
 * Credentials are read, in order:
 *   1. Env: INSTAGRAM_ACCESS_TOKEN + INSTAGRAM_BUSINESS_ID
 *   2. Secret Manager: INSTAGRAM_CREDENTIALS (JSON {access_token, business_id, ...})
 *      — written by the instagramOauthCallback Cloud Function.
 *
 * Usage:
 *   node scripts/publish-instagram.js --video-url https://resumora.net/reels/tailor-en.mp4 --caption "…"
 *   node scripts/publish-instagram.js --lang en            # use pre-baked URL + caption
 *   node scripts/publish-instagram.js --dry-run            # plan only
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const GRAPH = 'https://graph.facebook.com/v21.0';
const PROJECT = 'resumora-live';

const LANGS = {
  en: { url: 'https://resumora.net/reels/tailor-en.mp4', captionFile: 'instagram-tailor-en.txt' },
  fr: { url: 'https://resumora.net/reels/tailor-fr.mp4', captionFile: 'instagram-tailor-fr.txt' },
  es: { url: 'https://resumora.net/reels/tailor-es.mp4', captionFile: 'instagram-tailor-es.txt' },
};

function flag(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : '';
}
const has = (n) => process.argv.includes('--' + n);

function readSecretJson(name) {
  const out = execFileSync(
    'gcloud',
    ['secrets', 'versions', 'access', 'latest', `--secret=${name}`, `--project=${PROJECT}`],
    { encoding: 'utf8', shell: true }
  ).trim();
  try {
    return JSON.parse(out);
  } catch {
    return null;
  }
}

function resolveCredentials() {
  const envToken = process.env.INSTAGRAM_ACCESS_TOKEN || '';
  const envBiz = process.env.INSTAGRAM_BUSINESS_ID || '';
  if (envToken && envBiz) return { accessToken: envToken, businessId: envBiz, source: 'env' };

  const secret = readSecretJson('INSTAGRAM_CREDENTIALS');
  if (secret && secret.access_token && secret.business_id) {
    return {
      accessToken: secret.access_token,
      businessId: secret.business_id,
      source: 'secret-manager',
      username: secret.username || null,
    };
  }
  return null;
}

async function graphGet(path, token) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${GRAPH}${path}${sep}access_token=${encodeURIComponent(token)}`);
  return res.json();
}

async function graphPost(path, body, token) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${GRAPH}${path}${sep}access_token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function main() {
  const dryRun = has('dry-run');
  const lang = flag('lang') || '';
  const videoUrl = flag('video-url') || (lang ? LANGS[lang]?.url : '') || '';
  let caption = flag('caption') || '';

  if (!videoUrl) {
    console.error('Missing --video-url (or use --lang en|fr|es).');
    process.exit(2);
  }
  if (!caption && lang && LANGS[lang]) {
    try {
      caption = readFileSync(
        new URL(`../public/social-ready/${LANGS[lang].captionFile}`, import.meta.url),
        'utf8'
      ).trim();
    } catch {
      caption = '';
    }
  }
  if (!caption) caption = 'Resumora — build a sharper resume. resumora.net';

  const creds = resolveCredentials();
  if (!creds) {
    console.error(
      'Instagram credentials not found. Set INSTAGRAM_ACCESS_TOKEN + INSTAGRAM_BUSINESS_ID, ' +
        'or complete the OAuth flow (the instagramOauthCallback function writes ' +
        'INSTAGRAM_CREDENTIALS to Secret Manager).'
    );
    process.exit(1);
  }
  console.log(
    `Using credentials from: ${creds.source}` + (creds.username ? ` (@${creds.username})` : '')
  );

  if (dryRun) {
    console.log('DRY RUN — nothing published.');
    console.log(`  business_id: ${creds.businessId}`);
    console.log(`  video_url:   ${videoUrl}`);
    console.log(`  caption:     ${caption.slice(0, 80)}…`);
    return;
  }

  // Step 1 — create media container (REELS).
  console.log('Step 1/3: creating media container…');
  const create = await graphPost(
    `/${creds.businessId}/media`,
    { media_type: 'REELS', video_url: videoUrl, caption },
    creds.accessToken
  );
  if (!create || create.error || !create.id) {
    throw new Error(`create failed: ${JSON.stringify(create).slice(0, 300)}`);
  }
  const containerId = create.id;
  console.log(`  container id: ${containerId}`);

  // Step 2 — poll status until FINISHED.
  console.log('Step 2/3: polling container status…');
  let statusCode = '';
  for (let i = 0; i < 40; i++) {
    const st = await graphGet(`/${containerId}?fields=status_code,status`, creds.accessToken);
    statusCode = st.status_code || '';
    if (statusCode === 'FINISHED') break;
    if (statusCode === 'ERROR' || statusCode === 'EXPIRED') {
      throw new Error(`container status: ${statusCode} — ${JSON.stringify(st).slice(0, 300)}`);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  if (statusCode !== 'FINISHED')
    throw new Error(`container never reached FINISHED (last: ${statusCode})`);
  console.log('  status: FINISHED');

  // Step 3 — publish.
  console.log('Step 3/3: publishing…');
  const pub = await graphPost(
    `/${creds.businessId}/media_publish`,
    { creation_id: containerId },
    creds.accessToken
  );
  if (!pub || pub.error || !pub.id) {
    throw new Error(`publish failed: ${JSON.stringify(pub).slice(0, 300)}`);
  }
  const mediaId = pub.id;

  // Fetch permalink (best-effort).
  let permalink = null;
  try {
    const meta = await graphGet(`/${mediaId}?fields=permalink`, creds.accessToken);
    permalink = meta.permalink || null;
  } catch {
    /* optional */
  }

  console.log('\nPUBLISHED ✅');
  console.log(`  media id: ${mediaId}`);
  console.log(`  permalink: ${permalink || `https://www.instagram.com/p/${mediaId}/`}`);
}

main().catch((err) => {
  console.error('ERROR: ' + (err && err.message ? err.message : err));
  process.exit(1);
});

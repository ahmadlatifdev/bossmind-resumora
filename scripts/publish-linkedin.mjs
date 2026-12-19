#!/usr/bin/env node
/**
 * publish-linkedin.mjs — post a native video to LinkedIn via the Share / UGC API.
 *
 * Uses the v2 UGC video flow:
 *   1. registerUpload  POST /v2/assets?action=registerUpload  -> uploadUrl + asset URN
 *   2. upload binary   PUT  {uploadUrl}                       (video/mp4)
 *   3. create post     POST /v2/ugcPosts                      (shareMediaCategory=VIDEO)
 *
 * Required env:
 *   LINKEDIN_ACCESS_TOKEN  OAuth2 token with w_member_social (member) or
 *                          w_organization_social + w_member_social (Company Page)
 *   LINKEDIN_AUTHOR_URN    e.g. urn:li:person:XXXXXXXX or urn:li:organization:144269826
 *                          (set this explicitly; it is the posting author, not a secret)
 *
 * Usage:
 *   node scripts/publish-linkedin.mjs --video "D:\\...\\tailor-en.mp4" --caption "..." --dry-run
 *   node scripts/publish-linkedin.mjs --lang en     # uses staged social-ready video + caption
 *
 * Notes:
 *   - Resumora Company Page org id: 144269826  -> urn:li:organization:144269826
 *   - No token is currently stored; this script runs only after the owner pastes a
 *     valid LINKEDIN_ACCESS_TOKEN (see docs/linkedin-global-launch.md).
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const API = 'https://api.linkedin.com/v2';
const MP4_MAX_BYTES = 200 * 1024 * 1024; // LinkedIn video max ~200 MB

const LANGS = {
  en: { video: 'tailor-en.mp4', captionFile: 'tiktok-tailor-en.txt' },
  fr: { video: 'tailor-fr.mp4', captionFile: 'tiktok-tailor-fr.txt' },
  es: { video: 'tailor-es.mp4', captionFile: 'tiktok-tailor-es.txt' },
};

function flag(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : '';
}
const has = (n) => process.argv.includes('--' + n);

function resolveVideo(lang) {
  const arg = flag('video');
  if (arg) return arg;
  if (lang && LANGS[lang]) {
    // Prefer the staged social-ready dir in the reconcile worktree.
    const staged = join(
      __dirname,
      '..',
      '..',
      'bossmind-resumora-reconcile',
      'public',
      'social-ready',
      LANGS[lang].video
    );
    if (existsSync(staged)) return staged;
    const local = join(__dirname, '..', 'public', 'social-ready', LANGS[lang].video);
    if (existsSync(local)) return local;
  }
  return '';
}

function resolveCaption(lang) {
  const arg = flag('caption');
  if (arg) return arg;
  if (lang && LANGS[lang]) {
    const staged = join(
      __dirname,
      '..',
      '..',
      'bossmind-resumora-reconcile',
      'public',
      'social-ready',
      LANGS[lang].captionFile
    );
    if (existsSync(staged)) return readFileSync(staged, 'utf8').trim();
  }
  return '';
}

async function main() {
  const token = process.env.LINKEDIN_ACCESS_TOKEN || '';
  const authorUrn = process.env.LINKEDIN_AUTHOR_URN || '';
  const lang = flag('lang') || '';
  const dryRun = has('dry-run');

  if (!token) {
    console.error(
      'LINKEDIN_ACCESS_TOKEN not set. Export a valid OAuth2 token (w_member_social / ' +
        'w_organization_social) before running — see docs/linkedin-global-launch.md.'
    );
    process.exit(1);
  }
  if (!authorUrn) {
    console.error(
      'LINKEDIN_AUTHOR_URN not set. Set the posting author, e.g. ' +
        'urn:li:organization:144269826 (Resumora Company Page) or urn:li:person:<id>.'
    );
    process.exit(1);
  }

  const video = resolveVideo(lang);
  if (!video || !existsSync(video)) {
    console.error('Video file not found. Pass --video <path> or --lang en|fr|es.');
    process.exit(2);
  }
  const size = statSync(video).size;
  if (size > MP4_MAX_BYTES) {
    console.error(`Video too large (${size} bytes > ${MP4_MAX_BYTES}).`);
    process.exit(2);
  }
  const caption = resolveCaption(lang) || 'Resumora — build a sharper resume. resumora.net';

  if (dryRun) {
    console.log('DRY RUN — nothing posted.');
    console.log(`  author:   ${authorUrn}`);
    console.log(`  video:    ${video} (${(size / 1024 / 1024).toFixed(2)} MB)`);
    console.log(`  caption:  ${caption.slice(0, 120)}`);
    return;
  }

  const auth = { Authorization: 'Bearer ' + token, 'X-Restli-Protocol-Version': '2.0.0' };

  // 1. Register the video upload.
  const reg = await fetch(`${API}/assets?action=registerUpload`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      registerUploadRequest: {
        recipes: ['urn:li:digitalmediaRecipe:feedshare-video'],
        owner: authorUrn,
        serviceRelationships: [
          { relationshipType: 'OWNER', identifier: 'urn:li:userGeneratedContent' },
        ],
      },
    }),
  });
  const regJson = await reg.json().catch(() => ({}));
  if (!reg.ok) {
    throw new Error(`registerUpload failed: ${reg.status} ${JSON.stringify(regJson).slice(0, 300)}`);
  }
  const uploadUrl = regJson.value && regJson.value.uploadMechanism
    ? regJson.value.uploadMechanism['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest'].uploadUrl
    : '';
  const asset = regJson.value && regJson.value.asset;
  if (!uploadUrl || !asset) {
    throw new Error(`registerUpload missing uploadUrl/asset: ${JSON.stringify(regJson).slice(0, 300)}`);
  }
  console.log(`  asset: ${asset}`);

  // 2. Upload the video binary.
  const buf = readFileSync(video);
  const up = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'video/mp4' },
    body: buf,
  });
  if (!up.ok) {
    throw new Error(`video upload failed: ${up.status}`);
  }
  console.log('  upload: ok');

  // 3. Publish the UGC post.
  const post = await fetch(`${API}/ugcPosts`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      author: authorUrn,
      lifecycleState: 'PUBLISHED',
      specificContent: {
        'com.linkedin.ugc.ShareContent': {
          shareCommentary: { text: caption },
          shareMediaCategory: 'VIDEO',
          media: [
            {
              status: 'READY',
              description: { text: caption.slice(0, 200) },
              media: asset,
              title: { text: 'Resumora' },
            },
          ],
        },
      },
      visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
    }),
  });
  const postJson = await post.json().catch(() => ({}));
  if (!post.ok) {
    throw new Error(`ugcPosts failed: ${post.status} ${JSON.stringify(postJson).slice(0, 400)}`);
  }
  console.log('\nPUBLISHED ✅');
  console.log(`  post URN: ${postJson.id || '(see response)'}`);
  console.log(`  (view on https://www.linkedin.com/company/resumora369 )`);
}

main().catch((err) => {
  console.error('ERROR: ' + (err && err.message ? err.message : err));
  process.exit(1);
});

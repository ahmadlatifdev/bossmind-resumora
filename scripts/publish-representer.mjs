#!/usr/bin/env node
/**
 * publish-representer.mjs — publish the 1-minute cinematic representer video to
 * TikTok / Instagram / LinkedIn / X. Single video, multilingual caption, receipt ledger.
 *
 * Each platform publishes only when its credential is present and valid; otherwise it
 * reports the exact missing credential. Never double-posts (ledger + file hash).
 *
 * Usage:
 *   node scripts/publish-representer.mjs --dry-run
 *   node scripts/publish-representer.mjs --platform=tiktok,instagram
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const VIDEO = path.join(ROOT, 'artifacts', 'representer', 'resumora-representer.mp4');
const VIDEO_URL = 'https://resumora.net/videos/resumora-representer.mp4';
const LEDGER = path.join(ROOT, 'artifacts', 'representer', 'publish-ledger.json');
const ENV = path.join(ROOT, '.env');

const CAPTION =
  'Your résumé. Your next chapter. ✨\nVotre CV. Un nouveau départ.\nTu currículum. Tu próximo capítulo.\n\nAI resumes & interview mastery — resumora.net\n#resumora #resume #career #jobsearch';

function env() {
  const raw = readFileSync(ENV, 'utf8');
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return out;
}
const E = env();

function videoHash() {
  return createHash('sha256').update(readFileSync(VIDEO)).digest('hex').slice(0, 16);
}
function readLedger() {
  return existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : {};
}
function writeLedger(l) {
  mkdirSync(path.dirname(LEDGER), { recursive: true });
  writeFileSync(LEDGER, JSON.stringify(l, null, 2), 'utf8');
}

// ---------------------------------------------------------------- publishers
async function publishTikTok(dry) {
  const token = E.TIKTOK_ACCESS_TOKEN;
  if (!token) return { ok: false, error: 'missing TIKTOK_ACCESS_TOKEN (OAuth consent not completed)' };
  if (dry) return { ok: true, id: '(dry-run)' };
  const res = await fetch('https://open.tiktokapis.com/v2/post/publish/video/init/', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      post_info: { title: CAPTION.slice(0, 2200), privacy_level: 'PUBLIC_TO_EVERYONE' },
      source_info: { source: 'PULL_FROM_URL', video_url: VIDEO_URL },
    }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.error) return { ok: false, error: `TikTok ${res.status}: ${JSON.stringify(d).slice(0, 200)}` };
  const id = d?.data?.publish_id;
  return { ok: true, id, url: id ? `https://www.tiktok.com/@resumora.com/video/${id}` : null };
}

async function publishInstagram(dry) {
  const token = E.INSTAGRAM_ACCESS_TOKEN;
  const userId = E.INSTAGRAM_BUSINESS_ID;
  if (!token || !userId) return { ok: false, error: 'missing INSTAGRAM_ACCESS_TOKEN + INSTAGRAM_BUSINESS_ID (needs IG Business account linked to the FB page)' };
  if (dry) return { ok: true, id: '(dry-run)' };
  const res = await fetch(`https://graph.facebook.com/v21.0/${userId}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      media_type: 'VIDEO',
      video_url: VIDEO_URL,
      caption: CAPTION,
      access_token: token,
    }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.error) return { ok: false, error: `IG ${res.status}: ${JSON.stringify(d).slice(0, 200)}` };
  const creationId = d.id;
  if (!creationId) return { ok: false, error: 'no creation_id' };
  const pub = await fetch(`https://graph.facebook.com/v21.0/${userId}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ creation_id: creationId, access_token: token }),
  });
  const pd = await pub.json().catch(() => ({}));
  if (!pub.ok || pd.error) return { ok: false, error: `IG publish ${pub.status}: ${JSON.stringify(pd).slice(0, 200)}` };
  return { ok: true, id: pd.id || creationId, url: `https://www.instagram.com/p/${pd.id || creationId}/` };
}

async function publishLinkedIn(dry) {
  const token = E.LINKEDIN_ACCESS_TOKEN;
  const author = E.LINKEDIN_ORG_URN || E.LINKEDIN_PERSON_URN;
  if (!token || !author) return { ok: false, error: 'missing LINKEDIN_ACCESS_TOKEN + LINKEDIN_ORG_URN/PERSON_URN' };
  if (dry) return { ok: true, id: '(dry-run)' };
  const res = await fetch('https://api.linkedin.com/v2/ugcPosts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Restli-Protocol-Version': '2.0.0' },
    body: JSON.stringify({
      author,
      lifecycleState: 'PUBLISHED',
      specificContent: {
        'com.linkedin.ugc.ShareContent': {
          shareCommentary: { text: CAPTION },
          shareMediaCategory: 'VIDEO',
          media: [{ status: 'READY', originalUrl: VIDEO_URL, title: { text: 'Resumora' } }],
        },
      },
      visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
    }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.error) return { ok: false, error: `LinkedIn ${res.status}: ${JSON.stringify(d).slice(0, 200)}` };
  return { ok: true, id: d.id, url: null };
}

async function publishX(dry) {
  const token = E.X_BEARER_TOKEN;
  if (!token) return { ok: false, error: 'missing X_BEARER_TOKEN (X API v2 OAuth 2.0)' };
  if (dry) return { ok: true, id: '(dry-run)' };
  // X media upload (video) is a multi-step CHUNKED upload; this posts text+link as a minimal
  // public post when only a bearer token is present (video needs OAuth 1.0a media/upload).
  const res = await fetch('https://api.twitter.com/2/tweets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: `${CAPTION.slice(0, 270)}\n${VIDEO_URL}` }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.errors) return { ok: false, error: `X ${res.status}: ${JSON.stringify(d).slice(0, 200)}` };
  const id = d?.data?.id;
  return { ok: true, id, url: id ? `https://x.com/i/status/${id}` : null };
}

const PLATFORMS = { tiktok: publishTikTok, instagram: publishInstagram, linkedin: publishLinkedIn, x: publishX };

// ---------------------------------------------------------------- main
const argv = process.argv.slice(2);
const dry = argv.includes('--dry-run');
const filter = (argv.find((a) => a.startsWith('--platform=')) || '').split('=')[1];

const ledger = readLedger();
const report = { at: new Date().toISOString(), video: VIDEO_URL, hash: videoHash(), dry, results: {} };

for (const [name, fn] of Object.entries(PLATFORMS)) {
  if (filter && !filter.split(',').includes(name)) continue;
  const key = name;
  const existing = ledger[key];
  if (!dry && existing && existing.status === 'published' && existing.hash === videoHash()) {
    report.results[key] = { status: 'already-published', id: existing.id, url: existing.url };
    continue;
  }
  const r = await fn(dry);
  const status = dry ? 'dry-run' : r.ok ? 'published' : 'blocked';
  const rec = { status, id: r.id || null, url: r.url || null, error: r.error || null, hash: videoHash(), at: new Date().toISOString() };
  if (!dry && r.ok) ledger[key] = { ...rec, status: 'published' };
  report.results[key] = rec;
}
if (!dry) writeLedger(ledger);
console.log(JSON.stringify(report, null, 2));

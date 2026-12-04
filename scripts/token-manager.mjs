#!/usr/bin/env node
/**
 * token-manager.mjs — promote short-lived tokens to permanent ones.
 *
 * For each token in .env (FACEBOOK_PAGE_ACCESS_TOKEN, INSTAGRAM_ACCESS_TOKEN):
 *   - already a PAGE token  -> leave as-is (permanent)
 *   - valid USER token      -> exchange to 60-day, then fetch the page token
 *   - invalid/expired       -> report (cannot be exchanged)
 *
 * Usage: node scripts/token-manager.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_PATH = path.join(ROOT, '.env');
const GRAPH = 'https://graph.facebook.com/v21.0';

function readEnv() {
  const out = {};
  for (const line of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}
function writeEnv(map) {
  writeFileSync(ENV_PATH, Object.entries(map).map(([k, v]) => `${k}=${v}`).join('\n'));
}

const env = readEnv();
const appId = env.META_APP_ID;
const appSecret = env.META_APP_SECRET;
if (!appId || !appSecret) { console.error('✗ META_APP_ID / META_APP_SECRET missing'); process.exit(1); }
const appToken = `${appId}|${appSecret}`;

async function debugToken(token) {
  const r = await fetch(`${GRAPH}/debug_token?input_token=${token}&access_token=${appToken}`);
  return (await r.json()).data || null;
}
async function exchange(short) {
  const r = await fetch(`${GRAPH}/oauth/access_token?grant_type=fb_exchange_token&client_id=${appId}&client_secret=${appSecret}&fb_exchange_token=${short}`);
  return r.json();
}
async function pageToken(longLived) {
  const r = await fetch(`${GRAPH}/me/accounts?fields=id,name,access_token&access_token=${longLived}`);
  const j = await r.json();
  if (j.error) throw new Error(JSON.stringify(j.error).slice(0, 200));
  const page = (j.data || []).find((p) => /resumora/i.test(p.name)) || (j.data || [])[0];
  return page;
}

async function promote(name) {
  const token = env[name];
  if (!token) { console.log(`${name}: MISSING`); return; }
  const dt = await debugToken(token);
  if (!dt || !dt.is_valid) { console.log(`${name}: INVALID/EXPIRED — cannot exchange`); return; }
  if (dt.type === 'PAGE') { console.log(`${name}: already PAGE (permanent, expires never) — no change`); return; }
  console.log(`${name}: USER token (expires ${dt.expires_at}) — exchanging to 60-day…`);
  const ex = await exchange(token);
  if (!ex.access_token) { console.log(`${name}: exchange failed: ${JSON.stringify(ex).slice(0, 200)}`); return; }
  const page = await pageToken(ex.access_token);
  if (!page) { console.log(`${name}: no Resumora page found via /me/accounts`); return; }
  env[name] = page.access_token;
  writeEnv(env);
  console.log(`${name}: ✓ overwritten with permanent page token (${page.access_token.length} chars)`);
}

console.log('=== Token Manager ===');
await promote('FACEBOOK_PAGE_ACCESS_TOKEN');
await promote('INSTAGRAM_ACCESS_TOKEN');
console.log('=== done ===');

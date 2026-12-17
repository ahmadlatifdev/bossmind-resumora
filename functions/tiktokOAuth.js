/**
 * tiktokOAuth.js — server-side TikTok OAuth for Resumora (Content Posting API).
 *
 * Routes (wired in firebase.json → resumora.net):
 *   GET /auth/tiktok/start      → generate a one-time CSRF state, persist it,
 *                                 and 302 to TikTok's authorize screen.
 *   GET /auth/tiktok/callback   → validate state, exchange the authorization
 *                                 code for tokens ON THE SERVER, verify the
 *                                 connected account (user.info.basic), and
 *                                 store the result securely.
 *
 * Security:
 *   - The authorization code and access/refresh tokens NEVER leave the server,
 *     are NEVER written to logs, and are NEVER placed in a redirect URL.
 *   - Tokens are stored in the server-only Firestore collection `tiktokOAuth`
 *     (Firestore rules default-deny client access; only Admin SDK can read it).
 *   - `state` is single-use with a short TTL (CSRF protection).
 */
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore } = require('firebase-admin/firestore');
const { randomBytes } = require('node:crypto');

const tiktokClientKey = defineSecret('TIKTOK_CLIENT_KEY');
const tiktokClientSecret = defineSecret('TIKTOK_CLIENT_SECRET');

const REDIRECT_URI = 'https://resumora.net/auth/tiktok/callback';

// Production OAuth endpoints.
const AUTHORIZE_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
const USER_INFO_URL = 'https://open.tiktokapis.com/v2/user/info/';

// Sandbox OAuth endpoints — TikTok issues SEPARATE client key/secret for the
// sandbox (the "client_key" error is almost always a sandbox↔production
// credential/endpoint mismatch). Sandbox authorize/token/user-info live on
// different hosts.
const SANDBOX_AUTHORIZE_URL = 'https://sandbox.tiktok.com/v2/auth/authorize/';
const SANDBOX_TOKEN_URL = 'https://open-sandbox.tiktokapis.com/v2/oauth/token/';
const SANDBOX_USER_INFO_URL = 'https://open-sandbox.tiktokapis.com/v2/user/info/';

const SCOPES = 'video.publish,user.info.basic';
const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes, single-use

function env(name) {
  return String(process.env[name] || '').trim();
}

function isSandbox() {
  const v = env('TIKTOK_SANDBOX').toLowerCase();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

/** Client key for the active environment (sandbox env var overrides production secret). */
function resolveClientKey() {
  if (isSandbox()) {
    const k = env('TIKTOK_SANDBOX_CLIENT_KEY');
    if (k) return k;
  }
  return String(tiktokClientKey.value()).trim();
}

/** Client secret for the active environment. */
function resolveClientSecret() {
  if (isSandbox()) {
    const s = env('TIKTOK_SANDBOX_CLIENT_SECRET');
    if (s) return s;
  }
  return String(tiktokClientSecret.value()).trim();
}

function authorizeUrl() {
  return isSandbox() ? SANDBOX_AUTHORIZE_URL : AUTHORIZE_URL;
}

function tokenUrl() {
  return isSandbox() ? SANDBOX_TOKEN_URL : TOKEN_URL;
}

function userInfoUrl() {
  return isSandbox() ? SANDBOX_USER_INFO_URL : USER_INFO_URL;
}

function db() {
  return getFirestore();
}

function logSafe(step, fields) {
  // Structured log with NO code/token values. Tokens are never included here.
  console.log(JSON.stringify({ scope: 'tiktokOAuth', step, ...fields }));
}

async function startHandler(req, res) {
  try {
    const state = randomBytes(24).toString('hex');
    await db().collection('tiktokOAuthStates').doc(state).set({ createdAt: Date.now() });
    // resolveClientKey() .trim()s (required: the stored secrets may carry a
    // trailing CRLF from Secret Manager, which would otherwise be URL-encoded
    // into the authorize URL and break the OAuth handshake).
    const clientKey = resolveClientKey();
    const url =
      authorizeUrl() +
      `?client_key=${encodeURIComponent(clientKey)}` +
      `&scope=${encodeURIComponent(SCOPES)}` +
      '&response_type=code' +
      `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
      `&state=${state}`;
    logSafe('start', { redirected: true, sandbox: isSandbox() });
    res.redirect(302, url);
  } catch (err) {
    logSafe('start_error', { error: String((err && err.message) || err).slice(0, 160) });
    res.status(500).send('Unable to start authorization.');
  }
}

async function callbackHandler(req, res) {
  const fail = (reason) => {
    logSafe('callback_error', { reason });
    res.redirect(302, 'https://resumora.net/tiktok-error.html');
  };

  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  if (!code || !state) return fail('missing_params');

  // 1) Validate single-use state.
  try {
    const stateRef = db().collection('tiktokOAuthStates').doc(state);
    const snap = await stateRef.get();
    if (!snap.exists) return fail('state_not_found');
    const createdAt = Number((snap.data() || {}).createdAt || 0);
    if (!createdAt || Date.now() - createdAt > STATE_TTL_MS) {
      await stateRef.delete();
      return fail('state_expired');
    }
    // Consume the state immediately (single-use).
    await stateRef.delete();
  } catch (err) {
    return fail('state_lookup_error');
  }

  // 2) Exchange the code on the server. Code is used here and nowhere else.
  let tokenData;
  try {
    const clientKey = resolveClientKey();
    const clientSecret = resolveClientSecret();
    const tokenRes = await fetch(tokenUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: clientKey,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: REDIRECT_URI,
      }),
    });
    tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || tokenData.error || !tokenData.access_token) {
      return fail(`exchange_failed:${tokenData.error || tokenRes.status}`);
    }
  } catch (err) {
    return fail('exchange_transport_error');
  }

  // 3) Verify the connected account (open_id + username) and store everything.
  try {
    const userRes = await fetch(
      `${userInfoUrl()}?fields=open_id,union_id,avatar_url,display_name,username`,
      { headers: { Authorization: `Bearer ${tokenData.access_token}` } }
    );
    const userData = await userRes.json().catch(() => ({}));
    const user = (userData && userData.data && userData.data.user) || {};

    await db()
      .collection('tiktokOAuth')
      .doc('current')
      .set({
        open_id: user.open_id || tokenData.open_id || '',
        username: user.username || '',
        display_name: user.display_name || '',
        avatar_url: user.avatar_url || '',
        access_token: tokenData.access_token,
        refresh_token: tokenData.refresh_token || '',
        expires_in: Number(tokenData.expires_in || 0),
        scope: String(tokenData.scope || ''),
        grantedAt: Date.now(),
      });

    logSafe('connected', {
      username: user.username || '(unknown)',
      scope: String(tokenData.scope || ''),
    });

    res.redirect(302, 'https://resumora.net/tiktok-connected.html');
  } catch (err) {
    return fail('store_or_verify_error');
  }
}

function registerTiktokOAuth(exportsObj) {
  exportsObj.tiktokOAuthStart = onRequest(
    {
      region: 'us-central1',
      cors: false,
      secrets: [tiktokClientKey, tiktokClientSecret],
    },
    startHandler
  );
  exportsObj.tiktokOAuthCallback = onRequest(
    {
      region: 'us-central1',
      cors: false,
      secrets: [tiktokClientKey, tiktokClientSecret],
    },
    callbackHandler
  );
}

module.exports = { registerTiktokOAuth };

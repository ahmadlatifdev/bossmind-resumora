'use strict';
/**
 * Instagram OAuth core (Facebook Login for Business / Unified Login).
 *
 * Pure, dependency-injected logic + a Firestore-backed state store so the login
 * and callback can run on DIFFERENT Cloud Functions instances:
 *   - `config_id` (Unified Login configuration), not a raw scope list.
 *   - session-bound, short-lived, single-use state.
 *   - atomic single-use consumption (Firestore transaction).
 *
 * After code exchange the callback also:
 *   - inspects the issued token via `debug_token` (the documented way to verify a
 *     system-user token's validity, type, scopes, and expiry),
 *   - verifies `instagram_content_publish` is present in the token's scopes,
 *   - discovers the assigned Instagram accounts and selects the target account
 *     explicitly (no match → stop; multiple matches → stop),
 *   - captures token expiry (absent/zero expiry = never-expiring → unknown → null),
 *   - persists {accessToken, businessId, expiresAt, username, tokenType} in a single
 *     atomic store write so publishers can never observe a half-written credential.
 */
const crypto = require('crypto');

const AUTH_ENDPOINT = 'https://www.facebook.com/v21.0/dialog/oauth';
const TOKEN_ENDPOINT = 'https://graph.facebook.com/v21.0/oauth/access_token';
const GRAPH_ENDPOINT = 'https://graph.facebook.com/v21.0';
const STATE_TTL_MS = 10 * 60 * 1000;
const REQUIRED_PERMISSIONS =
  'instagram_basic,instagram_content_publish,pages_show_list,pages_read_engagement';
const PUBLISH_PERMISSION = 'instagram_content_publish';

function generateState() {
  return crypto.randomBytes(32).toString('hex');
}

function buildLoginUrl(clientId, redirectUri, configId, state) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    config_id: configId,
    state,
  });
  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

function timingSafeEqual(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

/**
 * Select the single account whose username matches `targetUsername`.
 * Returns { ok: true, account } or { ok: false, code, error }.
 *   code: 'no_target' | 'account_missing' | 'account_ambiguous'
 */
function selectAccount(accounts, targetUsername) {
  const target = String(targetUsername || '')
    .trim()
    .toLowerCase();
  if (!target) {
    return { ok: false, code: 'no_target', error: 'No target Instagram username configured' };
  }
  const list = Array.isArray(accounts) ? accounts : [];
  const matches = list.filter(
    (a) =>
      String((a && a.username) || '')
        .trim()
        .toLowerCase() === target
  );
  if (matches.length === 0) {
    return {
      ok: false,
      code: 'account_missing',
      error: `Instagram account @${targetUsername} not found`,
    };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      code: 'account_ambiguous',
      error: `Multiple Instagram accounts match @${targetUsername}`,
    };
  }
  return { ok: true, account: matches[0] };
}

/** Map a selectAccount failure code to an HTTP status. */
function selectAccountStatus(code) {
  if (code === 'account_ambiguous') return 409;
  if (code === 'no_target') return 500;
  return 404;
}

/**
 * Firestore-backed state store — shared across instances, atomic single-use.
 * The transaction guarantees concurrent callbacks cannot both consume the state.
 */
class FirestoreStateStore {
  constructor(db, collection = 'oauth_states') {
    this.db = db;
    this.collection = collection;
  }
  async put(state) {
    await this.db.collection(this.collection).doc(state.value).set({
      sessionId: state.sessionId,
      createdAt: state.createdAt,
      consumed: false,
    });
  }
  async consume(value, sessionId, now = Date.now()) {
    const ref = this.db.collection(this.collection).doc(value);
    try {
      return await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return null;
        const d = snap.data();
        // The state token itself is the primary CSRF defense: 256-bit random,
        // single-use, short TTL, unguessable. The `__session` cookie is only
        // defense-in-depth and is fragile across redirects (it collides with
        // Firebase Auth's own `__session`, and SameSite/domain boundaries can
        // strip it). Enforce the cookie ONLY when it is present on BOTH sides;
        // otherwise validate on the unguessable state alone so a stripped cookie
        // never breaks a legitimate callback.
        if (sessionId && d.sessionId && d.sessionId !== sessionId) return null; // cross-session
        if (d.consumed) return null; // replay
        if (now - d.createdAt > STATE_TTL_MS) return null; // expired
        tx.update(ref, { consumed: true });
        return { value, sessionId: d.sessionId, createdAt: d.createdAt, consumed: false };
      });
    } catch (_err) {
      return null; // transaction conflict (concurrent consume) → treat as consumed
    }
  }
}

// Firebase Hosting forwards ONLY the `__session` cookie to Cloud Functions on a
// rewrite. The OAuth session is therefore bound to `__session`. It is reused (not
// overwritten) when an existing Resumora `__session` is already present.
const SESSION_COOKIE = '__session';

function readSessionCookie(req) {
  const header = String((req.headers && req.headers.cookie) || '');
  const m = header.match(new RegExp('(?:^|;\\s*)' + SESSION_COOKIE + '=([^;]+)'));
  return m ? m[1] : '';
}

function providedPassword(req) {
  // .trim() the incoming value so URL/header whitespace or encoding artifacts
  // do not break the timing-safe comparison against the (trimmed) admin secret.
  return String(
    (req.headers && req.headers['x-admin-password']) || (req.query && req.query.admin) || ''
  ).trim();
}

/**
 * Build the login + callback handlers with injected dependencies.
 *
 * login:    admin-gated; returns the Meta authorization URL (JSON) — the
 *           ADMIN_REFUND_PASSWORD is never placed in a URL or browser bundle.
 * callback: validates/consumes session-bound state, exchanges the code, verifies
 *           the publish permission, selects the target account, and stores the
 *           credential atomically. Nothing is written unless every check passes,
 *           so a failed or partial authorization can never replace the active
 *           credential with a mismatched one.
 */
function createInstagramOauthHandlers(deps) {
  const {
    metaClient,
    tokenStore,
    stateStore,
    adminPassword,
    configId,
    redirectUri,
    appId,
    targetUsername,
  } = deps;

  async function login(req, res) {
    if (!configId || !redirectUri) {
      res.status(503).json({ error: 'IG_CONFIG_ID / IG_REDIRECT_URI not configured' });
      return;
    }
    const adminConfigured = Boolean(adminPassword);
    if (!adminConfigured) {
      res.status(503).json({ error: 'Admin password not configured' });
      return;
    }
    if (!timingSafeEqual(providedPassword(req), adminPassword)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    let sessionId = readSessionCookie(req);
    if (!sessionId) {
      sessionId = crypto.randomBytes(24).toString('hex');
      // Secure + HttpOnly + SameSite=Lax: sent on top-level navigations (the Meta
      // redirect back is a top-level GET), but not on cross-site subresource
      // loads. Do NOT use SameSite=None (would require Secure + risks CSRF).
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=${sessionId}; HttpOnly; Path=/; SameSite=Lax; Secure`
      );
    }
    const state = generateState();
    await stateStore.put({ value: state, sessionId, createdAt: Date.now(), consumed: false });
    res.status(200).json({ redirect_url: buildLoginUrl(appId, redirectUri, configId, state) });
  }

  async function callback(req, res) {
    const q = req.query || {};
    if (q.error) {
      res
        .status(400)
        .send(`Authorization denied: ${q.error}${q.error_reason ? ` (${q.error_reason})` : ''}`);
      return;
    }
    if (!q.state) {
      res.status(400).send('Missing state');
      return;
    }
    const sessionId = readSessionCookie(req);
    const state = await stateStore.consume(q.state, sessionId);
    if (!state) {
      res.status(400).send('Invalid, expired, already-used, or cross-session state');
      return;
    }
    if (!q.code) {
      res.status(400).send('Missing code');
      return;
    }

    // 1. Exchange the authorization code for the issued token.
    const ex = await metaClient.exchangeCode({ code: q.code, redirectUri });
    if (!ex.ok) {
      res.status(400).send(`Exchange failed: ${ex.error}`);
      return;
    }
    const accessToken = ex.access_token;

    // 2. Inspect the issued token via debug_token (the documented way to verify a
    //    system-user token's validity, type, scopes, and expiry).
    const info = await metaClient.inspectToken(accessToken);
    if (!info.ok) {
      res.status(502).send(`Token inspection failed: ${info.error}`);
      return;
    }
    if (info.is_valid === false) {
      res.status(403).send('Issued token is not valid');
      return;
    }
    const scopes = Array.isArray(info.scopes) ? info.scopes : [];
    if (!scopes.includes(PUBLISH_PERMISSION)) {
      res.status(403).send(`Missing required permission: ${PUBLISH_PERMISSION}`);
      return;
    }
    // debug_token.expires_at is authoritative: 0/absent → never-expiring → unknown.
    const expiresAt =
      typeof info.expires_at === 'number' && info.expires_at > 0 ? info.expires_at * 1000 : null;

    // 3. Discover assigned accounts and select the target account explicitly.
    const accts = await metaClient.getAssignedInstagramAccounts(accessToken);
    if (!accts.ok) {
      res.status(502).send(`Account discovery failed: ${accts.error}`);
      return;
    }
    const sel = selectAccount(accts.accounts, targetUsername);
    if (!sel.ok) {
      res.status(selectAccountStatus(sel.code)).send(sel.error);
      return;
    }

    // 4. Atomic store: token + account id + expiry together. A failed write here
    //    leaves the previous credential untouched (the store is single-write).
    try {
      await tokenStore.save({
        accessToken,
        businessId: sel.account.id,
        expiresAt,
        username: sel.account.username || targetUsername,
        tokenType: info.type || null,
      });
    } catch (err) {
      res.status(500).send(`Token storage failed: ${err.message}`);
      return;
    }
    res.status(200).send('Instagram connected');
  }

  return { login, callback };
}

module.exports = {
  AUTH_ENDPOINT,
  TOKEN_ENDPOINT,
  GRAPH_ENDPOINT,
  STATE_TTL_MS,
  REQUIRED_PERMISSIONS,
  PUBLISH_PERMISSION,
  generateState,
  buildLoginUrl,
  timingSafeEqual,
  selectAccount,
  selectAccountStatus,
  FirestoreStateStore,
  createInstagramOauthHandlers,
};

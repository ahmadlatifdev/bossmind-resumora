'use strict';
/**
 * Instagram OAuth Cloud Functions (Facebook Login for Business / Unified Login).
 *
 *   instagramOauthLogin     — admin-gated; returns the Meta authorization URL.
 *   instagramOauthCallback  — Meta redirect target; validates state, exchanges
 *                             the code, verifies the publish permission, selects
 *                             the target account, and stores the credential
 *                             atomically in Secret Manager (single JSON secret).
 *
 * State lives in Firestore (shared across instances, atomic single-use), so the
 * login and callback can run on different instances.
 *
 * Secrets (defineSecret): ADMIN_REFUND_PASSWORD (admin gate), META_APP_SECRET
 * (code exchange). The access token / account id are written to the Secret
 * Manager secret INSTAGRAM_CREDENTIALS as a single JSON document
 * {access_token, business_id, expires_at, username} — one atomic write, so the
 * publishers (socialScheduler, marketingBlast) never observe mismatched
 * credentials. The token is never returned to the client or logged.
 */
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore } = require('firebase-admin/firestore');
const {
  createInstagramOauthHandlers,
  FirestoreStateStore,
  TOKEN_ENDPOINT,
  GRAPH_ENDPOINT,
} = require('./lib/instagramOauthCore');

const adminRefundPassword = defineSecret('ADMIN_REFUND_PASSWORD');
const metaAppSecret = defineSecret('META_APP_SECRET');

const CREDENTIALS_SECRET = 'INSTAGRAM_CREDENTIALS';
const DEFAULT_TARGET_USERNAME = 'resumora_global';

function env(name) {
  return String(process.env[name] || '').trim();
}

function graphGet(path, token) {
  const sep = path.includes('?') ? '&' : '?';
  return fetch(`${GRAPH_ENDPOINT}${path}${sep}access_token=${encodeURIComponent(token)}`);
}

function realMetaClient(appId, appSecret) {
  return {
    async exchangeCode({ code, redirectUri }) {
      const params = new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        redirect_uri: redirectUri,
        code,
      });
      const res = await fetch(`${TOKEN_ENDPOINT}?${params}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error || !data.access_token) {
        return { ok: false, error: (data.error && data.error.message) || `HTTP ${res.status}` };
      }
      return { ok: true, access_token: data.access_token };
    },
    async inspectToken(token) {
      // debug_token is the documented way to inspect a system-user token: validity,
      // type (SYSTEM_USER), granted scopes, and expiry. Requires the app access token.
      const appAccessToken = `${appId}|${appSecret}`;
      const res = await fetch(
        `https://graph.facebook.com/v21.0/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(appAccessToken)}`
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error || !data.data) {
        return { ok: false, error: (data.error && data.error.message) || `HTTP ${res.status}` };
      }
      const d = data.data;
      return {
        ok: true,
        is_valid: d.is_valid === true,
        type: d.type || null,
        scopes: Array.isArray(d.scopes) ? d.scopes : [],
        expires_at: d.expires_at ? Number(d.expires_at) : 0,
      };
    },
    async getAssignedInstagramAccounts(token) {
      const res = await graphGet('/me/assigned_instagram_accounts?fields=id,username,name', token);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        return { ok: false, error: (data.error && data.error.message) || `HTTP ${res.status}` };
      }
      const accounts = (data.data || []).map((a) => ({
        id: a.id,
        username: a.username,
        name: a.name,
      }));
      return { ok: true, accounts };
    },
  };
}

function mockMetaClient() {
  return {
    async exchangeCode() {
      return { ok: true, access_token: 'MOCK_ACCESS_TOKEN' };
    },
    async inspectToken() {
      return {
        ok: true,
        is_valid: true,
        type: 'SYSTEM_USER',
        scopes: [
          'instagram_basic',
          'instagram_content_publish',
          'pages_show_list',
          'pages_read_engagement',
        ],
        expires_at: 0,
      };
    },
    async getAssignedInstagramAccounts() {
      return {
        ok: true,
        accounts: [{ id: 'ig_mock', username: 'resumora_global', name: 'Resumora' }],
      };
    },
  };
}

function mockTokenStore() {
  const db = getFirestore();
  return {
    async save(creds) {
      // Mock Secret Manager: record the write in Firestore so the emulator test
      // can assert exactly-once storage and that a replay writes nothing.
      await db.collection('oauth_token_log').add({ creds, savedAt: Date.now() });
    },
  };
}

/**
 * Production token store: a single Secret Manager version holding a JSON
 * credential document. One `addVersion` call = atomic; publishers read this one
 * secret, so a partial write is impossible.
 */
function secretManagerTokenStore() {
  const project = process.env.GCLOUD_PROJECT || 'resumora-live';

  async function adcToken() {
    const r = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      { headers: { 'Metadata-Flavor': 'Google' } }
    );
    const j = await r.json().catch(() => ({}));
    if (!j.access_token) throw new Error('no ADC token from metadata server');
    return j.access_token;
  }

  async function addVersion(name, value) {
    const tok = await adcToken();
    const body = JSON.stringify({
      payload: { data: Buffer.from(String(value)).toString('base64') },
    });
    const r = await fetch(
      `https://secretmanager.googleapis.com/v1/projects/${project}/secrets/${name}:addVersion`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
        body,
      }
    );
    if (!r.ok) throw new Error(`Secret Manager ${name} write failed: HTTP ${r.status}`);
  }

  return {
    async save(creds) {
      const doc = JSON.stringify({
        access_token: creds.accessToken,
        business_id: creds.businessId,
        expires_at: creds.expiresAt || null,
        username: creds.username || '',
        token_type: creds.tokenType || null,
      });
      await addVersion(CREDENTIALS_SECRET, doc);
    },
  };
}

function buildHandlers() {
  // .trim() is required: ADMIN_REFUND_PASSWORD may carry a trailing CRLF from
  // Secret Manager (raw bytes), which would otherwise never match the incoming
  // password and always return 401.
  const adminPassword = String(process.env.ADMIN_REFUND_PASSWORD || '').trim();
  const appId = env('META_APP_ID');
  // .trim() is required: the META_APP_SECRET secret may carry a trailing CRLF
  // (Secret Manager stores raw bytes), which would corrupt the code exchange.
  const appSecret = String(process.env.META_APP_SECRET || '').trim(); // bound via defineSecret
  const configId = env('IG_CONFIG_ID');
  const redirectUri = env('IG_REDIRECT_URI');
  const targetUsername = env('IG_TARGET_USERNAME') || DEFAULT_TARGET_USERNAME;
  const mock = env('IG_OAUTH_MOCK') === '1' || process.env.FUNCTIONS_EMULATOR === 'true';

  const metaClient = mock ? mockMetaClient() : realMetaClient(appId, appSecret);
  const tokenStore = mock ? mockTokenStore() : secretManagerTokenStore();
  const stateStore = new FirestoreStateStore(getFirestore());

  return createInstagramOauthHandlers({
    metaClient,
    tokenStore,
    stateStore,
    adminPassword,
    configId,
    redirectUri,
    appId,
    targetUsername,
  });
}

const opts = {
  region: 'us-central1',
  cors: true,
  timeoutSeconds: 60,
  memory: '256MiB',
  secrets: [adminRefundPassword, metaAppSecret],
};

exports.instagramOauthLogin = onRequest(opts, (req, res) => {
  buildHandlers().login(req, res);
});

exports.instagramOauthCallback = onRequest(opts, (req, res) => {
  buildHandlers().callback(req, res);
});

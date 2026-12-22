/**
 * Runtime Secret Manager lookup for Cloud Functions where a secret is not
 * pre-bound via defineSecret. Uses the Cloud Functions runtime service account
 * (which already has project-level secretmanager.secretAccessor) through the
 * GCE metadata token endpoint + Secret Manager REST API.
 *
 * Values are kept only in memory/process env; they are never logged or returned
 * in status/report payloads. Safe to call outside GCP: failures return ''.
 */
'use strict';

const PROJECT = 'resumora-live';
const DEFAULT_TTL_MS = 5 * 60 * 1000;
const metadataTokenUrl =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';
const secretManagerBase = 'https://secretmanager.googleapis.com/v1';
const cache = new Map();
let tokenCache = { token: '', expiresAt: 0 };

function decodeSecretPayload(data) {
  const encoded = data && data.payload && data.payload.data;
  if (!encoded) return '';
  try {
    return Buffer.from(String(encoded), 'base64').toString('utf8').trim();
  } catch {
    return '';
  }
}

async function readMetadataToken({
  fetchImpl = fetch,
  nowMs = Date.now(),
  forceRefresh = false,
} = {}) {
  if (!forceRefresh && tokenCache.token && tokenCache.expiresAt > nowMs + 30_000) {
    return tokenCache.token;
  }
  const res = await fetchImpl(metadataTokenUrl, {
    headers: { 'Metadata-Flavor': 'Google' },
  });
  if (!res || !res.ok) throw new Error('metadata_token_unavailable');
  const data = await res.json().catch(() => ({}));
  if (!data || !data.access_token) throw new Error('metadata_token_missing');
  const expiresIn = Number(data.expires_in) || 300;
  tokenCache = {
    token: data.access_token,
    expiresAt: nowMs + expiresIn * 1000,
  };
  return tokenCache.token;
}

async function readRuntimeSecret(
  name,
  { fetchImpl = fetch, nowMs = Date.now(), ttlMs = DEFAULT_TTL_MS, project = PROJECT } = {}
) {
  const key = String(name || '').trim();
  if (!key) return '';
  const cached = cache.get(key);
  if (cached && cached.expiresAt > nowMs) return cached.value;
  try {
    const token = await readMetadataToken({ fetchImpl, nowMs });
    const url = `${secretManagerBase}/projects/${encodeURIComponent(project)}/secrets/${encodeURIComponent(key)}/versions/latest:access`;
    const res = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res || !res.ok) {
      cache.set(key, { value: '', expiresAt: nowMs + ttlMs });
      return '';
    }
    const data = await res.json().catch(() => ({}));
    const value = decodeSecretPayload(data);
    cache.set(key, { value, expiresAt: nowMs + ttlMs });
    return value;
  } catch {
    cache.set(key, { value: '', expiresAt: nowMs + ttlMs });
    return '';
  }
}

async function resolveSecretsIntoEnv(env = process.env, names = [], opts = {}) {
  const out = { ...(env || {}) };
  const resolved = [];
  const missing = [];
  for (const name of names) {
    const existing = String(out[name] || '').trim();
    if (existing) continue;
    const value = await readRuntimeSecret(name, opts);
    if (value) {
      out[name] = value;
      resolved.push(name);
    } else {
      missing.push(name);
    }
  }
  return { env: out, resolved, missing };
}

function _resetRuntimeSecretCacheForTests() {
  cache.clear();
  tokenCache = { token: '', expiresAt: 0 };
}

module.exports = {
  PROJECT,
  decodeSecretPayload,
  readRuntimeSecret,
  resolveSecretsIntoEnv,
  _resetRuntimeSecretCacheForTests,
};

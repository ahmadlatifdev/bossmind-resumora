'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  decodeSecretPayload,
  readRuntimeSecret,
  resolveSecretsIntoEnv,
  _resetRuntimeSecretCacheForTests,
} = require('../lib/runtimeSecrets');

function ok(obj) {
  return { ok: true, status: 200, json: async () => obj };
}

test('decodes Secret Manager payload safely', () => {
  const encoded = Buffer.from('value-with-newline\n').toString('base64');
  assert.equal(decodeSecretPayload({ payload: { data: encoded } }), 'value-with-newline');
  assert.equal(decodeSecretPayload({}), '');
  assert.equal(decodeSecretPayload(null), '');
});

test('reads runtime secret via metadata token + Secret Manager without exposing value in metadata', async () => {
  _resetRuntimeSecretCacheForTests();
  const encoded = Buffer.from('meta-secret-value').toString('base64');
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push({ url, headers: opts.headers || {} });
    if (String(url).includes('metadata.google.internal')) {
      return ok({ access_token: 'runtime-token', expires_in: 300 });
    }
    if (String(url).includes('/secrets/META_ADS_ACCESS_TOKEN/versions/latest:access')) {
      assert.equal(opts.headers.Authorization, 'Bearer runtime-token');
      return ok({ payload: { data: encoded } });
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const now = Date.parse('2026-12-22T15:00:00Z');
  const value = await readRuntimeSecret('META_ADS_ACCESS_TOKEN', { fetchImpl, nowMs: now });
  assert.equal(value, 'meta-secret-value');
  assert.equal(calls.length, 2);
  // Cached second call does not hit network again.
  const second = await readRuntimeSecret('META_ADS_ACCESS_TOKEN', { fetchImpl, nowMs: now + 1000 });
  assert.equal(second, 'meta-secret-value');
  assert.equal(calls.length, 2);
  assert.equal(
    JSON.stringify({ resolved: ['META_ADS_ACCESS_TOKEN'] }).includes('meta-secret-value'),
    false
  );
});

test('resolves missing env keys only and keeps existing env values untouched', async () => {
  _resetRuntimeSecretCacheForTests();
  const encoded = Buffer.from('account-123').toString('base64');
  const fetchImpl = async (url) => {
    if (String(url).includes('metadata.google.internal')) {
      return ok({ access_token: 'tok', expires_in: 300 });
    }
    if (String(url).includes('META_AD_ACCOUNT_ID')) {
      return ok({ payload: { data: encoded } });
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const result = await resolveSecretsIntoEnv(
    { META_ADS_ACCESS_TOKEN: 'already-set' },
    ['META_ADS_ACCESS_TOKEN', 'META_AD_ACCOUNT_ID'],
    { fetchImpl, nowMs: 1000 }
  );
  assert.equal(result.env.META_ADS_ACCESS_TOKEN, 'already-set');
  assert.equal(result.env.META_AD_ACCOUNT_ID, 'account-123');
  assert.deepEqual(result.resolved, ['META_AD_ACCOUNT_ID']);
  assert.deepEqual(result.missing, []);
  assert.equal(
    JSON.stringify({ resolved: result.resolved, missing: result.missing }).includes('account-123'),
    false
  );
});

test('fails closed when metadata/Secret Manager unavailable', async () => {
  _resetRuntimeSecretCacheForTests();
  const fetchImpl = async () => ({ ok: false, status: 403, json: async () => ({}) });
  const result = await resolveSecretsIntoEnv({}, ['META_ADS_ACCESS_TOKEN', 'META_AD_ACCOUNT_ID'], {
    fetchImpl,
    nowMs: 1000,
  });
  assert.equal(result.env.META_ADS_ACCESS_TOKEN, undefined);
  assert.deepEqual(result.missing, ['META_ADS_ACCESS_TOKEN', 'META_AD_ACCOUNT_ID']);
});

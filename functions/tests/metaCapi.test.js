'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getMetaCapiConfig,
  buildMetaCapiPurchasePayload,
  forwardVerifiedPurchaseToMetaCapi,
} = require('../lib/metaCapi');

function mockDb(initialDocs = {}) {
  const store = new Map(Object.entries(initialDocs));
  return {
    store,
    collection(name) {
      return {
        doc(id) {
          const key = `${name}/${id}`;
          return {
            async get() {
              return {
                exists: store.has(key),
                data: () => store.get(key),
              };
            },
            async set(value) {
              store.set(key, { ...(store.get(key) || {}), ...value });
            },
          };
        },
      };
    },
  };
}

test('Meta CAPI disabled without token/pixel and requires consent + confirmed paid purchase', async () => {
  const missing = getMetaCapiConfig({});
  assert.equal(missing.configured, false);
  const env = { META_CAPI_TOKEN: 'capi-secret', META_PIXEL_ID: '123456789012345' };
  const config = getMetaCapiConfig(env);
  assert.equal(config.configured, true);
  assert.equal(config.version, 'v27.0');

  const skipped = await forwardVerifiedPurchaseToMetaCapi({
    db: mockDb(),
    sessionId: 'cs_1',
    env: {},
  });
  assert.equal(skipped.skipped, 'meta_capi_not_configured');

  const noConsentDb = mockDb({
    'revenue_ledger/cs_1': {
      sessionId: 'cs_1',
      grossUsd: 39.2,
      currency: 'usd',
      paymentStatus: 'paid',
    },
  });
  const noConsent = await forwardVerifiedPurchaseToMetaCapi({
    db: noConsentDb,
    sessionId: 'cs_1',
    env,
  });
  assert.equal(noConsent.skipped, 'marketing_consent_missing');
  assert.equal(noConsent.sent, false);
});

test('Meta CAPI payload uses Stripe session ID as event_id and contains no PII', () => {
  const payload = buildMetaCapiPurchasePayload({
    sessionId: 'cs_test_123',
    amount: 39.2,
    currency: 'usd',
    eventTimeMs: Date.parse('2026-12-21T15:00:00Z'),
    consentGranted: true,
  });
  assert.equal(payload.data[0].event_name, 'Purchase');
  assert.equal(payload.data[0].event_id, 'cs_test_123');
  assert.equal(payload.data[0].action_source, 'website');
  assert.equal(payload.data[0].custom_data.value, 39.2);
  assert.equal(payload.data[0].custom_data.currency, 'USD');
  assert.equal(payload.data[0].user_data, undefined);
  assert.equal(
    buildMetaCapiPurchasePayload({ sessionId: 'x', amount: 10, consentGranted: false }),
    null
  );
});

test('Meta CAPI supports dataset ID and checkout marketing consent from attribution', async () => {
  const env = { META_CAPI_TOKEN: 'capi-secret', META_DATASET_ID: '123456789012345' };
  const config = getMetaCapiConfig(env);
  assert.equal(config.configured, true);
  assert.equal(config.datasetId, '123456789012345');
  const db = mockDb({
    'revenue_ledger/cs_attr_consent': {
      sessionId: 'cs_attr_consent',
      grossUsd: 39.2,
      currency: 'usd',
      paymentStatus: 'paid',
      attribution: { utm_source: 'meta', marketing_consent: '1' },
    },
    'revenue_ledger/cs_attr_denied': {
      sessionId: 'cs_attr_denied',
      grossUsd: 39.2,
      currency: 'usd',
      paymentStatus: 'paid',
      attribution: { utm_source: 'meta', marketing_consent: '0' },
    },
  });
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url: String(url), body: String(opts.body) });
    return { ok: true, status: 200, json: async () => ({ events_received: 1 }) };
  };
  const denied = await forwardVerifiedPurchaseToMetaCapi({
    db,
    sessionId: 'cs_attr_denied',
    env,
    fetchImpl,
  });
  assert.equal(denied.skipped, 'marketing_consent_missing');
  assert.equal(calls.length, 0);

  const sent = await forwardVerifiedPurchaseToMetaCapi({
    db,
    sessionId: 'cs_attr_consent',
    env,
    fetchImpl,
  });
  assert.equal(sent.sent, true);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.includes('/v27.0/123456789012345/events'));
  assert.ok(calls[0].body.includes('event_id'));
  assert.equal(calls[0].body.includes('capi-secret'), true); // token only in form body, never logged
  assert.equal(JSON.stringify(sent).includes('capi-secret'), false);
});

test('Meta CAPI can use the Firestore-reconciled website dataset ID with only CAPI token in env', async () => {
  const db = mockDb({
    'ads_guardrails/meta_ads_accounting': {
      datasetId: '123456789012345',
      metaPixelConfigured: true,
    },
    'revenue_ledger/cs_fallback': {
      sessionId: 'cs_fallback',
      grossUsd: 39.2,
      currency: 'usd',
      paymentStatus: 'paid',
      marketingConsent: true,
    },
  });
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url: String(url), body: String(opts.body) });
    return { ok: true, status: 200, json: async () => ({ events_received: 1 }) };
  };
  const sent = await forwardVerifiedPurchaseToMetaCapi({
    db,
    sessionId: 'cs_fallback',
    env: { META_CAPI_TOKEN: 'capi-token-only' },
    fetchImpl,
  });
  assert.equal(sent.ok, true);
  assert.equal(sent.sent, true);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.includes('/v27.0/123456789012345/events'));
  assert.equal(JSON.stringify(sent).includes('capi-token-only'), false);
});

test('Meta CAPI sends once idempotently and never leaks token on errors', async () => {
  const env = { META_CAPI_TOKEN: 'capi-secret-token', META_PIXEL_ID: '123456789012345' };
  const db = mockDb({
    'revenue_ledger/cs_paid': {
      sessionId: 'cs_paid',
      grossUsd: 39.2,
      currency: 'usd',
      paymentStatus: 'paid',
      marketingConsent: true,
    },
  });
  let calls = 0;
  const fetchImpl = async (url, opts) => {
    calls += 1;
    assert.ok(url.includes('/v27.0/123456789012345/events'));
    assert.ok(String(opts.body).includes('event_id'));
    return { ok: true, status: 200, json: async () => ({ events_received: 1 }) };
  };
  const sent = await forwardVerifiedPurchaseToMetaCapi({
    db,
    sessionId: 'cs_paid',
    env,
    nowMs: Date.parse('2026-12-21T15:00:00Z'),
    fetchImpl,
  });
  assert.equal(sent.ok, true);
  assert.equal(sent.sent, true);
  assert.equal(sent.eventsReceived, 1);
  assert.equal(calls, 1);
  assert.equal(db.store.has('meta_capi_events/cs_paid'), true);

  const duplicate = await forwardVerifiedPurchaseToMetaCapi({
    db,
    sessionId: 'cs_paid',
    env,
    fetchImpl,
  });
  assert.equal(duplicate.skipped, 'duplicate_event_id_prevented');
  assert.equal(calls, 1);

  const errDb = mockDb({
    'revenue_ledger/cs_err': {
      sessionId: 'cs_err',
      grossUsd: 10,
      currency: 'usd',
      paymentStatus: 'paid',
      marketingConsent: true,
    },
  });
  const failed = await forwardVerifiedPurchaseToMetaCapi({
    db: errDb,
    sessionId: 'cs_err',
    env,
    fetchImpl: async () => ({
      ok: false,
      status: 500,
      json: async () => ({ error: { message: 'bad capi-secret-token' } }),
    }),
  });
  assert.equal(failed.ok, false);
  assert.equal(String(failed.error).includes('capi-secret-token'), false);
});

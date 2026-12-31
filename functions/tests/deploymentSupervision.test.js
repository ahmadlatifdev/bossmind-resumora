'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('../selfHeal');

function baseObservations(overrides = {}) {
  return {
    hosting: [],
    env: {
      stripeSecret: { present: true, ok: true, kind: 'expected_prefix' },
      webhookSecret: { present: true, ok: true, kind: 'expected_prefix' },
      publishableKey: null,
      prices: {},
      resend: { present: true, ok: true },
      adminPasswordConfigured: true,
    },
    ...overrides,
  };
}

test('deployment supervision: stalled started record is flagged', () => {
  const at = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(); // 3h
  const result = analyze(
    baseObservations({ deployment: { conclusion: 'started', runId: '123', at } })
  );
  assert.ok(result.findings.some((f) => f.code === 'deployment_stalled'));
});

test('deployment supervision: fresh started record is NOT flagged (deploy still running)', () => {
  const at = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // 10m
  const result = analyze(
    baseObservations({ deployment: { conclusion: 'started', runId: '124', at } })
  );
  assert.ok(!result.findings.some((f) => f.code === 'deployment_stalled'));
});

test('deployment supervision: cancelled without newer completion is flagged after 2h', () => {
  const at = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString();
  const result = analyze(
    baseObservations({ deployment: { conclusion: 'cancelled', runId: '125', at } })
  );
  assert.ok(result.findings.some((f) => f.code === 'deployment_cancelled_unresolved'));
});

test('deployment supervision: successful completion produces no deployment finding', () => {
  const at = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const result = analyze(
    baseObservations({ deployment: { conclusion: 'success', runId: '126', at } })
  );
  assert.ok(!result.findings.some((f) => String(f.code).startsWith('deployment_')));
});

test('customer API probes verify auth-gated availability (expected 401, not CDN 403)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'selfHeal.js'), 'utf8');
  assert.ok(src.includes('/api/resume/parse'), 'parse gateway probed');
  assert.ok(src.includes('/api/resume/pdf'), 'pdf gateway probed');
  assert.ok(src.includes('/api/refunds'), 'refunds gateway probed');
  assert.ok(src.includes('expectedStatus: 401'), 'auth-gated probes require a 401 answer');
  assert.ok(
    src.replace(/\s+/g, ' ').includes('expectedStatus != null ? res.status === expectedStatus'),
    'a CDN 403 or 5xx on a customer API is an availability regression'
  );
});

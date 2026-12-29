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

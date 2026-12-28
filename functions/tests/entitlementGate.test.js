'use strict';

/**
 * Active-entitlement decision tests — unpaid / paid / refunded / revoked /
 * complimentary states (single source of truth: functions/lib/entitlementGate.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateEntitlementState } = require('../lib/entitlementGate');

test('entitlement gate: unpaid account is inactive even with a stale planId', () => {
  assert.deepEqual(evaluateEntitlementState({ planId: 'balanced' }), {
    active: false,
    plan: 'balanced',
    complimentary: false,
    reason: 'unpaid',
  });
});

test('entitlement gate: paid account is active with its plan', () => {
  const r = evaluateEntitlementState({ planId: 'balanced', paid: true });
  assert.equal(r.active, true);
  assert.equal(r.plan, 'balanced');
  assert.equal(r.reason, 'paid');
});

test('entitlement gate: refunded account is inactive even with paid=true and a plan', () => {
  const r = evaluateEntitlementState({ planId: 'balanced', paid: true, paymentStatus: 'refunded' });
  assert.equal(r.active, false);
  assert.equal(r.reason, 'revoked');
  const r2 = evaluateEntitlementState({
    planId: 'professional',
    paid: true,
    refundedAt: '2026-01-01',
  });
  assert.equal(r2.active, false);
  assert.equal(r2.reason, 'revoked');
});

test('entitlement gate: revoked entitlementState is inactive', () => {
  const r = evaluateEntitlementState({
    planId: 'professional',
    paid: true,
    subscriptionStatus: 'active',
    entitlementState: 'revoked',
  });
  assert.equal(r.active, false);
  assert.equal(r.reason, 'revoked');
});

test('entitlement gate: authorized complimentary access (advanced) is preserved', () => {
  const r = evaluateEntitlementState({ planId: 'advanced' });
  assert.equal(r.active, true);
  assert.equal(r.complimentary, true);
  assert.equal(r.reason, 'complimentary');
});

test('entitlement gate: subscription active state counts as paid', () => {
  const r = evaluateEntitlementState({ planId: 'basic', subscriptionStatus: 'active' });
  assert.equal(r.active, true);
  assert.equal(r.reason, 'paid');
});

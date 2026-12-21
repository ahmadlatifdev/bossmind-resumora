'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveSessionOwner, buildVerifiedPurchase } = require('../lib/checkoutVerification');

function paidSession(overrides = {}) {
  return {
    id: 'cs_live_test_123',
    mode: 'payment',
    status: 'complete',
    payment_status: 'paid',
    amount_total: 3920,
    currency: 'usd',
    livemode: true,
    client_reference_id: 'uid_123|utm_source=google&gclid=abc',
    metadata: {},
    ...overrides,
  };
}

test('extracts Firebase UID from compound client_reference_id and metadata', () => {
  assert.equal(resolveSessionOwner(paidSession()), 'uid_123');
  assert.equal(resolveSessionOwner(paidSession({ client_reference_id: 'uid_456' })), 'uid_456');
  assert.equal(
    resolveSessionOwner(
      paidSession({ client_reference_id: '', metadata: { firebaseUid: 'uid_789' } })
    ),
    'uid_789'
  );
});

test('verified paid session returns real transaction id, value, currency, plan', () => {
  const v = buildVerifiedPurchase(paidSession(), { uid: 'uid_123' });
  assert.equal(v.verified, true);
  assert.equal(v.transactionId, 'cs_live_test_123');
  assert.equal(v.amount, 39.2);
  assert.equal(v.amountCents, 3920);
  assert.equal(v.currency, 'USD');
  assert.equal(v.planId, 'balanced');
  assert.equal(v.paymentStatus, 'paid');
});

test('rejects different user, unpaid, incomplete, zero amount, invalid currency', () => {
  assert.equal(buildVerifiedPurchase(paidSession(), { uid: 'other' }).reason, 'ownership_mismatch');
  assert.equal(buildVerifiedPurchase(paidSession(), {}).reason, 'ownership_mismatch');
  assert.equal(
    buildVerifiedPurchase(paidSession({ payment_status: 'unpaid' }), { uid: 'uid_123' }).reason,
    'payment_not_completed'
  );
  assert.equal(
    buildVerifiedPurchase(paidSession({ status: 'open' }), { uid: 'uid_123' }).reason,
    'session_not_complete'
  );
  assert.equal(
    buildVerifiedPurchase(paidSession({ amount_total: 0 }), { uid: 'uid_123' }).reason,
    'invalid_amount'
  );
  assert.equal(
    buildVerifiedPurchase(paidSession({ currency: '' }), { uid: 'uid_123' }).reason,
    'invalid_currency'
  );
  assert.equal(
    buildVerifiedPurchase(paidSession({ mode: 'setup' }), { uid: 'uid_123' }).reason,
    'unsupported_mode'
  );
  assert.equal(buildVerifiedPurchase(null, { uid: 'uid_123' }).reason, 'session_not_found');
});

test('accepts LAUNCH20 discounted amount and explicit resolved plan id', () => {
  const v = buildVerifiedPurchase(paidSession({ amount_total: 2320 }), {
    uid: 'uid_123',
    planId: 'basic',
  });
  assert.equal(v.verified, true);
  assert.equal(v.amount, 23.2);
  assert.equal(v.planId, 'basic');
});

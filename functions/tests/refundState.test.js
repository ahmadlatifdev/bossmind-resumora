'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

test('refund state engine: all customer conditions map to the correct control', async () => {
  const { refundButtonState } = await import('../../src/lib/refundState.mjs');

  // No plan → no refund control.
  assert.equal(refundButtonState({}).state, 'no_plan');

  // Verification pending → disabled "verifying".
  assert.equal(refundButtonState({ hasActivePaidPlan: true, eligible: null }).state, 'verifying');

  // Verification temporarily unavailable → retry action.
  assert.equal(
    refundButtonState({ hasActivePaidPlan: true, eligible: null, verificationUnavailable: true })
      .state,
    'retry'
  );

  // Eligible payment → Request Refund.
  assert.equal(
    refundButtonState({ hasActivePaidPlan: true, eligible: true, refundCents: 4900 }).state,
    'eligible'
  );

  // Partial refund available → Request Remaining Refund.
  assert.equal(
    refundButtonState({
      hasActivePaidPlan: true,
      eligible: true,
      refundCents: 3283,
      refunds: [{ status: 'completed' }],
      paymentStatus: 'paid',
    }).state,
    'partial'
  );

  // Refund processing → Track Refund.
  assert.equal(
    refundButtonState({
      hasActivePaidPlan: true,
      eligible: true,
      refundCents: 100,
      refunds: [{ status: 'pending' }],
    }).state,
    'processing'
  );

  // Fully refunded → View Refund Details.
  assert.equal(
    refundButtonState({
      hasActivePaidPlan: true,
      eligible: false,
      refundCents: 0,
      paymentStatus: 'refunded',
    }).state,
    'refunded'
  );

  // Ineligible payment (balance exists but policy denies) → View Refund Eligibility.
  assert.equal(
    refundButtonState({ hasActivePaidPlan: true, eligible: false, refundCents: 4900 }).state,
    'ineligible'
  );
});

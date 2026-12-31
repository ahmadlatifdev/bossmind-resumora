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

test('receipt selection matches the verified current purchase, not historical refunds', async () => {
  const { selectCurrentReceipt } = await import('../../src/lib/refundState.mjs');
  const payments = [
    {
      id: 'ch_basic_old',
      status: 'refunded',
      created: '2026-11-08T00:00:00.000Z',
      receipt_url: 'https://receipt/basic',
    },
    {
      id: 'ch_pro_current',
      status: 'succeeded',
      created: '2026-12-27T18:14:21.000Z',
      receipt_url: 'https://receipt/pro',
    },
  ];
  assert.equal(selectCurrentReceipt(payments, 'ch_pro_current').receipt_url, 'https://receipt/pro');
  assert.equal(selectCurrentReceipt(payments, null), null);
  assert.equal(selectCurrentReceipt(payments, 'ch_missing'), null);
  assert.equal(
    selectCurrentReceipt([{ id: 'ch_current', status: 'succeeded' }, ...payments], 'ch_current'),
    null
  );
  // A refunded-only history never yields a receipt for the current purchase.
  assert.equal(
    selectCurrentReceipt([payments[0]], 'ch_pro_current'),
    null,
    'historical refunded charge is not presented as current-purchase receipt'
  );
  assert.equal(selectCurrentReceipt([], null), null);
});

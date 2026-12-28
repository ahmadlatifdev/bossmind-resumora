'use strict';

/**
 * Handler-level refund-purchase tests: the REAL production resolver
 * (billingEndpoints.resolveRefundablePurchase) driven with a MOCKED Stripe
 * client and the local Firestore emulator (demo project, synthetic data).
 *
 * Run: npx firebase-tools emulators:exec --config <temp-config> --only firestore
 *      --project demo-resumora "node --test functions/tests/emulator/emulator-refund.spec.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const {
  resolveRefundablePurchase,
  validateRefundIdentity,
  isRefundAlreadyProcessed,
} = require('../../billingEndpoints');
const { remainingRefundableCents } = require('../../lib/refundEngine');

if (!getApps().length) initializeApp({ projectId: 'demo-resumora' });
const db = getFirestore();

function mockStripe({ charge, intent, listCharges = [] }) {
  return {
    paymentIntents: {
      retrieve: async () => intent,
    },
    charges: {
      retrieve: async () => charge,
      list: async () => ({ data: listCharges }),
    },
  };
}

const BASE_CHARGE = {
  id: 'ch_test_1',
  object: 'charge',
  paid: true,
  refunded: false,
  currency: 'usd',
  amount: 4900,
  amount_captured: 4900,
  amount_refunded: 0,
  created: 1700000000,
  payment_intent: 'pi_test_1',
};

test('handler: resolves the stored intent via its latest_charge', async () => {
  const stripe = mockStripe({
    intent: { id: 'pi_test_1', status: 'succeeded', latest_charge: 'ch_test_1' },
    charge: BASE_CHARGE,
  });
  const p = await resolveRefundablePurchase(stripe, {
    stripeCustomerId: 'cus_x',
    lastPaymentIntentId: 'pi_test_1',
  });
  assert.equal(p.paymentIntentId, 'pi_test_1');
  assert.equal(p.chargeId, 'ch_test_1');
  assert.equal(p.currency, 'usd');
  assert.equal(p.remainingCents, 4900);
});

test('handler: explicit ZERO captured amount yields zero refundable balance (no fallback)', async () => {
  const stripe = mockStripe({
    intent: { id: 'pi_test_1', status: 'succeeded', latest_charge: 'ch_zero' },
    charge: { ...BASE_CHARGE, id: 'ch_zero', amount_captured: 0 },
  });
  const p = await resolveRefundablePurchase(stripe, {
    stripeCustomerId: 'cus_x',
    lastPaymentIntentId: 'pi_test_1',
  });
  assert.equal(p, null, 'zero-capture purchase is not refundable');
  // Pure rule confirmation.
  assert.equal(
    remainingRefundableCents({ amount: 4900, amount_captured: 0, amount_refunded: 0 }),
    0
  );
});

test('handler: partial refunds reduce the remaining balance (charge-level accounting)', async () => {
  const stripe = mockStripe({
    intent: { id: 'pi_test_1', status: 'succeeded', latest_charge: 'ch_part' },
    charge: { ...BASE_CHARGE, id: 'ch_part', amount_captured: 4900, amount_refunded: 1617 },
  });
  const p = await resolveRefundablePurchase(stripe, {
    stripeCustomerId: 'cus_x',
    lastPaymentIntentId: 'pi_test_1',
  });
  assert.equal(p.remainingCents, 3283);
});

test('handler: fully refunded charge is excluded and falls back to the next eligible charge', async () => {
  const stripe = mockStripe({
    intent: null,
    listCharges: [
      { ...BASE_CHARGE, id: 'ch_refunded', refunded: true, amount_refunded: 4900 },
      { ...BASE_CHARGE, id: 'ch_ok', payment_intent: 'pi_ok' },
    ],
  });
  const p = await resolveRefundablePurchase(stripe, { stripeCustomerId: 'cus_x' });
  assert.equal(p.chargeId, 'ch_ok');
  assert.equal(p.remainingCents, 4900);
});

test('handler: capture-lower-than-authorization uses the captured amount', async () => {
  const stripe = mockStripe({
    intent: { id: 'pi_test_1', status: 'succeeded', latest_charge: 'ch_cap' },
    charge: {
      ...BASE_CHARGE,
      id: 'ch_cap',
      amount: 4900,
      amount_captured: 3200,
      amount_refunded: 0,
    },
  });
  const p = await resolveRefundablePurchase(stripe, {
    stripeCustomerId: 'cus_x',
    lastPaymentIntentId: 'pi_test_1',
  });
  assert.equal(p.remainingCents, 3200);
});

test('identity validation: missing identifiers rejected, mismatch rejected, exact match ok', () => {
  const purchase = {
    chargeId: 'ch_1',
    currency: 'usd',
    paymentIntentId: 'pi_1',
    remainingCents: 100,
  };
  const missing = validateRefundIdentity({ clientChargeId: '', clientCurrency: '', purchase });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'REFUND_PURCHASE_IDENTITY_REQUIRED');
  const mismatch = validateRefundIdentity({
    clientChargeId: 'ch_2',
    clientCurrency: 'usd',
    purchase,
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, 'REFUND_PURCHASE_MISMATCH');
  const badCurrency = validateRefundIdentity({
    clientChargeId: 'ch_1',
    clientCurrency: 'cad',
    purchase,
  });
  assert.equal(badCurrency.ok, false);
  assert.deepEqual(
    validateRefundIdentity({ clientChargeId: 'ch_1', clientCurrency: 'usd', purchase }),
    { ok: true }
  );
});

test('duplicate submissions: any processed-refund marker is terminal', () => {
  assert.equal(isRefundAlreadyProcessed({}), false);
  assert.equal(isRefundAlreadyProcessed({ paymentStatus: 'paid' }), false);
  assert.equal(isRefundAlreadyProcessed({ paymentStatus: 'refunded' }), true);
  assert.equal(isRefundAlreadyProcessed({ refundedAt: '2026-01-01T00:00:00Z' }), true);
  assert.equal(isRefundAlreadyProcessed({ entitlementState: 'revoked' }), true);
});

test('concurrent requests: refund idempotency key binds to the exact charge + approved amount', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'billingEndpoints.js'), 'utf8');
  // The endpoint must create the Stripe refund with a deterministic idempotency
  // key derived from uid + charge + approved amount, so concurrent duplicates
  // collapse to ONE refund and drifted amounts produce a different key.
  assert.ok(
    src.includes('idempotencyKey: `client_refund_${uid}_${chargeId}_${refundAmount}`'),
    'refund creation uses charge+amount-bound idempotency'
  );
});

test('handler scope: purchase + stripeCustomerId declared before saveRefundRecord uses (false-positive guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'billingEndpoints.js'), 'utf8');
  const start = src.indexOf('exports.processClientRefund =');
  const end = src.indexOf('exports.getRefundPreviewV2 =');
  const block = src.slice(start, end);
  const decl = (name) => {
    const i = block.indexOf(name);
    return i;
  };
  // Both bindings are declared inside the same handler scope...
  assert.ok(block.includes('const stripeCustomerId ='), 'stripeCustomerId declared in handler');
  assert.ok(
    block.includes('const purchase = await resolveRefundablePurchase'),
    'purchase declared in handler'
  );
  assert.ok(
    block.includes('const { paymentIntentId, remainingCents, chargedAt, chargeId } = purchase'),
    'chargeId destructured from purchase in handler'
  );
  // ...and BEFORE the saveRefundRecord call that consumes them.
  const saveIdx = block.indexOf('saveRefundRecord({');
  const purchaseIdx = decl('const purchase =');
  const custIdx = decl('const stripeCustomerId =');
  assert.ok(purchaseIdx !== -1 && purchaseIdx < saveIdx, 'purchase declared before use');
  assert.ok(custIdx !== -1 && custIdx < saveIdx, 'stripeCustomerId declared before use');
});

test('emulator: refund resolver reads the user record from Firestore (demo project)', async () => {
  const uid = `refund-user-${Date.now()}`;
  await db.collection('users').doc(uid).set({
    stripeCustomerId: 'cus_demo',
    lastPaymentIntentId: 'pi_demo',
  });
  const stripe = mockStripe({
    intent: { id: 'pi_demo', status: 'succeeded', latest_charge: 'ch_demo' },
    charge: { ...BASE_CHARGE, id: 'ch_demo', payment_intent: 'pi_demo' },
  });
  const snap = await db.collection('users').doc(uid).get();
  const p = await resolveRefundablePurchase(stripe, snap.data());
  assert.equal(p.chargeId, 'ch_demo');
  await db.collection('users').doc(uid).delete();
});

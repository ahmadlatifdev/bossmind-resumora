'use strict';

/**
 * Payment-history gateway tests with CONTROLLED (mocked) Stripe responses.
 * No live financial transactions, no real keys. Verifies ownership-only
 * resolution, masking, status mapping, receipts and partial-refund display.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPaymentHistory, isRefundAlreadyProcessed } = require('../billingEndpoints');

function fakeFirestore(userDoc) {
  return {
    collection(name) {
      assert.equal(name, 'users');
      return {
        doc(uid) {
          return {
            async get() {
              return {
                exists: Boolean(userDoc),
                data: () => (userDoc ? { ...userDoc } : undefined),
              };
            },
          };
        },
      };
    },
  };
}

function fakeStripe(chargesByQuery) {
  return {
    charges: {
      async list(params) {
        const key = params.customer || `pi:${params.payment_intent || ''}`;
        return { data: chargesByQuery[key] || [] };
      },
    },
  };
}

test('payment history resolves ONLY from the authenticated user record (ownership)', async () => {
  const stripe = fakeStripe({
    cus_owner: [
      {
        id: 'ch_owner1',
        status: 'succeeded',
        amount: 4900,
        amount_refunded: 0,
        currency: 'usd',
        refunded: false,
        created: 1735276800,
        payment_method_details: { card: { brand: 'visa', last4: '4242' } },
        receipt_url: 'https://pay.stripe.com/r/own',
      },
    ],
  });
  const db = fakeFirestore({ stripeCustomerId: 'cus_owner', lastPaymentIntentId: 'pi_1' });
  const payments = await buildPaymentHistory(stripe, db, 'uid_owner');
  assert.equal(payments.length, 1);
  assert.equal(payments[0].amount, 4900);
  assert.equal(payments[0].currency, 'usd');
  assert.equal(payments[0].status, 'succeeded');
  assert.equal(payments[0].masked_reference, 'ch_ow…ner1');
  assert.equal(payments[0].brand, 'visa');
  assert.equal(payments[0].last4, '4242');
  assert.ok(payments[0].receipt_url.includes('pay.stripe.com'));
});

test('payment history falls back to the user PaymentIntent (no customer id)', async () => {
  const stripe = fakeStripe({
    'pi:pi_9': [
      {
        id: 'ch_pi',
        status: 'succeeded',
        amount: 2900,
        amount_refunded: 0,
        currency: 'usd',
        refunded: false,
        created: 1735276800,
      },
    ],
  });
  const db = fakeFirestore({ lastPaymentIntentId: 'pi_9' });
  const payments = await buildPaymentHistory(stripe, db, 'uid_pi');
  assert.equal(payments.length, 1);
  assert.equal(payments[0].amount, 2900);
});

test('payment history never exposes another customer (empty record -> empty list)', async () => {
  const stripe = fakeStripe({
    cus_other: [
      {
        id: 'ch_x',
        status: 'succeeded',
        amount: 7900,
        amount_refunded: 0,
        currency: 'usd',
        refunded: false,
      },
    ],
  });
  const db = fakeFirestore({}); // user has NO stripe linkage
  const payments = await buildPaymentHistory(stripe, db, 'uid_empty');
  assert.deepEqual(payments, []);
});

test('partial refunds map to partial_refund with the historical amount intact', async () => {
  const stripe = fakeStripe({
    cus_p: [
      {
        id: 'ch_part',
        status: 'succeeded',
        amount: 4900,
        amount_refunded: 957,
        currency: 'usd',
        refunded: false,
        created: 1735276800,
      },
    ],
  });
  const db = fakeFirestore({ stripeCustomerId: 'cus_p' });
  const payments = await buildPaymentHistory(stripe, db, 'uid_p');
  assert.equal(payments[0].status, 'partial_refund');
  assert.equal(payments[0].amount, 4900);
  assert.equal(payments[0].amount_refunded, 957);
});

test('duplicate refund protection is terminal', () => {
  assert.equal(isRefundAlreadyProcessed({ paymentStatus: 'refunded' }), true);
  assert.equal(isRefundAlreadyProcessed({ refundedAt: '2026-01-01' }), true);
  assert.equal(isRefundAlreadyProcessed({ entitlementState: 'revoked' }), true);
  assert.equal(isRefundAlreadyProcessed({ paymentStatus: 'paid' }), false);
});

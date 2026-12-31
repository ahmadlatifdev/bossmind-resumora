'use strict';

const { test, mock, after } = require('node:test');
const assert = require('node:assert/strict');

// One-time checkout with no Stripe Customer matching the Firebase login.
// Keep the actual preview handlers, purchase resolver and refund calculations.
const accounts = {
  owner: { planId: 'balanced', paymentStatus: 'paid', lastPaymentIntentId: 'pi_owner' },
  unlinked: { planId: 'balanced', paymentStatus: 'paid' },
  legacy: { planId: 'balanced', paymentStatus: 'paid' },
  foreign: { planId: 'balanced', paymentStatus: 'paid', lastPaymentIntentId: 'pi_owner' },
  indexed: { planId: 'balanced', paymentStatus: 'paid' },
  wrongOwner: { planId: 'balanced', paymentStatus: 'paid' },
  wrongPlan: { planId: 'basic', paymentStatus: 'paid' },
  refunded: { planId: 'balanced', paymentStatus: 'paid' },
  prorated: { planId: 'balanced', paymentStatus: 'paid' },
};
const currentCheckouts = {
  indexed: 'cs_indexed',
  wrongOwner: 'cs_owner',
  wrongPlan: 'cs_wrongPlan',
};
const serviceEvents = new Map();
function checkout(uid, id = uid, created = 1700000000) {
  return {
    id: 'cs_' + id,
    metadata: { firebaseUid: uid, planId: 'balanced' },
    client_reference_id: uid,
    amount_total: 4900,
    payment_intent: 'pi_' + id,
    status: 'complete',
    payment_status: 'paid',
    mode: 'payment',
    currency: 'usd',
    customer: null,
    created,
  };
}
// Stripe returns newest first. A previous, still-paid charge must not be selected.
const sessions = [
  checkout('owner'),
  checkout('legacy'),
  checkout('indexed'),
  checkout('wrongOwner'),
  checkout('wrongPlan'),
  checkout('prorated'),
  checkout('refunded'),
  checkout('refunded', 'earlier', 1600000000),
];
const charges = sessions.map((session) => ({
  id: 'ch_' + session.id.slice(3),
  payment_intent: session.payment_intent,
  status: 'succeeded',
  paid: true,
  amount: 4900,
  amount_captured: 4900,
  amount_refunded: session.id === 'cs_refunded' ? 4900 : 0,
  refunded: session.id === 'cs_refunded',
  currency: 'usd',
  created: session.created,
  customer: null,
}));
const stripe = {
  refunds: { create: mock.fn(async () => assert.fail('Unexpected refund submission')) },
  checkout: {
    sessions: {
      async retrieve(id) {
        return sessions.find((s) => s.id === id);
      },
      async list({ status, payment_intent }) {
        const data = sessions.filter(
          (s) =>
            (!status || s.status === status) &&
            (!payment_intent || s.payment_intent === payment_intent)
        );
        return { data, has_more: false };
      },
    },
  },
  customers: { list: async () => ({ data: [] }) },
  paymentIntents: {
    async retrieve(id) {
      const charge = charges.find((c) => c.payment_intent === id);
      assert.ok(charge);
      return {
        id,
        status: 'succeeded',
        amount: charge.amount,
        currency: charge.currency,
        latest_charge: charge.id,
        customer: null,
      };
    },
  },
  charges: {
    async retrieve(id) {
      const charge = charges.find((c) => c.id === id);
      assert.ok(charge);
      return charge;
    },
    async list({ customer }) {
      // A different account's charge exists but cannot be claimed via request parameters.
      const unrelated = { ...charges[0], id: 'ch_other', payment_intent: 'pi_other' };
      return { data: customer === 'cus_other' ? [unrelated] : [] };
    },
  },
};

mock.method(require('firebase-admin/auth'), 'getAuth', () => ({
  async verifyIdToken(token) {
    if (!Object.hasOwn(accounts, token)) throw new Error('Invalid test token');
    return { uid: token, email: 'login@example.invalid' };
  },
}));
mock.method(require('firebase-admin/firestore'), 'getFirestore', () => ({
  collection(name) {
    if (name === 'stripe_current_checkouts') {
      return {
        doc(uid) {
          const sessionId = currentCheckouts[uid];
          return { get: async () => ({ exists: !!sessionId, data: () => ({ sessionId }) }) };
        },
      };
    }
    if (name === 'ServiceEvents' || name === 'Refunds') {
      return {
        where(field, op, id) {
          assert.equal(field, 'customer_id');
          assert.equal(op, '==');
          const events = name === 'ServiceEvents' ? serviceEvents.get(id) || [] : [];
          const docs = events.map((type) => ({ data: () => ({ event_type: type }) }));
          return { limit: () => ({ get: async () => ({ docs }) }) };
        },
      };
    }
    assert.equal(name, 'users');
    return {
      doc(uid) {
        return { get: async () => ({ exists: !!accounts[uid], data: () => accounts[uid] }) };
      },
    };
  },
}));
mock.method(require('../lib/serviceDelivery'), 'ensurePlansSeeded', async () => {});
mock.method(require('../lib/stripeSecrets'), 'getStripeClient', () => stripe);
mock.method(require('firebase-functions/v2/https'), 'onRequest', (_, handler) => handler);
after(() => mock.restoreAll());

const handlers = {};
require('../billingEndpoints').registerBillingEndpoints(handlers);

async function request(name, token, method = 'GET', params = {}) {
  const req = {
    method,
    query: method === 'GET' ? params : {},
    body: method === 'POST' ? params : {},
    get: (key) => (key.toLowerCase() === 'authorization' ? 'Bearer ' + token : ''),
  };
  const res = {
    set() {},
    status(code) {
      this.code = code;
      return this;
    },
    json(data) {
      this.body = data;
    },
  };
  await handlers[name](req, res);
  return res;
}

const conflictingParams = {
  userId: 'owner',
  customerId: 'cus_other',
  subscriptionId: 'sub_other',
  email: 'checkout@example.invalid',
  planId: 'basic',
  totalPaidCents: 2900,
  chargeId: 'ch_other',
};

for (const name of ['getRefundPreview', 'getRefundPreviewV2']) {
  test(name + ': verifies a one-time Pro purchase without an email or customer match', async () => {
    const { code, body } = await request(name, 'owner');
    assert.equal(code, 200);
    assert.equal(body.plan_id, 'balanced');
    assert.equal(body.charge_id, 'ch_owner');
    assert.equal(body.payment_intent_id, 'pi_owner');
    assert.equal(body.currency, 'usd');
    assert.equal(body.total_paid_cents, 4900);
    assert.equal(body.refund_cents, 4900);
  });

  test(
    name + ': recovers a paid checkout by UID when profile payment IDs are missing',
    async () => {
      const { code, body } = await request(name, 'legacy');
      assert.equal(code, 200);
      assert.equal(body.charge_id, 'ch_legacy');
      assert.equal(body.payment_intent_id, 'pi_legacy');
      assert.equal(body.refund_cents, 4900);
      assert.equal(body.currency, 'usd');
    }
  );

  test(name + ': checks a saved checkout without listing the other sessions', async (t) => {
    const list = t.mock.method(stripe.checkout.sessions, 'list');
    const { code, body } = await request(name, 'indexed');
    assert.equal(code, 200);
    assert.equal(body.charge_id, 'ch_indexed');
    assert.equal(body.refund_cents, 4900);
    assert.equal(list.mock.callCount(), 0);
  });

  for (const [uid, scenario] of [
    ['foreign', 'profile references a different owner’s intent'],
    ['wrongOwner', 'saved checkout belongs to a different account'],
    ['wrongPlan', 'saved checkout does not match the plan'],
    ['refunded', 'newest charge was refunded and an older charge is still paid'],
  ]) {
    test(name + ': no refund available when ' + scenario, async () => {
      const { code, body } = await request(name, uid);
      assert.equal(code, 200);
      assert.equal(body.verification_unavailable, true);
      assert.equal(body.refund_cents, 0);
      assert.ok(!body.charge_id);
    });
  }

  test(name + ': request IDs, plan and price cannot override the signed-in purchase', async () => {
    const { code, body } = await request(name, 'owner', 'POST', conflictingParams);
    assert.equal(code, 200);
    assert.equal(body.charge_id, 'ch_owner');
    assert.equal(body.plan_id, 'balanced');
    assert.equal(body.refund_cents, 4900);
    assert.notEqual(body.customer_id, 'cus_other');
  });

  test(name + ': a paid plan without a linked purchase stays unverified', async () => {
    const { code, body } = await request(name, 'unlinked', 'GET', conflictingParams);
    assert.equal(code, 200);
    assert.equal(body.verification_unavailable, true);
    assert.equal(body.refund_cents, 0);
    assert.ok(!body.charge_id);
  });

  test(name + ': rejects an invalid token even if a valid account ID is supplied', async () => {
    const { code } = await request(name, 'invalid', 'POST', conflictingParams);
    assert.equal(code, 401);
  });
}

test('processClientRefund rejects a different charge without submitting a refund', async () => {
  const { code, body } = await request('processClientRefund', 'legacy', 'POST', {
    expectedRefundCents: 4900,
    chargeId: 'ch_owner',
    currency: 'usd',
  });
  assert.equal(stripe.refunds.create.mock.callCount(), 0);
  assert.equal(code, 409);
  assert.equal(body.code, 'REFUND_PURCHASE_MISMATCH');
});

test('UID service events prorate a guest checkout and a changed amount blocks confirmation', async (t) => {
  t.after(() => serviceEvents.delete('prorated'));
  serviceEvents.set('prorated', ['resume_uploaded']);
  const preview = await request('getRefundPreview', 'prorated');
  assert.equal(preview.code, 200);
  assert.equal(preview.body.refund_cents, 3266); // Two of three Pro milestones remain.
  serviceEvents.set('prorated', ['resume_uploaded', 'consultation_completed']);
  const { code, body } = await request('processClientRefund', 'prorated', 'POST', {
    expectedRefundCents: preview.body.refund_cents,
    chargeId: preview.body.charge_id,
    currency: preview.body.currency,
  });
  assert.equal(stripe.refunds.create.mock.callCount(), 0);
  assert.equal(code, 409);
  assert.equal(body.code, 'REFUND_AMOUNT_CHANGED');
  assert.equal(body.currentRefundCents, 1633);
});

test('legacy lookup verifies the checkout owner even beyond the recent window', async (t) => {
  const list = t.mock.method(stripe.checkout.sessions, 'list', async ({ payment_intent }) => {
    if (!payment_intent) return { data: [], has_more: true };
    return { data: sessions.filter((s) => s.payment_intent === payment_intent), has_more: false };
  });
  const result = await request('getRefundPreview', 'owner');
  assert.equal(result.body.charge_id, 'ch_owner');
  const foreign = await request('getRefundPreview', 'foreign');
  assert.equal(foreign.body.verification_unavailable, true);
  assert.equal(list.mock.callCount(), 4);
});

test('previous refunds and original amount come from the verified charge only', async (t) => {
  t.mock.method(stripe.charges, 'retrieve', async () => ({ ...charges[0], amount_refunded: 1200 }));
  const { body } = await request('getRefundPreview', 'owner');
  assert.equal(body.original_paid_cents, 4900);
  assert.equal(body.previously_refunded_cents, 1200);
  assert.equal(body.refund_cents, 3700);
});

test('failed or disputed charge lookup cannot select a historical charge', async (t) => {
  const list = t.mock.method(stripe.charges, 'list');
  const retrieve = t.mock.method(stripe.charges, 'retrieve', async () => ({
    ...charges[0],
    disputed: true,
  }));
  assert.equal((await request('getRefundPreview', 'owner')).body.verification_unavailable, true);
  retrieve.mock.mockImplementation(async () => {
    throw new Error('test read failure');
  });
  assert.equal((await request('getRefundPreview', 'owner')).body.verification_unavailable, true);
  assert.equal(list.mock.callCount(), 0);
});

test('paid guest checkout records a server-only session link in the grant transaction', async (t) => {
  const records = new Map();
  const writes = [];
  const db = {
    collection(name) {
      return {
        doc(id) {
          const path = name + '/' + id;
          return {
            path,
            get: async () => ({ exists: records.has(path), data: () => records.get(path) }),
            set: async (value) => records.set(path, value),
          };
        },
      };
    },
    runTransaction(fn) {
      return fn({
        get: (ref) => ref.get(),
        set: (ref, data) => {
          writes.push(ref.path);
          records.set(ref.path, data);
        },
      });
    },
  };
  t.mock.method(require('firebase-admin/firestore'), 'getFirestore', () => db);
  const { processStripeEvent } = require('../lib/stripeEventProcessor');
  const event = {
    id: 'evt_legacy',
    type: 'checkout.session.completed',
    data: { object: checkout('legacy') },
  };
  const result = await processStripeEvent(event);
  assert.equal(result.action, 'checkout_fulfilled');
  assert.ok(writes.includes('users/legacy'));
  assert.ok(writes.includes('stripe_current_checkouts/legacy'));
  assert.deepEqual(records.get('stripe_current_checkouts/legacy'), { sessionId: 'cs_legacy' });
  const repeated = await processStripeEvent({ ...event, id: 'evt_redelivery' });
  assert.equal(repeated.action, 'already_fulfilled');
  assert.equal(writes.filter((path) => path === 'stripe_current_checkouts/legacy').length, 1);
});

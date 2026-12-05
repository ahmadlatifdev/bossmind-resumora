'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  APPROVED_PLANS,
  resolveApprovedPrice,
  verifyPriceMatchesApproved,
} = require('../lib/checkoutPricing');

const BASIC = APPROVED_PLANS.basic;

test('Basic resolves to the approved $29 USD price', () => {
  assert.deepEqual(resolveApprovedPrice('basic'), {
    priceId: 'price_1UijDQKDmqaZUHNoGLGPLgnn',
    currency: 'usd',
    amountCents: 2900,
  });
  assert.equal(BASIC.amountCents, 2900);
  assert.equal(BASIC.currency, 'usd');
});

test('correct $29 price passes verification', () => {
  const result = verifyPriceMatchesApproved('basic', {
    id: BASIC.priceId,
    unit_amount: 2900,
    currency: 'usd',
  });
  assert.equal(result.ok, true);
  assert.equal(result.amountCents, 2900);
});

test('inactive (archived) price fails clearly before a session', () => {
  assert.throws(
    () =>
      verifyPriceMatchesApproved('basic', {
        id: BASIC.priceId,
        unit_amount: 2900,
        currency: 'usd',
        active: false,
      }),
    (err) => err.code === 'PRICE_MISMATCH' && /inactive/.test(err.message)
  );
});

test('stale 29-cent amount fails clearly before a session', () => {
  assert.throws(
    () =>
      verifyPriceMatchesApproved('basic', {
        id: BASIC.priceId,
        unit_amount: 29,
        currency: 'usd',
      }),
    (err) =>
      err.code === 'PRICE_MISMATCH' &&
      err.actualCents === 29 &&
      err.expectedCents === 2900 &&
      err.expectedPriceId === BASIC.priceId
  );
});

test('stale $19 (1900-cent) amount fails clearly before a session', () => {
  assert.throws(
    () =>
      verifyPriceMatchesApproved('basic', {
        id: BASIC.priceId,
        unit_amount: 1900,
        currency: 'usd',
      }),
    (err) =>
      err.code === 'PRICE_MISMATCH' &&
      err.actualCents === 1900 &&
      err.expectedCents === 2900
  );
});

test('stale currency fails clearly before a session', () => {
  assert.throws(
    () =>
      verifyPriceMatchesApproved('basic', {
        id: BASIC.priceId,
        unit_amount: 2900,
        currency: 'eur',
      }),
    (err) => err.code === 'PRICE_MISMATCH' && err.actualCurrency === 'eur'
  );
});

test('stale price id (even with matching amount) fails clearly', () => {
  assert.throws(
    () =>
      verifyPriceMatchesApproved('basic', {
        id: 'price_stale_wrong_id',
        unit_amount: 2900,
        currency: 'usd',
      }),
    (err) => err.code === 'PRICE_MISMATCH' && err.actualPriceId === 'price_stale_wrong_id'
  );
});

test('client-supplied price id and amount are ignored (compatibility only)', () => {
  const resolved = resolveApprovedPrice('basic', {
    clientPriceId: 'price_attacker_supplied',
    clientExpectedCents: 99999,
  });
  assert.equal(resolved.priceId, BASIC.priceId);
  assert.equal(resolved.amountCents, 2900);
  assert.notEqual(resolved.priceId, 'price_attacker_supplied');
});

test('missing/unknown plan record fails clearly', () => {
  assert.throws(() => resolveApprovedPrice('nonexistent_plan'), (err) => err.code === 'INVALID_PLAN');
});

test('Enterprise (advanced) stays closed as Coming Soon', () => {
  assert.throws(
    () => resolveApprovedPrice('advanced'),
    (err) => err.code === 'PLAN_CLOSED' && /coming soon/i.test(err.message)
  );
});

test('Basic, Balanced, Professional are open for sale', () => {
  for (const planId of ['basic', 'balanced', 'professional']) {
    const r = resolveApprovedPrice(planId);
    assert.ok(r.priceId.startsWith('price_'), planId);
    assert.equal(r.amountCents, { basic: 2900, balanced: 4900, professional: 7900 }[planId]);
  }
});

test('full checkout-resolution flow: approved config wins over client and stale inputs', () => {
  // Mirror the handler: resolve approved, then verify a (mocked) retrieved price.
  const planId = 'basic';
  const body = { planId, priceId: 'price_stale_0_29', expectedCents: 29 };
  const approved = resolveApprovedPrice(planId, {
    clientPriceId: body.priceId,
    clientExpectedCents: body.expectedCents,
  });
  assert.equal(approved.priceId, BASIC.priceId); // server authoritative, client ignored

  // Mock stripe.prices.retrieve returning the CORRECT $29 price.
  const correctPrice = { id: BASIC.priceId, unit_amount: 2900, currency: 'usd', type: 'one_time' };
  assert.equal(verifyPriceMatchesApproved(planId, correctPrice).ok, true);

  // Mock a STALE $0.29 price — the flow must reject it before creating a session.
  const stalePrice = { id: 'price_stale_0_29', unit_amount: 29, currency: 'usd', type: 'one_time' };
  assert.throws(() => verifyPriceMatchesApproved(planId, stalePrice), (err) => err.code === 'PRICE_MISMATCH');
});

test('all four approved plans are amount-matched to their UI labels', () => {
  const expected = { basic: 2900, balanced: 4900, professional: 7900, advanced: 11000 };
  for (const [planId, cents] of Object.entries(expected)) {
    assert.equal(APPROVED_PLANS[planId].amountCents, cents, planId);
    assert.equal(APPROVED_PLANS[planId].currency, 'usd', planId);
    assert.match(APPROVED_PLANS[planId].priceId, /^price_/, planId);
  }
});

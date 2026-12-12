// Legacy price_29 / price_49 entitlement resolution + Pro-then-Basic precedence.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

const requireFns = createRequire('D:/BossMind/bossmind-resumora/functions/package.json');

// 1. resolveTotalMilestones (pure) — serviceDelivery.js
const { resolveTotalMilestones, PLAN_MILESTONES } = requireFns('./lib/serviceDelivery.js');

test('resolveTotalMilestones: canonical plan ids', () => {
  assert.equal(resolveTotalMilestones('basic'), 2);
  assert.equal(resolveTotalMilestones('balanced'), 3);
  assert.equal(resolveTotalMilestones('professional'), 5);
});

test('resolveTotalMilestones: legacy price_29 -> falls to Basic (2), not Pro', () => {
  assert.equal(PLAN_MILESTONES['price_29'], undefined, 'price_29 is NOT a known plan key');
  assert.equal(resolveTotalMilestones('price_29'), 2); // Basic, expected (price_29 == Basic)
});

test('resolveTotalMilestones: legacy price_49 -> falls to Basic (2), LOSES Pro (3)', () => {
  assert.equal(PLAN_MILESTONES['price_49'], undefined, 'price_49 is NOT a known plan key');
  assert.equal(resolveTotalMilestones('price_49'), 2); // should be 3 (Pro) — BUG
});

// 2. Entitlement resolver logic (mirrors functions/index.js, no normalization)
const TIER_MAX_DOWNLOADS = { basic: 3, balanced: 5, professional: 9999, advanced: 5 };
function getMaxDownloads(planId) {
  return TIER_MAX_DOWNLOADS[planId] !== undefined ? TIER_MAX_DOWNLOADS[planId] : 5;
}
function hasLuxuryPdfAccess(planId) {
  return planId === 'balanced' || planId === 'professional' || planId === 'advanced';
}

test('download limit: legacy price_29 -> default 5 (not Basic 3)', () => {
  assert.equal(getMaxDownloads('price_29'), 5);
  assert.equal(getMaxDownloads('basic'), 3);
});

test('luxury PDF: legacy price_49 -> FALSE (loses Pro entitlement)', () => {
  assert.equal(hasLuxuryPdfAccess('price_49'), false); // should be TRUE for Pro — BUG
  assert.equal(hasLuxuryPdfAccess('balanced'), true);
});

// 3. Pro-then-Basic purchase precedence (webhook overwrite, no downgrade guard)
const firestorePath = requireFns.resolve('firebase-admin/firestore');
const store = {};
function ref(name, id) {
  return {
    _c: name, _id: id,
    async set(data) { store[name] = store[name] || {}; store[name][id] = { ...(store[name][id] || {}), ...data }; },
    async get() { const e = store[name] && store[name][id] !== undefined; return { exists: e, id, data: () => (e ? store[name][id] : undefined) }; },
  };
}
const fakeDb = {
  collection(n) { return { doc(id) { return ref(n, id); }, where() { return { limit() { return { async get() { return { empty: true, docs: [] }; } }; } }; } }; },
  async runTransaction(fn) { const tx = { async get(r) { return r.get(); }, async set(r, d) { return r.set(d); } }; return fn(tx); },
};
requireFns.cache[firestorePath] = {
  id: firestorePath, filename: firestorePath, loaded: true,
  exports: { getFirestore: () => fakeDb, FieldValue: { serverTimestamp: () => 'SERVER_TIMESTAMP' }, Timestamp: { now: () => new Date() } },
};
const { processStripeEvent } = requireFns('./lib/stripeEventProcessor.js');

const UID = 'uid_sequence';
function sess(id, planId) {
  return { id, mode: 'payment', payment_status: 'paid', client_reference_id: UID, metadata: { planId }, customer: 'cus_seq' };
}

test('Pro purchase then Basic purchase -> final planId is the Basic plan (overwrite)', async () => {
  // Pro ($49) purchase first
  const pro = await processStripeEvent({ id: 'evt_pro', type: 'checkout.session.completed', data: { object: sess('cs_pro', 'balanced') } }, null);
  assert.equal(pro.action, 'checkout_fulfilled');
  assert.equal(store.users[UID].planId, 'balanced');

  // Basic ($29) purchase later — overwrites planId with no downgrade guard
  const basic = await processStripeEvent({ id: 'evt_basic', type: 'checkout.session.completed', data: { object: sess('cs_basic', 'basic') } }, null);
  assert.equal(basic.action, 'checkout_fulfilled');
  assert.equal(store.users[UID].planId, 'basic', 'later Basic purchase overwrote Pro — customer drops to Basic');
});

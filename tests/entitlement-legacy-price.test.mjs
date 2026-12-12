// Legacy price_29 / price_49 entitlement normalization (fixed) + Pro-then-Basic precedence (open).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

const requireFns = createRequire('D:/BossMind/bossmind-resumora/functions/package.json');

// canonicalizePlanId + resolveTotalMilestones (fixed paths)
const { canonicalizePlanId } = requireFns('./lib/checkoutPricing.js');
const { resolveTotalMilestones, PLAN_MILESTONES } = requireFns('./lib/serviceDelivery.js');

test('canonicalizePlanId: legacy price_29 -> basic, price_49 -> balanced', () => {
  assert.equal(canonicalizePlanId('price_29'), 'basic');
  assert.equal(canonicalizePlanId('price_49'), 'balanced');
  assert.equal(canonicalizePlanId('price_79'), 'professional');
  assert.equal(canonicalizePlanId('price_110'), 'advanced');
});

test('canonicalizePlanId: canonical names pass through unchanged (idempotent)', () => {
  assert.equal(canonicalizePlanId('basic'), 'basic');
  assert.equal(canonicalizePlanId('balanced'), 'balanced');
  assert.equal(canonicalizePlanId('PROFESSIONAL'), 'professional');
  assert.equal(canonicalizePlanId(''), '');
});

test('resolveTotalMilestones: legacy price_49 now resolves to Pro (3), not Basic (2)', () => {
  assert.equal(PLAN_MILESTONES['price_49'], undefined, 'price_49 is still not a raw key');
  assert.equal(resolveTotalMilestones('price_49'), 3); // fixed via canonicalizePlanId
  assert.equal(resolveTotalMilestones('price_29'), 2); // Basic
});

// Resolver logic (mirrors functions/index.js, now with canonicalizePlanId)
const TIER_MAX_DOWNLOADS = { basic: 3, balanced: 5, professional: 9999, advanced: 5 };
function getMaxDownloads(planId) {
  const key = canonicalizePlanId(planId);
  return TIER_MAX_DOWNLOADS[key] !== undefined ? TIER_MAX_DOWNLOADS[key] : 5;
}
function hasLuxuryPdfAccess(planId) {
  const key = canonicalizePlanId(planId);
  return key === 'balanced' || key === 'professional' || key === 'advanced';
}

test('download limit: legacy price_29 -> Basic 3 (fixed)', () => {
  assert.equal(getMaxDownloads('price_29'), 3);
  assert.equal(getMaxDownloads('basic'), 3);
});

test('luxury PDF: legacy price_49 -> TRUE (Pro access restored)', () => {
  assert.equal(hasLuxuryPdfAccess('price_49'), true);
  assert.equal(hasLuxuryPdfAccess('balanced'), true);
});

// --- Pro-then-Basic precedence (STILL OPEN: no downgrade guard) ---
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

test('Pro then Basic -> final planId is Basic (overwrite; downgrade guard STILL TODO)', async () => {
  await processStripeEvent({ id: 'evt_pro', type: 'checkout.session.completed', data: { object: sess('cs_pro', 'balanced') } }, null);
  assert.equal(store.users[UID].planId, 'balanced');
  await processStripeEvent({ id: 'evt_basic', type: 'checkout.session.completed', data: { object: sess('cs_basic', 'basic') } }, null);
  assert.equal(store.users[UID].planId, 'basic', 'later Basic overwrote Pro (downgrade guard not yet implemented)');
});

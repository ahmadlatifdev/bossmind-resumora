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

// Resolver logic (mirrors functions/index.js — videos paused for public plans)
const TIER_MAX_DOWNLOADS = { basic: 0, balanced: 0, professional: 0, advanced: 5 };
function getMaxDownloads(planId) {
  const key = canonicalizePlanId(planId);
  return TIER_MAX_DOWNLOADS[key] !== undefined ? TIER_MAX_DOWNLOADS[key] : 0;
}
function hasLuxuryPdfAccess(planId) {
  const key = canonicalizePlanId(planId);
  return key === 'balanced' || key === 'professional' || key === 'advanced';
}

test('video downloads paused: public plans -> 0 (Enterprise keeps 5 internally)', () => {
  assert.equal(getMaxDownloads('price_29'), 0);
  assert.equal(getMaxDownloads('basic'), 0);
  assert.equal(getMaxDownloads('balanced'), 0);
  assert.equal(getMaxDownloads('professional'), 0);
  assert.equal(getMaxDownloads('advanced'), 5);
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
  exports: {
    getFirestore: () => fakeDb,
    FieldValue: {
      serverTimestamp: () => 'SERVER_TIMESTAMP',
      delete: () => ({ _methodName: 'FieldValue.delete' }),
    },
    Timestamp: { now: () => new Date() },
  },
};
const { processStripeEvent } = requireFns('./lib/stripeEventProcessor.js');

const UID = 'uid_sequence';
function sess(id, planId) {
  return { id, mode: 'payment', payment_status: 'paid', client_reference_id: UID, metadata: { planId }, customer: 'cus_seq' };
}

test('Pro then Basic -> downgrade guarded (keeps Pro)', async () => {
  await processStripeEvent({ id: 'evt_pro', type: 'checkout.session.completed', data: { object: sess('cs_pro', 'balanced') } }, null);
  assert.equal(store.users[UID].planId, 'balanced');
  const basic = await processStripeEvent({ id: 'evt_basic', type: 'checkout.session.completed', data: { object: sess('cs_basic', 'basic') } }, null);
  assert.equal(basic.action, 'checkout_fulfilled_downgrade_guarded');
  assert.equal(store.users[UID].planId, 'balanced', 'later Basic must NOT overwrite Pro');
});

test('Basic then Pro -> upgrade allowed (planId becomes balanced)', async () => {
  const uid2 = 'uid_upgrade';
  const sess2 = (id, planId) => ({ id, mode: 'payment', payment_status: 'paid', client_reference_id: uid2, metadata: { planId }, customer: 'cus_up' });
  await processStripeEvent({ id: 'evt_b2', type: 'checkout.session.completed', data: { object: sess2('cs_b2', 'basic') } }, null);
  assert.equal(store.users[uid2].planId, 'basic');
  const pro = await processStripeEvent({ id: 'evt_p2', type: 'checkout.session.completed', data: { object: sess2('cs_p2', 'balanced') } }, null);
  assert.equal(pro.action, 'checkout_fulfilled');
  assert.equal(store.users[uid2].planId, 'balanced');
});

test('legacy price_49 then legacy price_29 -> downgrade guarded (stays balanced)', async () => {
  const uid3 = 'uid_legacy';
  const sess3 = (id, planId) => ({ id, mode: 'payment', payment_status: 'paid', client_reference_id: uid3, metadata: { planId }, customer: 'cus_leg' });
  await processStripeEvent({ id: 'evt_lp', type: 'checkout.session.completed', data: { object: sess3('cs_lp', 'price_49') } }, null);
  assert.equal(store.users[uid3].planId, 'balanced', 'price_49 normalized to balanced on write');
  const b = await processStripeEvent({ id: 'evt_lb', type: 'checkout.session.completed', data: { object: sess3('cs_lb', 'price_29') } }, null);
  assert.equal(b.action, 'checkout_fulfilled_downgrade_guarded');
  assert.equal(store.users[uid3].planId, 'balanced', 'legacy Basic (price_29) must NOT downgrade legacy Pro (price_49)');
});

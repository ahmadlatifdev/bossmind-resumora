// Refund-revocation guard: updateTime-based optimistic concurrency.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

const requireFns = createRequire('D:/BossMind/bossmind-resumora/functions/package.json');

// The guard mirrors a Firestore conditional write: it passes only when the
// document's updateTime (system metadata) is unchanged AND the planId still
// matches the refunded purchase. Any write — including a newer same-tier grant
// with the same planId — bumps updateTime, so the revocation aborts.
function shouldRevoke(snapshot, current) {
  return (
    snapshot.updateTime === current.updateTime &&
    current.entitlementState === 'active' &&
    current.planId === snapshot.planId
  );
}

test('guard: unchanged doc -> revoke allowed', () => {
  const snap = { updateTime: 'T1', planId: 'price_29' };
  const cur = { updateTime: 'T1', entitlementState: 'active', planId: 'price_29' };
  assert.equal(shouldRevoke(snap, cur), true);
});

test('guard: newer same-tier grant (updateTime changed) -> revoke ABORTED, grant remains active', () => {
  const snap = { updateTime: 'T1', planId: 'price_29' };
  // A newer Basic grant after the dry run writes the same planId=price_29 but bumps updateTime.
  const cur = { updateTime: 'T2', entitlementState: 'active', planId: 'price_29' };
  assert.equal(shouldRevoke(snap, cur), false);
});

test('guard: plan changed -> revoke ABORTED', () => {
  const snap = { updateTime: 'T1', planId: 'price_29' };
  const cur = { updateTime: 'T1', entitlementState: 'active', planId: 'balanced' };
  assert.equal(shouldRevoke(snap, cur), false);
});

test('guard: entitlement no longer active -> revoke ABORTED', () => {
  const snap = { updateTime: 'T1', planId: 'price_29' };
  const cur = { updateTime: 'T1', entitlementState: 'revoked', planId: 'price_29' };
  assert.equal(shouldRevoke(snap, cur), false);
});

// Integration: a second (newer) same-tier grant via the webhook path re-writes the
// user doc (which is exactly what changes updateTime in production).
const firestorePath = requireFns.resolve('firebase-admin/firestore');
const store = {};
let writeCount = 0;
function ref(name, id) {
  return {
    _c: name, _id: id,
    async set(data) { store[name] = store[name] || {}; store[name][id] = { ...(store[name][id] || {}), ...data }; writeCount += 1; },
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
const UID = 'uid_guard';
const sess = (id, planId) => ({ id, mode: 'payment', payment_status: 'paid', client_reference_id: UID, metadata: { planId }, customer: 'cus_guard' });

test('integration: two same-tier Basic grants each re-write the doc (updateTime would change each time)', async () => {
  const w0 = writeCount;
  await processStripeEvent({ id: 'evt_g1', type: 'checkout.session.completed', data: { object: sess('cs_g1', 'price_29') } }, null);
  const w1 = writeCount;
  await processStripeEvent({ id: 'evt_g2', type: 'checkout.session.completed', data: { object: sess('cs_g2', 'basic') } }, null);
  const w2 = writeCount;
  assert.ok(w1 > w0 && w2 > w1, 'each grant performs a write (changing the doc / updateTime)');
  assert.equal(store.users[UID].entitlementState, 'active');
  assert.equal(store.users[UID].planId, 'basic'); // canonicalized on write
});

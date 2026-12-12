// Level 2 (Owner) / Level 3 (Hard Lock) credential independence.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

const requireFns = createRequire('D:/BossMind/bossmind-resumora/functions/package.json');
const { assertOwnerAccess, assertAdminAccess, assertHardLockAccess } = requireFns('./lib/adminGateAuth.js');

const req = (pw) => ({ get: (h) => (String(h).toLowerCase() === 'x-admin-password' ? pw : undefined), body: {} });

test('Level 2: correct OWNER_PASSWORD authorizes owner access', async () => {
  const res = await assertOwnerAccess(req('owner-secret'), 'owner-secret');
  assert.equal(res.via, 'owner_secret');
});

test('Level 2: ADMIN_REFUND_PASSWORD (Level 1 credential) CANNOT authorize owner', async () => {
  // owner password is a DIFFERENT secret; the admin credential must be rejected.
  assert.throws(
    () => assertOwnerAccess(req('admin-refund-password'), 'owner-secret'),
    (err) => err.statusCode === 403
  );
});

test('Level 2: missing OWNER_PASSWORD config -> 503 (fail closed)', async () => {
  assert.throws(
    () => assertOwnerAccess(req('anything'), ''),
    (err) => err.statusCode === 503
  );
});

test('Level 1: admin still works via ADMIN_REFUND_PASSWORD (preserved)', async () => {
  // assertAdminAccess needs a Firestore db + gate doc; simulate empty gate (no override)
  const db = { doc: () => ({ get: async () => ({ exists: false, data: () => ({}) }) }) };
  const res = await assertAdminAccess(req('admin-refund-password'), db, 'admin-refund-password');
  assert.equal(res.via, 'secret');
});

test('Level 1: admin accepts Firestore override hash only for Level 1 (not owner)', async () => {
  // A Firestore passwordHash authenticates Level 1 admin; it must NOT satisfy Level 2 owner.
  const crypto = requireFns('crypto');
  const hash = (pw) => {
    const salt = crypto.randomBytes(16);
    return `${salt.toString('hex')}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
  };
  const stored = hash('firestore-override-pw');
  const db = { doc: () => ({ get: async () => ({ exists: true, data: () => ({ passwordHash: stored }) }) }) };
  const admin = await assertAdminAccess(req('firestore-override-pw'), db, 'admin-refund-password');
  assert.equal(admin.via, 'firestore_override');
  // Same credential must NOT authorize owner (Level 2 uses a separate secret).
  assert.throws(() => assertOwnerAccess(req('firestore-override-pw'), 'owner-secret'), (e) => e.statusCode === 403);
});

// --- Level 3 · Hard Lock ---
test('Level 3: correct HARD_LOCK_PASSWORD authorizes', async () => {
  const res = await assertHardLockAccess('hard-lock-secret', 'hard-lock-secret');
  assert.equal(res.via, 'hard_lock_secret');
});

test('Level 3: ADMIN_REFUND_PASSWORD (Level 1) cannot authorize hard lock', async () => {
  assert.throws(() => assertHardLockAccess('admin-refund-password', 'hard-lock-secret'), (e) => e.statusCode === 403);
});

test('Level 3: OWNER_PASSWORD (Level 2) cannot authorize hard lock', async () => {
  assert.throws(() => assertHardLockAccess('owner-secret', 'hard-lock-secret'), (e) => e.statusCode === 403);
});

test('Level 3: missing HARD_LOCK_PASSWORD config -> 503 (fail closed)', async () => {
  assert.throws(() => assertHardLockAccess('anything', ''), (e) => e.statusCode === 503);
});

test('Level 3: empty confirm -> 403 (no authorization)', async () => {
  assert.throws(() => assertHardLockAccess('', 'hard-lock-secret'), (e) => e.statusCode === 403);
});

test('denied hard lock makes no state change (assert before action)', async () => {
  // Simulate the BRoC quarantine state: a denied hard lock must leave it unchanged.
  let quarantineEntered = false;
  try {
    assertHardLockAccess('admin-refund-password', 'hard-lock-secret'); // wrong credential
    quarantineEntered = true; // would only run if authorization wrongly passed
  } catch (e) {
    assert.equal(e.statusCode, 403);
  }
  assert.equal(quarantineEntered, false, 'denied request must not reach the state-mutating action');
});

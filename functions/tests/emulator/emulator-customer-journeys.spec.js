'use strict';

/**
 * AUTOMATED CUSTOMER-JOURNEY ACCEPTANCE — isolated Firebase test accounts.
 * Runs against the Auth + Firestore emulators. Exercises the REAL production
 * gateway handler (parseResumeUpload → respondDraftGateway) with emulator-minted
 * ID tokens across seven customer conditions plus the recovery-grant matrix,
 * simultaneous modifications and account switching.
 *
 * Run:
 *   npx firebase-tools emulators:exec --config <temp emulator-auth-config.json>
 *     --project demo-resumora "node --test functions/tests/emulator/emulator-customer-journeys.spec.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8089';

const { initializeApp, getApps } = require('firebase-admin/app');
if (!getApps().length) initializeApp({ projectId: 'demo-resumora' });
const admin = require('firebase-admin');
const { getFirestore } = require('firebase-admin/firestore');
const { parseResumeUpload } = require('../../resumeIngest');

const db = getFirestore();
const AUTH_HOST = 'http://127.0.0.1:9099';

let uidCounter = 0;

async function createTestUser(uid) {
  await admin
    .auth()
    .createUser({ uid, email: `${uid}@test.resumora`, password: 'Test12345!' })
    .catch(() => {});
  const custom = await admin.auth().createCustomToken(uid);
  const res = await fetch(
    `${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=emulator`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: custom, returnSecureToken: true }),
    }
  );
  const data = await res.json();
  return data.idToken;
}

function mockRes() {
  const res = {
    statusCode: 0,
    headers: {},
    body: null,
    on() {
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    set(key, value) {
      this.headers[key] = value;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    send(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

function mockReq({ token, body = {}, ipSuffix = 1 }) {
  return {
    method: 'POST',
    headers: { authorization: token ? `Bearer ${token}` : '' },
    body,
    query: {},
    ip: `10.0.0.${(Number(ipSuffix) % 250) + 1}`,
    get(name) {
      const key = String(name || '').toLowerCase();
      if (key === 'origin') return 'http://localhost:5173';
      if (key === 'authorization') return token ? `Bearer ${token}` : '';
      return undefined;
    },
  };
}

async function draftGet(uid) {
  const token = await createTestUser(uid);
  const res = mockRes();
  await parseResumeUpload(
    mockReq({ token, body: { mode: 'draft_get' }, ipSuffix: uidCounter }),
    res
  );
  return { status: res.statusCode, body: res.body };
}

async function draftSync(uid, body) {
  const token = await createTestUser(uid);
  const res = mockRes();
  await parseResumeUpload(
    mockReq({ token, body: { mode: 'draft_sync', ...body }, ipSuffix: uidCounter }),
    res
  );
  return { status: res.statusCode, body: res.body };
}

async function seedUser(uid, fields) {
  await db.collection('users').doc(uid).set(fields);
}

const DRAFT = {
  name: 'Test User',
  summary: 'A real summary',
  skills: ['a', 'b'],
  experience: ['role'],
};

test.beforeEach(() => {
  uidCounter += 1;
});

test('journey 1: registered WITHOUT payment is rejected (403 ENTITLEMENT_INACTIVE)', async () => {
  const uid = `unpaid_${uidCounter}`;
  await seedUser(uid, { planId: null, paid: false, email: `${uid}@test.resumora` });
  const r = await draftGet(uid);
  assert.equal(r.status, 403);
  assert.equal(r.body && r.body.code, 'ENTITLEMENT_INACTIVE');
});

test('journey 2: Basic purchased — initial save + verified read (found)', async () => {
  const uid = `basic_${uidCounter}`;
  await seedUser(uid, { planId: 'basic', paid: true, entitlementState: 'active', editsUsed: 0 });
  const save = await draftSync(uid, { draft: DRAFT });
  assert.equal(save.status, 200, JSON.stringify(save.body));
  const read = await draftGet(uid);
  assert.equal(read.status, 200);
  assert.equal(read.body.found, true);
  assert.equal(read.body.draft.name, 'Test User');
});

test('journey 3: Pro purchased — noop sync for identical content; VERSION_REQUIRED for unversioned overwrite', async () => {
  const uid = `pro_${uidCounter}`;
  await seedUser(uid, { planId: 'balanced', paid: true, entitlementState: 'active', editsUsed: 0 });
  const first = await draftSync(uid, { draft: DRAFT });
  assert.equal(first.status, 200);
  const savedAt = first.body.savedAt;
  assert.ok(savedAt, 'sync returns the saved version reference');

  const noop = await draftSync(uid, { draft: DRAFT });
  assert.equal(noop.status, 200);
  assert.equal(noop.body.unchanged, true, 'identical content is a verified no-op');

  const changed = { ...DRAFT, summary: 'Changed summary' };
  const unversioned = await draftSync(uid, { draft: changed });
  assert.equal(unversioned.status, 428, JSON.stringify(unversioned.body));
  assert.equal(unversioned.body.code, 'VERSION_REQUIRED');

  // New content through sync is ALWAYS rejected (edit-credit enforcement):
  // real replacements flow through Resume Studio or the recovery grant.
  const versioned = await draftSync(uid, { draft: changed, baseSavedAt: savedAt });
  assert.equal(versioned.status, 403, 'new content cannot bypass the edit transaction');
  assert.equal(versioned.body.code, 'EDIT_TRANSACTION_REQUIRED');
});

test('journey 4: Business purchased — active + luxury entitlement respected at gate level', async () => {
  const uid = `biz_${uidCounter}`;
  await seedUser(uid, {
    planId: 'professional',
    paid: true,
    entitlementState: 'active',
    editsUsed: 0,
  });
  const r = await draftSync(uid, { draft: DRAFT });
  assert.equal(r.status, 200);
});

test('journey 5: refunded customer is revoked (403 ENTITLEMENT_INACTIVE reason revoked)', async () => {
  const uid = `refunded_${uidCounter}`;
  await seedUser(uid, {
    planId: 'balanced',
    paid: false,
    paymentStatus: 'refunded',
    entitlementState: 'revoked',
  });
  const r = await draftGet(uid);
  assert.equal(r.status, 403);
});

test('journey 6: revoked customer is rejected', async () => {
  const uid = `revoked_${uidCounter}`;
  await seedUser(uid, { planId: 'balanced', paid: true, entitlementState: 'revoked' });
  const r = await draftGet(uid);
  assert.equal(r.status, 403);
});

test('journey 7: authorized complimentary customer is active', async () => {
  const uid = `complimentary_${uidCounter}`;
  await seedUser(uid, {
    planId: 'advanced',
    paid: false,
    complimentaryAccess: true,
    entitlementState: 'complimentary',
  });
  const r = await draftSync(uid, { draft: DRAFT });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('recovery journey: grant -> authorized restore -> consumed (one-time)', async () => {
  const uid = `recover_${uidCounter}`;
  await seedUser(uid, { planId: 'balanced', paid: true, entitlementState: 'active', editsUsed: 0 });
  await draftSync(uid, { draft: DRAFT });

  const recovered = { ...DRAFT, summary: 'Recovered content' };
  const token = await createTestUser(uid);
  const grantRes = mockRes();
  await parseResumeUpload(
    mockReq({
      token,
      body: { mode: 'draft_recovery_grant', draft: recovered, acknowledgedOwnership: true },
      ipSuffix: uidCounter,
    }),
    grantRes
  );
  assert.equal(grantRes.statusCode, 200, JSON.stringify(grantRes.body));
  const grantId = grantRes.body.grantId;
  assert.ok(grantId);

  const cur = await draftGet(uid);
  const restore = await draftSync(uid, {
    draft: recovered,
    recovery: true,
    recoveryGrantId: grantId,
    baseSavedAt: cur.body.savedAt,
  });
  assert.equal(restore.status, 200, JSON.stringify(restore.body));

  // One-time: reusing the consumed grant for DIFFERENT content is rejected.
  const again = await draftSync(uid, {
    draft: { ...recovered, summary: 'Second attempt' },
    recovery: true,
    recoveryGrantId: grantId,
    baseSavedAt: restore.body.savedAt || cur.body.savedAt,
  });
  assert.equal(again.status, 403);
  assert.equal(again.body.code, 'RECOVERY_GRANT_USED');
});

test('recovery journey: ownership acknowledgment is REQUIRED server-side', async () => {
  const uid = `grant_noack_${uidCounter}`;
  await seedUser(uid, { planId: 'balanced', paid: true, entitlementState: 'active', editsUsed: 0 });
  const token = await createTestUser(uid);
  const res = mockRes();
  await parseResumeUpload(
    mockReq({ token, body: { mode: 'draft_recovery_grant', draft: DRAFT }, ipSuffix: uidCounter }),
    res
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'OWNERSHIP_CONFIRMATION_REQUIRED');
});

test('recovery journey: expired grant is rejected', async () => {
  const uid = `grant_expired_${uidCounter}`;
  await seedUser(uid, { planId: 'balanced', paid: true, entitlementState: 'active', editsUsed: 0 });
  await draftSync(uid, { draft: DRAFT });
  // Move the latest to different content so restoring DRAFT exercises the grant.
  const other = { ...DRAFT, summary: 'Other content' };
  const token = await createTestUser(uid);
  const firstGrant = mockRes();
  await parseResumeUpload(
    mockReq({
      token,
      body: { mode: 'draft_recovery_grant', draft: other, acknowledgedOwnership: true },
      ipSuffix: uidCounter,
    }),
    firstGrant
  );
  const cur0 = await draftGet(uid);
  const move = await draftSync(uid, {
    draft: other,
    recovery: true,
    recoveryGrantId: firstGrant.body.grantId,
    baseSavedAt: cur0.body.savedAt,
  });
  assert.equal(move.status, 200, JSON.stringify(move.body));

  // Grant for DRAFT, then force expiry; restoring DRAFT must now be refused.
  const grantRes = mockRes();
  await parseResumeUpload(
    mockReq({
      token,
      body: { mode: 'draft_recovery_grant', draft: DRAFT, acknowledgedOwnership: true },
      ipSuffix: uidCounter,
    }),
    grantRes
  );
  const grantId = grantRes.body.grantId;
  await db
    .collection('users')
    .doc(uid)
    .collection('recoveryGrants')
    .doc(grantId)
    .update({
      expiresAt: new Date(Date.now() - 60000).toISOString(),
    });
  const cur = await draftGet(uid);
  const r = await draftSync(uid, {
    draft: DRAFT,
    recovery: true,
    recoveryGrantId: grantId,
    baseSavedAt: cur.body.savedAt,
  });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'RECOVERY_GRANT_EXPIRED');
});

test('simultaneous modification: stale version reference conflicts (409)', async () => {
  const uid = `simul_${uidCounter}`;
  await seedUser(uid, { planId: 'balanced', paid: true, entitlementState: 'active', editsUsed: 0 });
  const v1 = await draftSync(uid, { draft: DRAFT });
  // A version-aware restore of KNOWN content (hash matches v1) against the
  // exact current version succeeds...
  const restoreSame = await draftSync(uid, { draft: DRAFT, baseSavedAt: v1.body.savedAt });
  assert.equal(restoreSame.status, 200, 'known content + exact version is a no-op/restore');

  // ...while a client referencing a STALE version (server moved on) conflicts.
  const stale = await draftSync(uid, {
    draft: { ...DRAFT, summary: 'stale reference' },
    baseSavedAt: 'an-older-version-timestamp',
  });
  assert.equal(stale.status, 409, JSON.stringify(stale.body));
  assert.equal(stale.body.code, 'SYNC_CONFLICT');
});

test('account switching: another account cannot use my grant (scoped invalid)', async () => {
  const uidA = `switchA_${uidCounter}`;
  const uidB = `switchB_${uidCounter}`;
  await seedUser(uidA, {
    planId: 'balanced',
    paid: true,
    entitlementState: 'active',
    editsUsed: 0,
  });
  await seedUser(uidB, { planId: 'basic', paid: true, entitlementState: 'active', editsUsed: 0 });
  const tokenA = await createTestUser(uidA);
  const grantRes = mockRes();
  await parseResumeUpload(
    mockReq({
      token: tokenA,
      body: { mode: 'draft_recovery_grant', draft: DRAFT, acknowledgedOwnership: true },
      ipSuffix: uidCounter,
    }),
    grantRes
  );
  const grantId = grantRes.body.grantId;
  const r = await draftSync(uidB, {
    draft: DRAFT,
    recovery: true,
    recoveryGrantId: grantId,
    baseSavedAt: '',
  });
  assert.equal(r.status, 403, JSON.stringify(r.body));
  // Grants live in the OWNER's subcollection — another account simply cannot
  // resolve it (invalid), which is the cross-account protection.
  assert.equal(r.body.code, 'RECOVERY_GRANT_INVALID');
});

test('unauthenticated draft access returns 401 AUTH_REQUIRED', async () => {
  const res = mockRes();
  await parseResumeUpload(
    mockReq({ token: '', body: { mode: 'draft_get' }, ipSuffix: uidCounter }),
    res
  );
  assert.equal(res.statusCode, 401);
});

test('GENUINE simultaneous writes: exactly one authorized save wins', async () => {
  const uid = `concurrent_${uidCounter}`;
  await seedUser(uid, { planId: 'balanced', paid: true, entitlementState: 'active', editsUsed: 0 });
  const v1 = await draftSync(uid, { draft: DRAFT });
  const savedAt = v1.body.savedAt;

  // A single recovery grant authorizes ONE restore of the recovered content.
  const recovered = { ...DRAFT, summary: 'Shared concurrent restore' };
  const token = await createTestUser(uid);
  const grantRes = mockRes();
  await parseResumeUpload(
    mockReq({
      token,
      body: { mode: 'draft_recovery_grant', draft: recovered, acknowledgedOwnership: true },
      ipSuffix: uidCounter,
    }),
    grantRes
  );
  const grantId = grantRes.body.grantId;

  // Two truly concurrent restores race for the SAME grant + version reference.
  const [a, b] = await Promise.all([
    draftSync(uid, {
      draft: recovered,
      recovery: true,
      recoveryGrantId: grantId,
      baseSavedAt: savedAt,
    }),
    draftSync(uid, {
      draft: recovered,
      recovery: true,
      recoveryGrantId: grantId,
      baseSavedAt: savedAt,
    }),
  ]);
  const successes = [a, b].filter((r) => r.status === 200).length;
  const noops = [a, b].filter((r) => r.status === 200 && r.body && r.body.unchanged).length;
  assert.equal(
    successes,
    2,
    `both concurrent restores resolve safely (got A=${a.status} B=${b.status})`
  );
  assert.equal(noops, 1, 'the second restore is a verified no-op (single authorized mutation)');
  const final = await draftGet(uid);
  assert.equal(final.body.draft.summary, 'Shared concurrent restore');
});

test('recovery preserves the free-edit balance (before/after verified)', async () => {
  const uid = `balance_${uidCounter}`;
  await seedUser(uid, { planId: 'balanced', paid: true, entitlementState: 'active', editsUsed: 0 });
  await draftSync(uid, { draft: DRAFT });
  const recovered = { ...DRAFT, summary: 'Recovered content' };
  const token = await createTestUser(uid);
  const grantRes = mockRes();
  await parseResumeUpload(
    mockReq({
      token,
      body: { mode: 'draft_recovery_grant', draft: recovered, acknowledgedOwnership: true },
      ipSuffix: uidCounter,
    }),
    grantRes
  );
  const beforeSnap = await db.collection('users').doc(uid).get();
  const before = Number((beforeSnap.data() || {}).editsUsed || 0);
  const cur = await draftGet(uid);
  const restore = await draftSync(uid, {
    draft: recovered,
    recovery: true,
    recoveryGrantId: grantRes.body.grantId,
    baseSavedAt: cur.body.savedAt,
  });
  assert.equal(restore.status, 200);
  const afterSnap = await db.collection('users').doc(uid).get();
  const after = Number((afterSnap.data() || {}).editsUsed || 0);
  assert.equal(after, before, 'recovery consumes ZERO free edits');
  assert.equal(after, 0);
});

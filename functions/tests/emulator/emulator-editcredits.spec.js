'use strict';

/**
 * Emulator-backed integration spec (NOT part of the default suite).
 * Runs against the local Firestore emulator (demo project, synthetic data —
 * never production). Exercises the REAL production transaction
 * (functions/lib/draftEditTxn.js) used by both parseResumeUpload and
 * customizeResume — not a duplicate of the logic.
 *
 * Run: npx firebase-tools emulators:exec --config <temp-config> --only firestore
 *      --project demo-resumora "node --test functions/tests/emulator/emulator-editcredits.spec.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { runDraftEditTransaction } = require('../../lib/draftEditTxn');
const intake = require('../../lib/resumeIntake');

if (!getApps().length) initializeApp({ projectId: 'demo-resumora' });
const db = getFirestore();

function fixtures() {
  const uid = `test-user-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  return {
    uid,
    userRef: db.collection('users').doc(uid),
    draftRef: db.collection('users').doc(uid).collection('resumeDrafts').doc('latest'),
  };
}

const BASE_DRAFT = {
  name: 'Test Candidate',
  email: 'test@example.com',
  phone: '+1 555 010 0101',
  location: 'Toronto, CA',
  summary: 'Engineer.',
  skills: ['SQL', 'Python'],
  experience: ['2020 - Present  Test Corp'],
  education: ['BSc CS'],
};

async function readUser(userRef) {
  const snap = await userRef.get();
  return snap.data() || {};
}

test('01 initial creation consumes zero edits (production txn)', async () => {
  const f = fixtures();
  const r = await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'req-1',
    draft: BASE_DRAFT,
    planId: 'basic',
  });
  assert.equal(r.kind, 'save');
  assert.equal(r.editsUsed, 0);
  const u = await readUser(f.userRef);
  assert.equal(u.editsUsed, undefined, 'no edit consumed');
});

test('02 genuine modification consumes exactly one edit', async () => {
  const f = fixtures();
  await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'a',
    draft: BASE_DRAFT,
    planId: 'basic',
  });
  const r = await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'b',
    draft: { ...BASE_DRAFT, skills: ['SQL', 'Python', 'Figma'] },
    planId: 'basic',
  });
  assert.equal(r.kind, 'consume');
  const u = await readUser(f.userRef);
  assert.equal(u.editsUsed, 1);
});

test('03 duplicate submission consumes zero additional edits', async () => {
  const f = fixtures();
  await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'seed',
    draft: BASE_DRAFT,
    planId: 'basic',
  });
  const draft = { ...BASE_DRAFT, skills: ['SQL', 'Python', 'Figma'] };
  await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'x',
    draft,
    planId: 'basic',
  });
  const r = await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'x',
    draft,
    planId: 'basic',
  });
  assert.equal(r.kind, 'dedupe');
  const u = await readUser(f.userRef);
  assert.equal(u.editsUsed, 1);
});

test('04 delayed retry consumes zero additional edits (persistent recent ids)', async () => {
  const f = fixtures();
  await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'r1',
    draft: BASE_DRAFT,
    planId: 'basic',
  });
  await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'r2',
    draft: { ...BASE_DRAFT, skills: ['SQL'] },
    planId: 'basic',
  });
  await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'r3',
    draft: { ...BASE_DRAFT, skills: ['Python'] },
    planId: 'basic',
  });
  // r1 is no longer the LAST id — the recent list must still dedupe it.
  const delayed = await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'r1',
    draft: BASE_DRAFT,
    planId: 'basic',
  });
  assert.equal(delayed.kind, 'dedupe');
});

test('05 concurrent duplicate requests consume only one edit', async () => {
  const f = fixtures();
  // Seed an existing draft first (initial creation is free).
  await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'seed',
    draft: BASE_DRAFT,
    planId: 'basic',
  });
  const draft = { ...BASE_DRAFT, skills: ['SQL', 'Python', 'AWS'] };
  const [a, b] = await Promise.all([
    runDraftEditTransaction(db, {
      userRef: f.userRef,
      draftRef: f.draftRef,
      requestId: 'same',
      draft,
      planId: 'basic',
    }),
    runDraftEditTransaction(db, {
      userRef: f.userRef,
      draftRef: f.draftRef,
      requestId: 'same',
      draft,
      planId: 'basic',
    }),
  ]);
  const kinds = [a.kind, b.kind].sort();
  assert.deepEqual(kinds, ['consume', 'dedupe'], `kinds were ${a.kind} / ${b.kind}`);
  const u = await readUser(f.userRef);
  assert.equal(u.editsUsed, 1, 'exactly one credit consumed');
});

test('06 unchanged resume consumes zero edits', async () => {
  const f = fixtures();
  await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'u1',
    draft: BASE_DRAFT,
    planId: 'basic',
  });
  const r = await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'u2',
    draft: BASE_DRAFT,
    planId: 'basic',
  });
  assert.equal(r.kind, 'unchanged');
  const u = await readUser(f.userRef);
  assert.equal(u.editsUsed, undefined);
});

test('07 exhausted allowance blocks new modifications', async () => {
  const f = fixtures();
  await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'e1',
    draft: BASE_DRAFT,
    planId: 'basic',
  });
  await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'e2',
    draft: { ...BASE_DRAFT, skills: ['SQL'] },
    planId: 'basic',
  });
  const r = await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 'e3',
    draft: { ...BASE_DRAFT, skills: ['SQL', 'Python', 'K8s'] },
    planId: 'basic',
  });
  assert.equal(r.kind, 'gated');
  const u = await readUser(f.userRef);
  assert.equal(u.editsUsed, 1);
});

test('09 stale draft version returns stale and consumes nothing', async () => {
  const f = fixtures();
  const first = await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 's1',
    draft: BASE_DRAFT,
    planId: 'balanced',
  });
  const versionAtSave = first.editsUsed; // dummy — read real version below
  const dSnap = await f.draftRef.get();
  const realVersion = String((dSnap.data() || {}).updatedAt || '');
  assert.ok(realVersion, 'draft carries updatedAt');
  // A newer write moves the version.
  await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 's2',
    draft: { ...BASE_DRAFT, skills: ['SQL', 'Python', 'Go'] },
    planId: 'balanced',
  });
  const stale = await runDraftEditTransaction(db, {
    userRef: f.userRef,
    draftRef: f.draftRef,
    requestId: 's3',
    draft: { ...BASE_DRAFT, skills: ['SQL', 'Python', 'Rust'] },
    planId: 'balanced',
    expectedVersion: realVersion,
  });
  assert.equal(stale.kind, 'stale', `expected stale, got ${stale.kind}`);
  const u = await readUser(f.userRef);
  assert.equal(u.editsUsed, 1, 'stale reject consumes nothing');
  assert.equal(Number(versionAtSave), 0, 'sanity');
});

test('10 approved preview persists exactly (validateCustomization end-to-end)', async () => {
  const draft = { ...BASE_DRAFT };
  const approved = {
    ...draft,
    summary: 'Tailored summary.',
    skills: ['Python', 'SQL'],
  };
  assert.deepEqual(intake.validateCustomization(draft, approved, 'Tailored summary.'), {
    ok: true,
  });
  const stored = await db
    .collection('users')
    .doc('customize-test')
    .collection('resumeCustomizations')
    .doc('v-test')
    .set({
      customizedResume: approved,
      tailoredSummary: 'Tailored summary.',
    });
  const snap = await db
    .collection('users')
    .doc('customize-test')
    .collection('resumeCustomizations')
    .doc('v-test')
    .get();
  const data = snap.data();
  assert.deepEqual(
    intake.validateCustomization(draft, data.customizedResume, data.tailoredSummary),
    { ok: true }
  );
  assert.ok(stored && snap.exists);
});

test('11 protected customer information remains unchanged through customization', () => {
  const draft = {
    name: 'A',
    email: 'a@b.c',
    phone: '1',
    location: 'X',
    experience: ['E1'],
    education: ['D1'],
    skills: ['s1', 's2'],
  };
  const approved = { ...draft, summary: 'New summary.', skills: ['s2', 's1'] };
  assert.deepEqual(intake.validateCustomization(draft, approved, 'New summary.'), { ok: true });
  const tampered = { ...approved, email: 'evil@x.y' };
  assert.equal(intake.validateCustomization(draft, tampered, 'New summary.').ok, false);
});

test('12 recent-ids list records only successful requests and is bounded', async () => {
  const f = fixtures();
  for (let i = 0; i < 12; i++) {
    await runDraftEditTransaction(db, {
      userRef: f.userRef,
      draftRef: f.draftRef,
      requestId: `id-${i}`,
      draft: i === 0 ? BASE_DRAFT : { ...BASE_DRAFT, skills: [`s${i}`] },
      planId: 'professional',
    });
  }
  const u = await readUser(f.userRef);
  assert.ok(Array.isArray(u.recentEditRequestIds));
  assert.ok(u.recentEditRequestIds.length <= 10, 'bounded to last 10 successful ids');
  // Successful requests are recorded; gated (rejected) requests are NOT — so a
  // later retry after upgrade is never wrongly deduped.
  assert.ok(u.recentEditRequestIds.includes('id-0'), 'creation recorded');
  assert.ok(u.recentEditRequestIds.includes('id-3'), 'successful modifications recorded');
  assert.ok(
    !u.recentEditRequestIds.includes('id-11'),
    'gated requests are not recorded (retryable after upgrade)'
  );
  assert.equal(u.editsUsed, 3, 'Business/Enterprise plan ceiling enforced');
});

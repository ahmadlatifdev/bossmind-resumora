'use strict';

/**
 * Emulator-backed integration spec (NOT part of the default suite).
 * Runs against the local Firestore emulator (demo project, synthetic data —
 * never production). Mirrors the resumeIngest edit-credit transaction flow:
 * resolveEditDecision + atomic write of editsUsed / recentEditRequestIds /
 * draft contentHash.
 *
 * Run: npx firebase-tools emulators:exec --config <temp-config> --only firestore
 *      --project demo-resumora "node --test functions/tests/emulator/emulator-editcredits.spec.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { evaluateEditAllowance, resolveEditDecision } = require('../../lib/editAllowance');
const intake = require('../../lib/resumeIntake');

if (!getApps().length) initializeApp({ projectId: 'demo-resumora' });
const db = getFirestore();

const uid = `test-user-${Date.now()}`;
const userRef = db.collection('users').doc(uid);
const draftRef = db.collection('users').doc(uid).collection('resumeDrafts').doc('latest');

const BASE_DRAFT = {
  name: 'Test Candidate',
  email: 'test@example.com',
  summary: 'Engineer.',
  skills: ['SQL', 'Python'],
  experience: ['2020 - Present  Test Corp'],
};

/** Mirror of the resumeIngest transaction (same libraries, same writes). */
async function applyEditRequest({ requestId, draft, planId }) {
  const newContentHash = intake.hashString(JSON.stringify(intake.normalizeDraftForHash(draft)));
  return db.runTransaction(async (txn) => {
    const uSnap = await txn.get(userRef);
    const dSnap = await txn.get(draftRef);
    const uData = uSnap.data() || {};
    const dData = dSnap.data() || {};
    const freshEditsUsed = Number(uData.editsUsed || 0);
    const allowance = evaluateEditAllowance(planId, freshEditsUsed);
    const decision = resolveEditDecision({
      requestId,
      lastRequestId: uData.lastEditRequestId,
      recentRequestIds: uData.recentEditRequestIds,
      unchanged: intake.draftUnchanged(draft, dData.parsed),
      hasDraft: dSnap.exists,
      allowance,
    });
    if (decision === 'dedupe' || decision === 'unchanged') {
      return { kind: decision, editsUsed: freshEditsUsed };
    }
    if (decision === 'gated') {
      return { kind: 'gated', editsUsed: freshEditsUsed, limit: allowance.limit };
    }
    const consumed = decision === 'consume';
    txn.set(
      userRef,
      {
        lastEditRequestId: requestId || null,
        lastEditContentHash: newContentHash,
        ...(requestId
          ? {
              recentEditRequestIds: [
                ...new Set([
                  ...(Array.isArray(uData.recentEditRequestIds) ? uData.recentEditRequestIds : []),
                  requestId,
                ]),
              ].slice(-10),
            }
          : {}),
        ...(consumed ? { editsUsed: freshEditsUsed + 1 } : {}),
      },
      { merge: true }
    );
    txn.set(draftRef, {
      parsed: draft,
      contentHash: newContentHash,
      updatedAt: new Date().toISOString(),
    });
    return { kind: consumed ? 'consume' : 'save', editsUsed: freshEditsUsed + (consumed ? 1 : 0) };
  });
}

async function readUser() {
  const snap = await userRef.get();
  return snap.data() || {};
}

test('emulator: initial creation is free and persists without charging', async () => {
  const r = await applyEditRequest({ requestId: 'req-1', draft: BASE_DRAFT, planId: 'basic' });
  assert.equal(r.kind, 'save');
  assert.equal(r.editsUsed, 0);
  const u = await readUser();
  assert.equal(u.editsUsed, undefined, 'no edit consumed on creation');
  assert.equal(u.lastEditRequestId, 'req-1');
});

test('emulator: modification consumes exactly one edit', async () => {
  const changed = { ...BASE_DRAFT, skills: ['SQL', 'Python', 'Figma'] };
  const r = await applyEditRequest({ requestId: 'req-2', draft: changed, planId: 'basic' });
  assert.equal(r.kind, 'consume');
  const u = await readUser();
  assert.equal(u.editsUsed, 1);
});

test('emulator: duplicate requestId retry consumes nothing', async () => {
  const r = await applyEditRequest({ requestId: 'req-2', draft: BASE_DRAFT, planId: 'basic' });
  assert.equal(r.kind, 'dedupe');
  const u = await readUser();
  assert.equal(u.editsUsed, 1, 'no double consumption');
});

test('emulator: unchanged content consumes nothing', async () => {
  const r = await applyEditRequest({
    requestId: 'req-3',
    draft: { ...BASE_DRAFT, skills: ['SQL', 'Python', 'Figma'] },
    planId: 'basic',
  });
  assert.equal(r.kind, 'unchanged');
  const u = await readUser();
  assert.equal(u.editsUsed, 1);
});

test('emulator: exhausted allowance gates new modifications but honors delayed duplicates', async () => {
  // Basic is now exhausted (1 edit used).
  const newMod = { ...BASE_DRAFT, skills: ['SQL', 'Python', 'Figma', 'A/B Testing'] };
  const gated = await applyEditRequest({ requestId: 'req-4', draft: newMod, planId: 'basic' });
  assert.equal(gated.kind, 'gated');
  const u1 = await readUser();
  assert.equal(u1.editsUsed, 1, 'gated request consumes nothing');

  // A DELAYED retry of the earlier processed request still dedupes (never 403).
  const delayed = await applyEditRequest({
    requestId: 'req-1',
    draft: BASE_DRAFT,
    planId: 'basic',
  });
  assert.equal(delayed.kind, 'dedupe');
  const u2 = await readUser();
  assert.equal(u2.editsUsed, 1);
});

test('emulator: recent-ids persistence keeps last N ids', async () => {
  const u = await readUser();
  const ids = u.recentEditRequestIds || [];
  assert.ok(Array.isArray(ids));
  assert.ok(ids.includes('req-1') && ids.includes('req-2'));
  assert.ok(ids.length <= 10);
});

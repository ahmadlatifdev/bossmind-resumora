'use strict';

/**
 * Shared PRODUCTION edit-credit transaction used by BOTH resume handlers:
 * parseResumeUpload (upload/modification) and customizeResume (tailored save).
 *
 * Atomic semantics (single Firestore transaction):
 *   1. dedupe   — requestId seen in the persistent recent list → no charge
 *   2. unchanged— normalized content identical to the saved draft → no charge
 *   3. stale    — (only when expectedVersion is set) saved draft moved since
 *                 the preview → reject, never overwrite, never charge
 *   4. gated    — modification with 0 remaining edits → reject 403
 *   5. consume  — modification with edits left → increment editsUsed
 *   6. save     — initial creation → persist without charging
 *
 * Counters, recentEditRequestIds (bounded to 10), content hash and the draft
 * document are written together — credit deduction and persistence are atomic,
 * and concurrent duplicates serialize through the transaction.
 */
const { evaluateEditAllowance, resolveEditDecision } = require('./editAllowance');
const intake = require('./resumeIntake');

async function runDraftEditTransaction(db, opts) {
  const {
    userRef,
    draftRef,
    requestId,
    draft,
    planId,
    expectedVersion = null,
    draftFields = {},
  } = opts;
  const newContentHash = intake.hashString(JSON.stringify(intake.normalizeDraftForHash(draft)));
  return db.runTransaction(async (txn) => {
    const uSnap = await txn.get(userRef);
    const dSnap = await txn.get(draftRef);
    const uData = uSnap.data() || {};
    const dData = dSnap.data() || {};
    const freshEditsUsed = Number(uData.editsUsed || 0);
    const freshAllowance = evaluateEditAllowance(planId, freshEditsUsed);

    const decision = resolveEditDecision({
      requestId,
      lastRequestId: uData.lastEditRequestId,
      recentRequestIds: uData.recentEditRequestIds,
      unchanged: intake.draftUnchanged(draft, dData.parsed),
      hasDraft: dSnap.exists,
      allowance: freshAllowance,
    });

    if (decision === 'dedupe') {
      return { kind: 'dedupe', parsed: dData.parsed || draft, editsUsed: freshEditsUsed };
    }
    if (decision === 'unchanged') {
      return { kind: 'unchanged', parsed: dData.parsed || draft, editsUsed: freshEditsUsed };
    }
    if (expectedVersion && String(dData.updatedAt || 'v1') !== String(expectedVersion)) {
      return { kind: 'stale', editsUsed: freshEditsUsed };
    }
    if (decision === 'gated') {
      return { kind: 'gated', editsUsed: freshEditsUsed, limit: freshAllowance.limit };
    }

    const consumed = decision === 'consume';
    txn.set(
      userRef,
      {
        lastEditRequestId: requestId || null,
        lastEditContentHash: newContentHash,
        // Timestamp of the LAST approved+applied modification (consumed or
        // save-without-consume), displayed in the dashboard's edit history.
        lastEditAt: new Date().toISOString(),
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
      ...(draftFields || {}),
      updatedAt: new Date().toISOString(),
      contentHash: newContentHash,
    });
    return {
      kind: consumed ? 'consume' : 'save',
      consumed,
      editsUsed: freshEditsUsed + (consumed ? 1 : 0),
    };
  });
}

module.exports = { runDraftEditTransaction };

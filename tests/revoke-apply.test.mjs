// Guarded revocation write: updateTime precondition aborts on concurrent change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { revokeEntitlement, buildRevocationUrl, REVOKE_FIELDS } from '../scripts/lib/revokeEntitlement.mjs';

test('buildRevocationUrl carries the currentDocument.updateTime precondition', () => {
  const url = buildRevocationUrl('resumora-live', 'uid_abc', '2026-10-12T23:37:35.281482Z');
  assert.ok(url.includes('currentDocument.updateTime=2026-10-12T23%3A37%3A35.281482Z'), 'updateTime precondition present');
  assert.ok(url.includes('updateMask.fieldPaths=entitlementState'), 'updateMask present');
});

test('revokeEntitlement: matching updateTime -> applied (no concurrent change)', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push({ url, opts }); return { ok: true, status: 200 }; };
  const r = await revokeEntitlement({ project: 'p', uid: 'u', snapshotUpdateTime: 'T1', token: 'tok', fetchImpl });
  assert.deepEqual(r, { applied: true });
  assert.ok(calls[0].url.includes('currentDocument.updateTime=T1'), 'write used the reviewed snapshot updateTime');
});

test('revokeEntitlement: newer same-tier grant (updateTime changed) -> 412 -> aborted, no write', async () => {
  // Dry run reviewed updateTime T1. A newer same-tier grant then re-writes the
  // doc, so Firestore's actual updateTime is now T2. The conditional write
  // (precondition on T1) returns 412 and nothing is changed.
  const fetchImpl = async () => ({ ok: false, status: 412 });
  const r = await revokeEntitlement({ project: 'p', uid: 'u', snapshotUpdateTime: 'T1', token: 'tok', fetchImpl });
  assert.equal(r.aborted, true, 'stale updateTime must abort');
});

test('REVOKE_FIELDS covers the full revocation (8 fields, planId null)', () => {
  assert.equal(REVOKE_FIELDS.entitlementState.stringValue, 'revoked');
  assert.equal(REVOKE_FIELDS.planId.nullValue, null);
  assert.equal(REVOKE_FIELDS.paid.booleanValue, false);
  assert.equal(Object.keys(REVOKE_FIELDS).length, 8);
});

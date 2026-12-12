/**
 * revokeEntitlement.mjs — guarded refund-revocation write.
 *
 * Applies the entitlement revocation as a CONDITIONAL Firestore write: it only
 * succeeds if the document's updateTime still equals the snapshot captured at
 * review time (currentDocument.updateTime precondition). Any concurrent write —
 * including a newer same-tier grant with the same planId — bumps updateTime, so
 * the write fails with 412 Precondition Failed and nothing changes.
 */
'use strict';

export const REVOKE_FIELDS = Object.freeze({
  hasActiveSubscription: { booleanValue: false },
  entitlementState: { stringValue: 'revoked' },
  paid: { booleanValue: false },
  subscriptionStatus: { stringValue: 'inactive' },
  paymentStatus: { stringValue: 'refunded' },
  planId: { nullValue: null },
  revokedReason: { stringValue: 'refunded' },
  revokedAt: { timestampValue: new Date().toISOString() },
});

export function buildRevocationUrl(project, uid, snapshotUpdateTime) {
  const mask = Object.keys(REVOKE_FIELDS).map((k) => `updateMask.fieldPaths=${k}`).join('&');
  return (
    `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/users/${uid}` +
    `?${mask}&currentDocument.updateTime=${encodeURIComponent(snapshotUpdateTime)}`
  );
}

export async function revokeEntitlement({ project, uid, snapshotUpdateTime, token, fetchImpl = fetch }) {
  const url = buildRevocationUrl(project, uid, snapshotUpdateTime);
  const r = await fetchImpl(url, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: REVOKE_FIELDS }),
  });
  if (r.status === 412) {
    return { aborted: true, reason: 'precondition failed — document updateTime changed since the dry-run snapshot' };
  }
  if (!r.ok) return { error: `HTTP ${r.status}: ${(await r.text()).slice(0, 200)}` };
  return { applied: true };
}

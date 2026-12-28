'use strict';

/**
 * Server-side ACTIVE entitlement verification (single source of truth).
 *
 * A plan id alone is never proof of entitlement: unpaid, refunded and revoked
 * accounts must be rejected even if a stale planId remains in Firestore.
 * Complimentary access (authorized, planId 'advanced') is preserved.
 */
const { canonicalPlanId } = require('./editAllowance');

/**
 * Pure decision — unit-testable without Firestore.
 * @returns {{active:boolean, plan:string, complimentary:boolean, reason:string}}
 */
function evaluateEntitlementState(userData) {
  const data = userData && typeof userData === 'object' ? userData : {};
  const status = String(data.subscriptionStatus || data.subscription_status || '').toLowerCase();
  const paymentStatus = String(data.paymentStatus || '').toLowerCase();
  const entitlementState = String(data.entitlementState || '').toLowerCase();
  // A CURRENT state saying "refunded"/"revoked" is always authoritative.
  // A bare historical refundedAt must NOT mask a NEWER verified purchase
  // (paid=true / paymentStatus=paid / entitlementState=active) that superseded it.
  const currentStateActive =
    data.paid === true || paymentStatus === 'paid' || entitlementState === 'active';
  const revoked =
    paymentStatus === 'refunded' ||
    entitlementState === 'revoked' ||
    status === 'revoked' ||
    (Boolean(data.refundedAt) && !currentStateActive);
  if (revoked) {
    return {
      active: false,
      plan: canonicalPlanId(data.planId),
      complimentary: false,
      reason: 'revoked',
    };
  }
  const complimentary =
    String(data.planId || '').toLowerCase() === 'advanced' &&
    (data.complimentaryAccess === true ||
      String(data.entitlementState || '').toLowerCase() === 'complimentary');
  const active =
    data.paid === true ||
    data.hasActiveSubscription === true ||
    status === 'active' ||
    complimentary;
  if (!active) {
    return {
      active: false,
      plan: canonicalPlanId(data.planId),
      complimentary: false,
      reason: 'unpaid',
    };
  }
  return {
    active: true,
    plan: canonicalPlanId(data.planId),
    complimentary,
    reason: complimentary ? 'complimentary' : 'paid',
  };
}

/**
 * Reads the authenticated user's Firestore doc and returns the active
 * entitlement. A database READ FAILURE never grants access.
 */
async function resolveActiveEntitlement(db, uid) {
  try {
    const snap = await db.collection('users').doc(String(uid)).get();
    if (!snap.exists) return { active: false, plan: '', complimentary: false, reason: 'unpaid' };
    return evaluateEntitlementState(snap.data() || {});
  } catch (err) {
    const e = new Error('entitlement verification unavailable');
    e.code = 'ENTITLEMENT_LOOKUP_FAILED';
    e.cause = err && err.code ? err.code : String(err && err.message);
    throw e;
  }
}

module.exports = { evaluateEntitlementState, resolveActiveEntitlement };

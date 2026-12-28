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
  const revoked =
    paymentStatus === 'refunded' ||
    Boolean(data.refundedAt) ||
    String(data.entitlementState || '').toLowerCase() === 'revoked' ||
    status === 'revoked';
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

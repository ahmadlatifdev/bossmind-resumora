/**
 * Server-side Stripe Checkout Session verification for purchase conversions.
 * Pure helper (no I/O) used by verifyCheckoutSession endpoint; never returns PII.
 */
'use strict';

const { canonicalizePlanId } = require('./checkoutPricing');

const AMOUNT_CENTS_TO_PLAN = Object.freeze({
  2900: 'basic',
  4900: 'balanced',
  7900: 'professional',
  11000: 'advanced',
  // LAUNCH20 (20% off first 20) discounted amounts
  2320: 'basic',
  3920: 'balanced',
  6320: 'professional',
  8800: 'advanced',
});

function resolveSessionOwner(session) {
  if (!session || typeof session !== 'object') return '';
  const meta = session.metadata && typeof session.metadata === 'object' ? session.metadata : {};
  const raw = String(session.client_reference_id || meta.firebaseUid || meta.uid || '').trim();
  if (!raw) return '';
  const idx = raw.indexOf('|');
  return (idx >= 0 ? raw.slice(0, idx) : raw).trim();
}

/**
 * Validate a Stripe Checkout Session is genuinely paid and belongs to `uid`.
 * @param {object} session Stripe Checkout Session object
 * @param {{ uid?: string, planId?: string }} context
 */
function buildVerifiedPurchase(session, { uid = '', planId = '' } = {}) {
  if (!session || typeof session !== 'object') {
    return { verified: false, reason: 'session_not_found' };
  }
  const owner = resolveSessionOwner(session);
  if (!uid || !owner || owner !== String(uid)) {
    return { verified: false, reason: 'ownership_mismatch' };
  }
  const mode = String(session.mode || '');
  if (mode !== 'payment' && mode !== 'subscription') {
    return { verified: false, reason: 'unsupported_mode' };
  }
  if (session.status && String(session.status) !== 'complete') {
    return { verified: false, reason: 'session_not_complete' };
  }
  const paymentStatus = String(session.payment_status || '');
  if (paymentStatus !== 'paid' && paymentStatus !== 'no_payment_required') {
    return { verified: false, reason: 'payment_not_completed' };
  }
  const amountTotal = Number(session.amount_total);
  if (!Number.isInteger(amountTotal) || amountTotal <= 0) {
    return { verified: false, reason: 'invalid_amount' };
  }
  const currency = String(session.currency || '').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { verified: false, reason: 'invalid_currency' };
  }
  const meta = session.metadata && typeof session.metadata === 'object' ? session.metadata : {};
  const rawPlan = planId || meta.planId || AMOUNT_CENTS_TO_PLAN[amountTotal] || '';
  const canonicalPlan = canonicalizePlanId(String(rawPlan).trim()) || 'unknown';
  const transactionId = String(session.id || '').trim();
  if (!transactionId) return { verified: false, reason: 'missing_transaction_id' };

  return {
    verified: true,
    transactionId,
    amount: Math.round(amountTotal) / 100,
    amountCents: amountTotal,
    currency,
    planId: canonicalPlan,
    paymentStatus,
    mode,
    livemode: Boolean(session.livemode),
  };
}

module.exports = {
  AMOUNT_CENTS_TO_PLAN,
  resolveSessionOwner,
  buildVerifiedPurchase,
};

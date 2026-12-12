/**
 * Authoritative checkout pricing for Resumora.
 *
 * This module is the single source of truth for the Stripe Price ID, currency,
 * and amount each plan may be sold for. It is intentionally independent of the
 * admin-editable Firestore `plans` collection and any environment variables:
 * those were historically the source of the $29 vs $0.29 drift. Client-supplied
 * `priceId` / `expectedCents` are treated as display / compatibility inputs
 * only and are never trusted for the charged amount.
 *
 * A stale Price ID, amount, or currency MUST fail clearly (PRICE_MISMATCH)
 * before any Checkout Session is created.
 */
'use strict';

// Verified 2026-12-05 against the live account (acct_1TUyUbKDmqaZUHNo, livemode=true):
// these are the ACTIVE one_time usd prices carrying metadata {"planId": "…"} written
// by syncPlansToStripe. The older in-code IDs (price_1UWzcn…/1UWzco…/1UWzcp…) were
// archived by that sync (active=false) and must NOT be used for checkout.
const APPROVED_PLANS = Object.freeze({
  basic: Object.freeze({
    priceId: 'price_1UijDQKDmqaZUHNoGLGPLgnn',
    currency: 'usd',
    amountCents: 2900,
  }),
  balanced: Object.freeze({
    priceId: 'price_1UidauKDmqaZUHNo6waFsSeI',
    currency: 'usd',
    amountCents: 4900,
  }),
  professional: Object.freeze({
    priceId: 'price_1UiddxKDmqaZUHNoaB9vN22P',
    currency: 'usd',
    amountCents: 7900,
  }),
  advanced: Object.freeze({
    priceId: 'price_1UiddxKDmqaZUHNowayVJWfK',
    currency: 'usd',
    amountCents: 11000,
  }),
});

// Plans open for purchase. `advanced` (Enterprise, $110) stays CLOSED as Coming
// Soon until the full video library is produced and verified.
const OPEN_FOR_SALE = Object.freeze(new Set(['basic', 'balanced', 'professional']));

function invalidPlanError(planId) {
  const err = new Error(
    `Invalid planId "${planId}". Expected one of: ${Object.keys(APPROVED_PLANS).join(', ')}.`
  );
  err.code = 'INVALID_PLAN';
  err.planId = String(planId || '');
  return err;
}

/**
 * Resolve the authoritative plan pricing. Client values are never trusted for
 * pricing (kept in the signature only so callers can record them for diagnostics).
 * @param {string} planId
 * @param {{ clientPriceId?: string, clientExpectedCents?: number }} [client]
 * @returns {{ priceId: string, currency: string, amountCents: number }}
 */
function resolveApprovedPrice(planId, client = {}) {
  const key = String(planId || '').trim();
  const plan = APPROVED_PLANS[key];
  if (!plan) throw invalidPlanError(planId);
  if (!OPEN_FOR_SALE.has(key)) {
    const err = new Error(`Plan "${key}" is not open for purchase (Enterprise is coming soon).`);
    err.code = 'PLAN_CLOSED';
    err.planId = key;
    throw err;
  }
  return { ...plan };
}

/**
 * Verify a retrieved Stripe Price against the approved config. Throws
 * PRICE_MISMATCH (with full detail) when amount, currency, or Price ID disagree.
 * @param {string} planId
 * @param {{ id?: string|null, unit_amount?: number|null, currency?: string|null }} price
 */
function verifyPriceMatchesApproved(planId, price) {
  const key = String(planId || '').trim();
  const approved = APPROVED_PLANS[key];
  if (!approved) throw invalidPlanError(planId);

  const priceId = String((price && price.id) || '');
  const unitAmount = Number(price && price.unit_amount);
  const currency = String((price && price.currency) || '').toLowerCase();
  const active = price && price.active;

  const problems = [];
  if (active === false) problems.push('price is inactive (archived)');
  if (unitAmount !== approved.amountCents) {
    problems.push(
      `amount expected ${approved.amountCents} ($${(approved.amountCents / 100).toFixed(2)}), got ${unitAmount}`
    );
  }
  if (currency !== approved.currency) {
    problems.push(`currency expected ${approved.currency}, got ${currency || '(missing)'}`);
  }
  if (priceId && priceId !== approved.priceId) {
    problems.push(`price id expected ${approved.priceId}, got ${priceId}`);
  }

  if (problems.length) {
    const err = new Error(`Stripe price mismatch for "${key}": ${problems.join('; ')}.`);
    err.code = 'PRICE_MISMATCH';
    err.planId = key;
    err.expectedCents = approved.amountCents;
    err.actualCents = unitAmount;
    err.expectedCurrency = approved.currency;
    err.actualCurrency = currency;
    err.expectedPriceId = approved.priceId;
    err.actualPriceId = priceId;
    throw err;
  }
  return { ok: true, ...approved };
}

/**
 * Legacy Stripe Price IDs that older Checkout Sessions wrote into
 * metadata.planId (before the plan-name convention). These map back to the
 * canonical plan name so existing entitlements resolve correctly.
 */
const LEGACY_PRICE_TO_PLAN = Object.freeze({
  price_29: 'basic',
  price_49: 'balanced',
  price_79: 'professional',
  price_110: 'advanced',
});

/**
 * Normalize a stored planId to its canonical name (basic/balanced/professional/
 * advanced). Idempotent: canonical names pass through unchanged; unknown values
 * (e.g. 'starter', 'pro', 'enterprise' from older tiers) are returned lowercased.
 * @param {string} planId
 * @returns {string}
 */
function canonicalizePlanId(planId) {
  const key = String(planId || '')
    .trim()
    .toLowerCase();
  return LEGACY_PRICE_TO_PLAN[key] || key;
}

module.exports = {
  APPROVED_PLANS,
  OPEN_FOR_SALE,
  LEGACY_PRICE_TO_PLAN,
  canonicalizePlanId,
  resolveApprovedPrice,
  verifyPriceMatchesApproved,
};

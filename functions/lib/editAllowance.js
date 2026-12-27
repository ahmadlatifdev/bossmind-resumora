/**
 * Per-plan free AI edit allowance (lifetime per one-time purchase).
 * Mirrors src/lib/plans.js TIER_LIMITS.editsLimit. Download limits are
 * independent and remain in functions/index.js TIER_MAX_DOWNLOADS.
 */
'use strict';

const TIER_MAX_EDITS = Object.freeze({
  basic: 1,
  balanced: 2,
  professional: 3,
  advanced: 3,
});

// Canonical plan id (mirrors src/lib/plans.js canonicalizePlanId).
function canonicalPlanId(raw) {
  const p = String(raw || '')
    .trim()
    .toLowerCase();
  if (p === 'pro' || p === 'balanced') return 'balanced';
  if (p === 'business' || p === 'professional') return 'professional';
  if (p === 'enterprise' || p === 'advanced') return 'advanced';
  if (p === 'basic') return 'basic';
  return '';
}

/**
 * Decide whether an edit is allowed for a plan given how many have been used.
 * Never mutates state - the caller persists the increment.
 */
function evaluateEditAllowance(planId, editsUsed = 0) {
  const plan = canonicalPlanId(planId) || 'basic';
  const limit = TIER_MAX_EDITS[plan] !== undefined ? TIER_MAX_EDITS[plan] : 1;
  const used = Math.max(0, Number(editsUsed) || 0);
  return {
    allowed: used < limit,
    plan,
    limit,
    used,
    remaining: Math.max(0, limit - used),
  };
}

module.exports = { TIER_MAX_EDITS, canonicalPlanId, evaluateEditAllowance };

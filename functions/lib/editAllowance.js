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

/**
 * Edit-credit consumption rules (customer entitlement protection):
 * - Initial resume creation NEVER consumes a free edit.
 * - Only a customer-requested MODIFICATION of an existing resume consumes one.
 * - Cover letters / career reports never consume resume edit credits.
 * Returns { gated, consumed }: gated=true blocks the request (403),
 * consumed=true means the caller must increment the lifetime counter.
 */
function editConsumption(hasExistingDraft, allowance) {
  if (!hasExistingDraft) return { gated: false, consumed: false };
  if (!allowance.allowed) return { gated: true, consumed: false };
  return { gated: false, consumed: true };
}

/**
 * Ordered transaction decision (dedup BEFORE gating — delayed retries of an
 * already-processed request and unchanged content are honored even when the
 * allowance is exhausted):
 *   'dedupe'   → requestId seen in the persistent recent-id list; no charge
 *   'unchanged'→ normalized content identical to the saved draft; no charge
 *   'gated'    → modification with 0 remaining edits; block 403
 *   'consume'  → modification with edits left; increment counter
 *   'save'     → initial creation; persist without charging
 */
function resolveEditDecision({
  requestId,
  lastRequestId,
  recentRequestIds,
  unchanged,
  hasDraft,
  allowance,
}) {
  const recent = Array.isArray(recentRequestIds) ? recentRequestIds : [];
  if (requestId && (lastRequestId === requestId || recent.includes(requestId))) return 'dedupe';
  if (unchanged) return 'unchanged';
  const c = editConsumption(hasDraft, allowance);
  if (c.gated) return 'gated';
  return c.consumed ? 'consume' : 'save';
}

module.exports = {
  TIER_MAX_EDITS,
  canonicalPlanId,
  evaluateEditAllowance,
  editConsumption,
  resolveEditDecision,
};

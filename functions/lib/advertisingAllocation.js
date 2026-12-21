/**
 * Proposed channel split simulation and Meta minimum-budget conflict resolution.
 * Simulation only: never changes active settings or activates anything. Global
 * spending ceiling is never increased.
 */
'use strict';

const { floorUsd, round2, convertUsdToCad } = require('./adsGuardrail');

const CHANNELS = Object.freeze(['google', 'meta', 'linkedin', 'tiktok']);
const PROPOSED_ALLOCATION_SPLIT = Object.freeze({
  google: 0.4,
  meta: 0.5,
  linkedin: 0.1,
  tiktok: 0,
});
const ACTIVE_DEFAULT_SPLIT = Object.freeze({
  google: 0.4,
  meta: 0.35,
  linkedin: 0.25,
  tiktok: 0,
});

function allocateFloor(ceilingUsd, shares) {
  const ceiling = floorUsd(ceilingUsd);
  const parts = CHANNELS.map((channel) => {
    const raw = ceiling * (Number(shares[channel]) || 0);
    return { channel, value: Math.floor(raw + 1e-9), remainder: raw - Math.floor(raw + 1e-9) };
  });
  const assigned = parts.reduce((sum, p) => sum + p.value, 0);
  let left = ceiling - assigned;
  const ordered = parts.slice().sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < ordered.length && left > 0; i += 1) {
    ordered[i].value += 1;
    left -= 1;
  }
  return Object.fromEntries(parts.map((p) => [p.channel, p.value]));
}

/**
 * Simulate proposed 40% Google / 50% Meta(FB+IG) / 10% LinkedIn / 0% TikTok.
 * Meta minimum ($5/day) is resolved within the existing global ceiling by
 * prioritizing Meta (shared campaign) from Google; LinkedIn stays disabled if
 * below its $10/day minimum. No ceiling increase and no activation.
 */
function simulateProposedAllocation({
  ceilingUsd = 0,
  fxUsdCad = 0,
  metaMinDailyBudgetUsd = 5,
  linkedinMinDailyBudgetUsd = 10,
  activeSplit = ACTIVE_DEFAULT_SPLIT,
  approved = false,
} = {}) {
  const ceiling = floorUsd(ceilingUsd);
  const metaMin = Math.max(0, Number(metaMinDailyBudgetUsd) || 5);
  const linkedinMin = Math.max(0, Number(linkedinMinDailyBudgetUsd) || 10);
  const raw = allocateFloor(ceiling, PROPOSED_ALLOCATION_SPLIT);
  const effective = { ...raw };
  const reasons = {};
  let metaShortfall = 0;

  if (ceiling >= metaMin && effective.meta < metaMin) {
    const before = effective.meta;
    let needed = metaMin - before;
    // Prioritize Meta by reducing Google first (the next priority channel) while
    // keeping the total spend at or below the original ceiling.
    for (const donor of ['google', 'linkedin', 'tiktok']) {
      if (needed <= 0) break;
      const take = Math.min(effective[donor], needed);
      effective[donor] -= take;
      needed -= take;
    }
    effective.meta = metaMin;
    metaShortfall = metaMin - before;
    reasons.meta = ['minimum_budget_conflict_resolved_within_ceiling'];
    if (effective.google < raw.google) reasons.google = ['reduced_to_fund_meta_minimum'];
  } else if (ceiling < metaMin) {
    effective.meta = 0;
    reasons.meta = ['below_meta_minimum_cannot_increase_ceiling'];
  } else {
    reasons.meta = ['meets_meta_minimum'];
  }

  if (effective.linkedin < linkedinMin) {
    reasons.linkedin = ['below_linkedin_minimum_disabled'];
    effective.linkedin = 0;
  } else {
    reasons.linkedin = ['meets_linkedin_minimum'];
  }
  effective.tiktok = 0;
  reasons.tiktok = ['disabled_zero_percent'];

  const totalEffective = Object.values(effective).reduce((sum, n) => sum + n, 0);
  const heldUnallocatedUsd = Math.max(0, ceiling - totalEffective);
  const rate = Number(fxUsdCad);
  const fxOk = Number.isFinite(rate) && rate > 0;
  const toCad = (usd) => (fxOk ? convertUsdToCad(usd, rate) : null);
  return {
    proposedSplit: { ...PROPOSED_ALLOCATION_SPLIT },
    activeSplit: { ...activeSplit },
    ceilingUsd: ceiling,
    ceilingCad: toCad(ceiling),
    rawAllocationUsd: raw,
    effectiveAllocationUsd: effective,
    effectiveAllocationCad: fxOk
      ? Object.fromEntries(Object.entries(effective).map(([k, v]) => [k, toCad(v)]))
      : null,
    totalEffectiveUsd: totalEffective,
    totalEffectiveCad: toCad(totalEffective),
    heldUnallocatedUsd,
    heldUnallocatedCad: toCad(heldUnallocatedUsd),
    ceilingUnchanged: totalEffective <= ceiling,
    metaMinimumUsd: metaMin,
    linkedinMinimumUsd: linkedinMin,
    metaMinimumSatisfied: effective.meta >= metaMin && effective.meta > 0,
    metaShortfallFundedUsd: metaShortfall,
    minimums: {
      meta: { requiredUsd: metaMin, allocatedUsd: effective.meta },
      linkedin: { requiredUsd: linkedinMin, allocatedUsd: effective.linkedin },
    },
    reasons,
    approved: approved === true,
    activated: false,
    requiresOwnerApproval: true,
    simulationOnly: true,
    note: 'Simulation only. Active split is unchanged; revised allocation requires explicit owner approval.',
  };
}

module.exports = {
  CHANNELS,
  PROPOSED_ALLOCATION_SPLIT,
  ACTIVE_DEFAULT_SPLIT,
  allocateFloor,
  simulateProposedAllocation,
};

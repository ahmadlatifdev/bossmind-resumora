/**
 * Ads budget guardrail — pure math (no I/O), unit-testable.
 *
 * Formula:
 *   dailyCap = floor(20% × day net earnings)   (>= $0)
 *   weeklyCap = floor(20% × trailing-7d net earnings)
 *   guardrailCap = min(dailyCap, weeklyCap)
 *   effective total = min(hardCeiling, guardrailCap)   (hard ceiling default $10/day)
 *   net <= 0  =>  effective $0 and PAUSED
 *
 * Day boundary is UTC; reporting can note America/Toronto.
 */
'use strict';

const HARD_CEILING_USD = 10; // absolute daily ceiling until owner approves raising it

function floorUsd(value) {
  return Math.max(0, Math.floor(Number(value) || 0));
}

/** 20% of net earnings, floored to whole dollars, never negative. */
function percent20(netUsd) {
  return floorUsd(Number(netUsd) * 0.2);
}

/**
 * Net earnings from a day's Stripe totals.
 * @param {{ grossUsd?: number, feesUsd?: number, refundsUsd?: number, disputesUsd?: number, taxUsd?: number }} t
 */
function computeNetEarnings(t = {}) {
  const grossUsd = Number(t.grossUsd) || 0;
  const feesUsd = Number(t.feesUsd) || 0;
  const refundsUsd = Number(t.refundsUsd) || 0;
  const disputesUsd = Number(t.disputesUsd) || 0;
  const taxUsd = Number(t.taxUsd) || 0;
  const netUsd = grossUsd - feesUsd - refundsUsd - disputesUsd - taxUsd;
  return { grossUsd, feesUsd, refundsUsd, disputesUsd, taxUsd, netUsd };
}

/**
 * Compute effective daily budgets + pause state.
 * @param {{
 *   netUsd: number,
 *   weeklyNetUsd: number,
 *   metaConfiguredUsd?: number,
 *   googleConfiguredUsd?: number,
 *   hardCeilingUsd?: number,
 * }} input
 */
function computeGuardrail({
  netUsd,
  weeklyNetUsd,
  metaConfiguredUsd = 5,
  googleConfiguredUsd = 5,
  hardCeilingUsd = HARD_CEILING_USD,
}) {
  const dailyCap = percent20(netUsd);
  const weeklyCap = percent20(weeklyNetUsd);
  const guardrailCap = Math.min(dailyCap, weeklyCap);
  const ceiling = Math.min(Number(hardCeilingUsd) || 0, guardrailCap);
  const paused = ceiling <= 0;

  const metaConfigured = Number(metaConfiguredUsd) || 0;
  const googleConfigured = Number(googleConfiguredUsd) || 0;
  const totalConfigured = metaConfigured + googleConfigured;

  let metaEffective = 0;
  let googleEffective = 0;
  if (!paused && totalConfigured > 0) {
    metaEffective = Math.floor(ceiling * (metaConfigured / totalConfigured));
    googleEffective = ceiling - metaEffective;
  }

  return {
    dailyCap,
    weeklyCap,
    guardrailCap,
    ceiling,
    metaEffective,
    googleEffective,
    totalEffective: metaEffective + googleEffective,
    paused,
    hardCeilingUsd: Number(hardCeilingUsd) || 0,
  };
}

/**
 * Split a ceiling by target channel share (default 60% Google / 40% Meta).
 * @param {number} ceiling total daily budget
 * @param {number} [googleShare] 0..1
 */
function computeChannelSplit(ceiling, googleShare = 0.6) {
  const cap = floorUsd(ceiling);
  const share = Math.min(1, Math.max(0, Number(googleShare) || 0));
  const google = Math.floor(cap * share);
  const meta = cap - google;
  return { googleEffective: google, metaEffective: meta, total: cap };
}

/**
 * Break-even / kill rules. Prices after LAUNCH20 (20% off): Basic $23.20, Pro $39.20, Business $63.20.
 * @param {{ cpaUsd: number, spendUsd: number, purchases: number, roas: number, planPriceUsd: number }} k
 */
function computeKillRules({ cpaUsd, spendUsd, purchases, roas, planPriceUsd }) {
  const reasons = [];
  const spend = Number(spendUsd) || 0;
  const buys = Number(purchases) || 0;
  const cpa = Number(cpaUsd) || 0;
  const r = Number(roas) || 0;
  const price = Number(planPriceUsd) || 39.2;

  if (buys === 0 && spend >= 70) reasons.push(`no_purchases_after_$${spend.toFixed(0)}`);
  if (buys > 0 && cpa > price) reasons.push(`cpa_$${cpa.toFixed(2)}_gt_plan_$${price.toFixed(2)}`);
  if (buys > 0 && r < 2.5) reasons.push(`roas_${r.toFixed(2)}_lt_2.5x`);
  return { pause: reasons.length > 0, reasons };
}

module.exports = {
  HARD_CEILING_USD,
  floorUsd,
  percent20,
  computeNetEarnings,
  computeGuardrail,
  computeChannelSplit,
  computeKillRules,
};

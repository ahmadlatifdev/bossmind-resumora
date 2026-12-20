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

module.exports = {
  HARD_CEILING_USD,
  floorUsd,
  percent20,
  computeNetEarnings,
  computeGuardrail,
};

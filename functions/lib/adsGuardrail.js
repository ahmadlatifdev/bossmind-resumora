/**
 * Ads budget guardrail — pure math (no I/O), unit-testable.
 *
 * Default mode ("net20"):
 *   dailyCap = floor(20% × day net earnings)   (>= $0)
 *   weeklyCap = floor(20% × trailing-7d net earnings)
 *   guardrailCap = min(dailyCap, weeklyCap)
 *   effective total = min(hardCeiling, guardrailCap)
 *   net <= 0  =>  effective $0 and PAUSED
 *
 * Owner-funded mode ("owner_funded"):
 *   effective total = min(externalDailyBudgetUsd, hardCeilingUsd)
 *   net income is still tracked (reported) but does not block spend;
 *   paused when externalDailyBudgetUsd <= 0, explicit pause=true, or ceiling <= 0.
 *   Never exceeds externalDailyBudgetUsd or hardCeilingUsd unless owner raises them.
 *
 * Channel splits (whole dollars, never exceeds ceiling):
 *   2 channels (LinkedIn disabled/zero): 60% Google / 40% Meta
 *   3 channels (owner_funded or LinkedIn enabled): 40% Google / 35% Meta / 25% LinkedIn
 *
 * Day boundary is UTC; reporting can note America/Toronto.
 */
'use strict';

const HARD_CEILING_USD = 10; // absolute daily ceiling until owner approves raising it
const FUNDING_MODES = Object.freeze(['net20', 'owner_funded']);
const TWO_CHANNEL_SHARES = Object.freeze({ google: 0.6, meta: 0.4 });
const THREE_CHANNEL_SHARES = Object.freeze({ google: 0.4, meta: 0.35, linkedin: 0.25 });

function floorUsd(value) {
  return Math.max(0, Math.floor(Number(value) || 0));
}

/** 20% of net earnings, floored to whole dollars, never negative. */
function percent20(netUsd) {
  return floorUsd(Number(netUsd) * 0.2);
}

/** Normalize funding mode; anything other than owner_funded is the safe net20 default. */
function normalizeFundingMode(mode) {
  return mode === 'owner_funded' ? 'owner_funded' : 'net20';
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
 * Split a ceiling 60% Google / 40% Meta (2-channel default, LinkedIn disabled).
 * @param {number} ceiling total daily budget
 * @param {number} [googleShare] 0..1
 */
function computeChannelSplit(ceiling, googleShare = TWO_CHANNEL_SHARES.google) {
  const cap = floorUsd(ceiling);
  const share = Math.min(1, Math.max(0, Number(googleShare) || 0));
  const google = Math.floor(cap * share);
  const meta = cap - google;
  return { googleEffective: google, metaEffective: meta, linkedinEffective: 0, total: cap };
}

/**
 * Split a ceiling 40% Google / 35% Meta / 25% LinkedIn using whole-dollar
 * floors plus largest-remainder distribution so the parts always sum to cap.
 * @param {number} ceiling total daily budget
 */
function computeThreeChannelSplit(ceiling) {
  const cap = floorUsd(ceiling);
  const order = ['google', 'meta', 'linkedin'];
  const parts = order.map((channel, idx) => {
    const raw = cap * THREE_CHANNEL_SHARES[channel];
    const base = Math.floor(raw);
    return { channel, idx, base, frac: raw - base };
  });
  let remaining = cap - parts.reduce((sum, p) => sum + p.base, 0);
  const byRemainder = [...parts].sort((a, b) => b.frac - a.frac || a.idx - b.idx);
  for (const p of byRemainder) {
    if (remaining <= 0) break;
    p.base += 1;
    remaining -= 1;
  }
  const byChannel = Object.fromEntries(parts.map((p) => [p.channel, p.base]));
  return {
    googleEffective: byChannel.google || 0,
    metaEffective: byChannel.meta || 0,
    linkedinEffective: byChannel.linkedin || 0,
    total: cap,
  };
}

/**
 * Compute effective daily budgets + pause state (3 channels: Google/Meta/LinkedIn).
 * @param {{
 *   netUsd?: number,
 *   weeklyNetUsd?: number,
 *   metaConfiguredUsd?: number,
 *   googleConfiguredUsd?: number,
 *   linkedinConfiguredUsd?: number,
 *   linkedinEnabled?: boolean,
 *   fundingMode?: 'net20' | 'owner_funded',
 *   externalDailyBudgetUsd?: number,
 *   explicitPause?: boolean,
 *   hardCeilingUsd?: number,
 * }} input
 */
function computeGuardrail({
  netUsd = 0,
  weeklyNetUsd = 0,
  metaConfiguredUsd = 5,
  googleConfiguredUsd = 5,
  linkedinConfiguredUsd = 0,
  linkedinEnabled = false,
  fundingMode = 'net20',
  externalDailyBudgetUsd = 0,
  explicitPause = false,
  hardCeilingUsd = HARD_CEILING_USD,
} = {}) {
  const mode = normalizeFundingMode(fundingMode);
  const dailyCap = percent20(netUsd);
  const weeklyCap = percent20(weeklyNetUsd);
  const guardrailCap = Math.min(dailyCap, weeklyCap);
  const hardCeiling = Math.max(0, Number(hardCeilingUsd) || 0);
  const external =
    externalDailyBudgetUsd === undefined || externalDailyBudgetUsd === null
      ? 0
      : Math.max(0, Number(externalDailyBudgetUsd) || 0);

  let ceiling = 0;
  if (mode === 'owner_funded') {
    ceiling = Math.min(external, hardCeiling);
  } else {
    ceiling = Math.min(hardCeiling, guardrailCap);
  }
  const paused = explicitPause === true || ceiling <= 0;

  const linkedinActive =
    mode === 'owner_funded' || linkedinEnabled === true || Number(linkedinConfiguredUsd) > 0;

  let googleEffective = 0;
  let metaEffective = 0;
  let linkedinEffective = 0;
  if (!paused && ceiling > 0) {
    const split = linkedinActive
      ? computeThreeChannelSplit(ceiling)
      : computeChannelSplit(ceiling, TWO_CHANNEL_SHARES.google);
    googleEffective = split.googleEffective;
    metaEffective = split.metaEffective;
    linkedinEffective = split.linkedinEffective || 0;
  }

  return {
    fundingMode: mode,
    externalDailyBudgetUsd: external,
    netUsd: Number(netUsd) || 0,
    dailyCap,
    weeklyCap,
    guardrailCap,
    ceiling,
    metaEffective,
    googleEffective,
    linkedinEffective,
    totalEffective: metaEffective + googleEffective + linkedinEffective,
    paused,
    explicitPause: explicitPause === true,
    linkedinEnabled: linkedinActive,
    hardCeilingUsd: hardCeiling,
  };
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
  FUNDING_MODES,
  TWO_CHANNEL_SHARES,
  THREE_CHANNEL_SHARES,
  floorUsd,
  percent20,
  normalizeFundingMode,
  computeNetEarnings,
  computeChannelSplit,
  computeThreeChannelSplit,
  computeGuardrail,
  computeKillRules,
};

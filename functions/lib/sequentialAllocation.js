/**
 * Unified sequential multi-platform advertising allocator.
 *
 * Platforms: Microsoft Bing Ads, Meta (Facebook + Instagram), Pinterest Ads.
 * Google Ads is excluded and must remain paused/untouched.
 *
 * Rules:
 * - One combined daily target of CA$2.00 across ALL platforms.
 * - Combined monthly ceiling of CA$61.00.
 * - Exactly one platform may receive an active daily allocation at a time
 *   (sequential activation, never three independent CA$2 budgets).
 * - Funding for Bing/Pinterest comes only from the shared 20% verified net
 *   revenue allowance. Meta keeps its separate owner-funded CA$10 startup
 *   authorization; that deposit cannot be transferred to other platforms.
 * - Verified Stripe purchase performance may change which eligible platform
 *   receives the single allocation, but never raises the combined limits.
 * - Impressions/clicks/engagement never increase spend.
 * - Simulation/recommendation only; activation still requires every platform
 *   eligibility gate, explicit owner approval and safety release.
 */
'use strict';

const { round2, convertUsdToCad, convertCadToUsd } = require('./adsGuardrail');

const PLATFORM_IDS = Object.freeze(['bing_ads', 'meta_ads', 'pinterest_ads']);
const PLATFORM_CHANNEL = Object.freeze({
  bing_ads: 'bing',
  meta_ads: 'meta',
  pinterest_ads: 'pinterest',
});
const CHANNEL_PLATFORM = Object.freeze({
  bing: 'bing_ads',
  meta: 'meta_ads',
  pinterest: 'pinterest_ads',
});
const PLATFORM_PRIORITY = Object.freeze(['bing_ads', 'meta_ads', 'pinterest_ads']);
const COMBINED_DAILY_TARGET_CAD = 2;
const COMBINED_MONTHLY_CEILING_CAD = 61;
const EXCLUDED_PLATFORMS = Object.freeze(['google_ads']);

function positive(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function finiteOrNull(value) {
  const n = Number(value);
  return value !== null && value !== undefined && Number.isFinite(n) ? n : null;
}

function normalizedPerformance(platform, metrics) {
  const m = metrics && typeof metrics === 'object' ? metrics : {};
  const purchases = Math.max(0, Number(m.purchases) || 0);
  const confirmedNetRevenueUsd = Math.max(
    0,
    Number(m.netRevenueBeforeAdsUsd ?? m.netRevenueUsd) || 0
  );
  const spendUsd = Math.max(0, Number(m.spendingUsd ?? m.spendUsd) || 0);
  const roasFromInput = finiteOrNull(m.roas);
  const roas =
    roasFromInput !== null && purchases > 0 && spendUsd > 0
      ? roasFromInput
      : spendUsd > 0 && purchases > 0
        ? round2(confirmedNetRevenueUsd / spendUsd)
        : null;
  const cpa =
    finiteOrNull(m.cpaUsd) !== null && purchases > 0 && spendUsd > 0
      ? finiteOrNull(m.cpaUsd)
      : purchases > 0 && spendUsd > 0
        ? round2(spendUsd / purchases)
        : null;
  return {
    platform,
    channel: PLATFORM_CHANNEL[platform] || platform,
    verifiedPurchases: purchases,
    confirmedNetRevenueUsd: round2(confirmedNetRevenueUsd),
    verifiedSpendUsd: round2(spendUsd),
    cpaUsd: cpa,
    roas,
    hasVerifiedPerformance: purchases > 0 && spendUsd > 0,
  };
}

/**
 * Choose the single platform that should receive today's allocation.
 * A platform must be eligible+funded to be selected. Among funded candidates
 * with verified paid performance, the strongest ROAS (tie: lowest CPA, then
 * priority order) is selected. Otherwise priority order is used. Never selects
 * more than one platform and never selects Google Ads.
 */
function selectSequentialPlatform({ platforms = [], performanceByPlatform = {} } = {}) {
  const byId = new Map();
  for (const raw of Array.isArray(platforms) ? platforms : []) {
    if (!raw || typeof raw !== 'object') continue;
    const id = String(raw.id || raw.platform || '');
    if (!PLATFORM_IDS.includes(id)) continue;
    const perf = normalizedPerformance(id, performanceByPlatform[PLATFORM_CHANNEL[id]]);
    const fundingAvailableCad = Math.max(0, Number(raw.fundingAvailableCad) || 0);
    const eligible = raw.eligible === true && fundingAvailableCad > 0;
    byId.set(id, {
      id,
      channel: PLATFORM_CHANNEL[id],
      priority: PLATFORM_PRIORITY.indexOf(id) + 1,
      eligible,
      fundingAvailableCad: round2(fundingAvailableCad),
      minimumDailyBudgetCad: Math.max(0, Number(raw.minimumDailyBudgetCad) || 0),
      performance: perf,
    });
  }
  const candidates = PLATFORM_PRIORITY.map((id) => byId.get(id)).filter(Boolean);
  const fundedEligible = candidates.filter((c) => c.eligible);
  const withPerformance = fundedEligible.filter((c) => c.performance.hasVerifiedPerformance);
  let selected = null;
  if (withPerformance.length > 0) {
    selected = withPerformance.slice().sort((a, b) => {
      const roasDiff = (b.performance.roas || 0) - (a.performance.roas || 0);
      if (Math.abs(roasDiff) > 1e-9) return roasDiff;
      const cpaA = a.performance.cpaUsd ?? Infinity;
      const cpaB = b.performance.cpaUsd ?? Infinity;
      if (cpaA !== cpaB) return cpaA - cpaB;
      return a.priority - b.priority;
    })[0];
  } else if (fundedEligible.length > 0) {
    selected = fundedEligible.slice().sort((a, b) => a.priority - b.priority)[0];
  }
  return {
    selectedPlatformId: selected ? selected.id : null,
    selectionBasis: !selected
      ? 'no_eligible_funded_platform'
      : withPerformance.length > 0
        ? 'verified_purchase_performance'
        : 'priority_order',
    candidates,
    excludedPlatforms: [...EXCLUDED_PLATFORMS],
  };
}

/**
 * Compute the full sequential allocation plan. Never exceeds CA$2/day or
 * CA$61/month and never allocates to more than one platform.
 */
function evaluateSequentialAllocation({
  platforms = [],
  performanceByPlatform = {},
  net20AvailableUsd = 0,
  fxUsdCad = 0,
  monthlySpendCad = 0,
  metaStartupAuthorization = null,
  currentPlatformId = null,
} = {}) {
  const fxRate = positive(fxUsdCad);
  const fxOk = fxRate > 0;
  const net20AvailableCad = fxOk
    ? round2(convertUsdToCad(Math.max(0, Number(net20AvailableUsd) || 0), fxRate))
    : 0;
  const monthSpendCad = Math.max(0, Number(monthlySpendCad) || 0);
  const remainingMonthlyCad = round2(Math.max(0, COMBINED_MONTHLY_CEILING_CAD - monthSpendCad));
  const dailyTargetCad = round2(Math.min(COMBINED_DAILY_TARGET_CAD, remainingMonthlyCad));

  const startup =
    metaStartupAuthorization && typeof metaStartupAuthorization === 'object'
      ? metaStartupAuthorization
      : {};
  const metaStartupAvailableCad =
    startup.active === true && startup.ownerApproved === true
      ? Math.max(0, Number(startup.availableCad) || 0)
      : 0;
  const metaStartupRemainingLifetimeCad = Math.max(
    0,
    Number(startup.remainingLifetimeCad ?? metaStartupAvailableCad) || 0
  );

  const platformInputs = (Array.isArray(platforms) ? platforms : []).map((raw) => {
    const id = String((raw && (raw.id || raw.platform)) || '');
    let fundingAvailableCad = 0;
    let fundingSource = 'NONE';
    if (id === 'meta_ads') {
      // Only the separate, owner-funded Meta startup authorization can fund
      // Meta here. It is never transferable to Microsoft or Pinterest.
      fundingAvailableCad = Math.min(metaStartupAvailableCad, metaStartupRemainingLifetimeCad);
      fundingSource = fundingAvailableCad > 0 ? 'META_STARTUP_OWNER_FUNDED' : 'NONE';
    } else if (id === 'bing_ads' || id === 'pinterest_ads') {
      fundingAvailableCad = net20AvailableCad;
      fundingSource = fundingAvailableCad > 0 ? 'NET20_REVENUE' : 'NONE';
    }
    return {
      ...raw,
      id,
      fundingAvailableCad: round2(fundingAvailableCad),
      fundingSource,
    };
  });

  const rawSelection = selectSequentialPlatform({
    platforms: platformInputs,
    performanceByPlatform,
  });
  const monthlyCeilingExhausted = dailyTargetCad <= 0;
  const selection = {
    ...rawSelection,
    selectedPlatformId: monthlyCeilingExhausted ? null : rawSelection.selectedPlatformId,
    selectionBasis: monthlyCeilingExhausted
      ? 'monthly_ceiling_exhausted'
      : rawSelection.selectionBasis,
  };

  const allocations = {};
  for (const id of PLATFORM_IDS) {
    const input = platformInputs.find((p) => p.id === id) || { id };
    const candidate = rawSelection.candidates.find((c) => c.id === id) || null;
    const eligible = Boolean(candidate && candidate.eligible);
    let authorizedDailyCad = 0;
    let reason = 'not_selected_sequential_single_platform';
    if (monthlyCeilingExhausted) {
      reason = 'monthly_ceiling_exhausted';
    } else if (!eligible) {
      reason = 'not_eligible_or_unfunded';
    } else if (selection.selectedPlatformId !== id) {
      reason = 'deferred_until_selected_platform_exhausted_or_paused';
    } else if (input.minimumDailyBudgetCad > 0 && dailyTargetCad < input.minimumDailyBudgetCad) {
      reason = 'below_platform_minimum_daily_budget_within_combined_target';
    } else {
      authorizedDailyCad = round2(Math.min(dailyTargetCad, candidate.fundingAvailableCad));
      // Meta startup lifetime authorization is a hard lifetime cap as well.
      if (id === 'meta_ads') {
        authorizedDailyCad = round2(Math.min(authorizedDailyCad, metaStartupRemainingLifetimeCad));
      }
      reason = authorizedDailyCad > 0 ? 'selected_sequential_allocation' : 'zero_funding';
    }
    const perf = candidate
      ? candidate.performance
      : normalizedPerformance(id, performanceByPlatform[PLATFORM_CHANNEL[id]]);
    allocations[id] = {
      platform: id,
      channel: PLATFORM_CHANNEL[id],
      priority: PLATFORM_PRIORITY.indexOf(id) + 1,
      eligible,
      fundingSource: input.fundingSource || 'NONE',
      fundingAvailableCad: round2(input.fundingAvailableCad || 0),
      authorizedDailyCad,
      reason,
      performance: {
        verifiedPurchases: perf.verifiedPurchases,
        confirmedNetRevenueUsd: perf.confirmedNetRevenueUsd,
        verifiedSpendUsd: perf.verifiedSpendUsd,
        cpaUsd: perf.cpaUsd,
        roas: perf.roas,
        hasVerifiedPerformance: perf.hasVerifiedPerformance,
      },
    };
  }

  const totalAuthorizedDailyCad = round2(
    Object.values(allocations).reduce((sum, a) => sum + a.authorizedDailyCad, 0)
  );
  const activePlatforms = Object.values(allocations)
    .filter((a) => a.authorizedDailyCad > 0)
    .map((a) => a.platform);
  const orderedPerformance = Object.values(allocations)
    .filter((a) => a.eligible)
    .map((a) => ({
      platform: a.platform,
      verifiedPurchases: a.performance.verifiedPurchases,
      cpaUsd: a.performance.cpaUsd,
      roas: a.performance.roas,
      verifiedSpendUsd: a.performance.verifiedSpendUsd,
    }))
    .sort((a, b) => {
      const roasDiff = (b.roas || 0) - (a.roas || 0);
      if (Math.abs(roasDiff) > 1e-9) return roasDiff;
      return (a.cpaUsd ?? Infinity) - (b.cpaUsd ?? Infinity);
    });

  const recommendations = [];
  if (!activePlatforms.length) {
    recommendations.push({
      type: 'NO_ACTIVE_ALLOCATION',
      platform: null,
      action: 'keep_all_paused',
      reason: 'No platform currently satisfies eligibility, verification and funding requirements.',
    });
  } else {
    recommendations.push({
      type: 'SEQUENTIAL_SINGLE_PLATFORM',
      platform: activePlatforms[0],
      action: 'maintain_single_platform_within_combined_limits',
      reason:
        selection.selectionBasis === 'verified_purchase_performance'
          ? 'Selected from eligible funded platforms by strongest verified Stripe purchase performance.'
          : 'Selected by configured platform priority among eligible funded platforms.',
    });
  }
  if (currentPlatformId && activePlatforms.length && activePlatforms[0] !== currentPlatformId) {
    recommendations.push({
      type: 'SEQUENTIAL_SWITCH_RECOMMENDED',
      fromPlatform: currentPlatformId,
      toPlatform: activePlatforms[0],
      action: 'pause_current_only_after_explicit_transition_checks_then_select_next',
      reason: 'Only one platform may run at a time; combined limits remain unchanged.',
    });
  }
  recommendations.push({
    type: 'NO_BUDGET_INCREASE',
    action: 'do_not_increase_combined_limit_from_platform_recommendation',
    reason: 'Platform recommendations never raise the CA$2/day or CA$61/month combined limits.',
  });

  return {
    strategy: 'sequential_single_platform',
    currencies: { reporting: 'USD', spending: 'CAD' },
    combinedDailyTargetCad: COMBINED_DAILY_TARGET_CAD,
    combinedMonthlyCeilingCad: COMBINED_MONTHLY_CEILING_CAD,
    monthlySpendCad: round2(monthSpendCad),
    remainingMonthlyCeilingCad: remainingMonthlyCad,
    eligibleDailyTargetCad: dailyTargetCad,
    net20AvailableUsd: round2(Math.max(0, Number(net20AvailableUsd) || 0)),
    net20AvailableCad,
    fxUsdCad: fxOk ? fxRate : null,
    metaStartupAvailableCad: round2(metaStartupAvailableCad),
    metaStartupRemainingLifetimeCad: round2(metaStartupRemainingLifetimeCad),
    metaStartupTransferable: false,
    excludedPlatforms: [...EXCLUDED_PLATFORMS],
    googleAdsPausedUntouched: true,
    priorityOrder: [...PLATFORM_PRIORITY],
    selectedPlatformId: selection.selectedPlatformId,
    selectionBasis: selection.selectionBasis,
    allocations,
    activePlatforms,
    totalAuthorizedDailyCad,
    totalAuthorizedMonthlyCad: round2(dailyTargetCad > 0 ? remainingMonthlyCad : 0),
    performanceComparison: orderedPerformance,
    recommendations,
    constraints: {
      singleActivePlatformOnly: activePlatforms.length <= 1,
      combinedDailyCapEnforced: totalAuthorizedDailyCad <= COMBINED_DAILY_TARGET_CAD + 1e-9,
      combinedMonthlyCapEnforced: remainingMonthlyCad <= COMBINED_MONTHLY_CEILING_CAD + 1e-9,
      googleExcluded: true,
      metaFundsTransferable: false,
      additionalPersonalFundingAllowed: false,
      autoRecharge: false,
      autoRenew: false,
      engagementSpendIncreaseAllowed: false,
    },
    requiresOwnerApprovalForActivation: true,
    activated: false,
    simulationOnly: true,
    generatedAt: new Date().toISOString(),
  };
}

module.exports = {
  PLATFORM_IDS,
  PLATFORM_CHANNEL,
  CHANNEL_PLATFORM,
  PLATFORM_PRIORITY,
  COMBINED_DAILY_TARGET_CAD,
  COMBINED_MONTHLY_CEILING_CAD,
  EXCLUDED_PLATFORMS,
  normalizePerformance: normalizedPerformance,
  selectSequentialPlatform,
  evaluateSequentialAllocation,
};

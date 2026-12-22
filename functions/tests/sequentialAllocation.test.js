'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PLATFORM_PRIORITY,
  COMBINED_DAILY_TARGET_CAD,
  COMBINED_MONTHLY_CEILING_CAD,
  evaluateSequentialAllocation,
  selectSequentialPlatform,
} = require('../lib/sequentialAllocation');

function platform(id, overrides = {}) {
  return { id, eligible: true, minimumDailyBudgetCad: 0, ...overrides };
}

const META_STARTUP = {
  active: true,
  ownerApproved: true,
  availableCad: 10,
  remainingLifetimeCad: 10,
};

test('sequential engine priority order and exclusion of Google Ads', () => {
  assert.deepEqual([...PLATFORM_PRIORITY], ['bing_ads', 'meta_ads', 'pinterest_ads']);
  assert.equal(COMBINED_DAILY_TARGET_CAD, 2);
  assert.equal(COMBINED_MONTHLY_CEILING_CAD, 61);

  const plan = evaluateSequentialAllocation({
    platforms: [
      platform('google_ads', { fundingAvailableCad: 100 }),
      platform('bing_ads', { fundingAvailableCad: 10 }),
      platform('meta_ads', { fundingAvailableCad: 10 }),
      platform('pinterest_ads', { fundingAvailableCad: 10 }),
    ],
    net20AvailableUsd: 20,
    metaStartupAuthorization: META_STARTUP,
    fxUsdCad: 1.4,
  });
  assert.equal(plan.googleAdsPausedUntouched, true);
  assert.ok(plan.excludedPlatforms.includes('google_ads'));
  assert.equal(plan.allocations.google_ads, undefined);
  assert.equal(plan.selectedPlatformId, 'bing_ads');
  assert.equal(plan.allocations.bing_ads.authorizedDailyCad, 2);
  assert.equal(plan.allocations.bing_ads.fundingSource, 'NET20_REVENUE');
  assert.equal(plan.allocations.meta_ads.authorizedDailyCad, 0);
  assert.equal(plan.allocations.pinterest_ads.authorizedDailyCad, 0);
  assert.deepEqual(plan.activePlatforms, ['bing_ads']);
  assert.equal(plan.totalAuthorizedDailyCad, 2);
  assert.equal(plan.constraints.singleActivePlatformOnly, true);
  assert.equal(plan.constraints.combinedDailyCapEnforced, true);
  assert.equal(plan.constraints.metaFundsTransferable, false);
});

test('Meta startup deposit is never transferable to Bing or Pinterest', () => {
  const plan = evaluateSequentialAllocation({
    platforms: [platform('bing_ads'), platform('meta_ads'), platform('pinterest_ads')],
    net20AvailableUsd: 0,
    metaStartupAuthorization: META_STARTUP,
    fxUsdCad: 1.4,
  });
  assert.equal(plan.net20AvailableCad, 0);
  assert.equal(plan.selectedPlatformId, 'meta_ads');
  assert.equal(plan.allocations.meta_ads.authorizedDailyCad, 2);
  assert.equal(plan.allocations.meta_ads.fundingSource, 'META_STARTUP_OWNER_FUNDED');
  assert.equal(plan.allocations.bing_ads.authorizedDailyCad, 0);
  assert.equal(plan.allocations.bing_ads.fundingAvailableCad, 0);
  assert.equal(plan.allocations.pinterest_ads.authorizedDailyCad, 0);
  assert.equal(plan.allocations.pinterest_ads.fundingAvailableCad, 0);
});

test('Meta startup requires active + explicit owner approval before allocator can select it', () => {
  const pending = evaluateSequentialAllocation({
    platforms: [platform('meta_ads')],
    net20AvailableUsd: 0,
    metaStartupAuthorization: {
      active: false,
      ownerApproved: false,
      availableCad: 0,
      remainingLifetimeCad: 10,
    },
    fxUsdCad: 1.4,
  });
  assert.equal(pending.selectedPlatformId, null);
  assert.equal(pending.allocations.meta_ads.authorizedDailyCad, 0);
  assert.ok(pending.recommendations.some((r) => r.type === 'NO_ACTIVE_ALLOCATION'));
});

test('verified Stripe purchase performance selects strongest funded platform, still single-platform and capped', () => {
  // All three must be fundable for this comparison; Bing/Pinterest use net20
  // and Meta uses its separate startup balance.
  const plan = evaluateSequentialAllocation({
    platforms: [platform('bing_ads'), platform('meta_ads'), platform('pinterest_ads')],
    net20AvailableUsd: 20,
    metaStartupAuthorization: META_STARTUP,
    fxUsdCad: 1.4,
    performanceByPlatform: {
      bing: { purchases: 2, spendingUsd: 10, netRevenueBeforeAdsUsd: 20, roas: 2, cpaUsd: 5 },
      meta: { purchases: 1, spendingUsd: 4, netRevenueBeforeAdsUsd: 12, roas: 3, cpaUsd: 4 },
      pinterest: {
        purchases: 3,
        spendingUsd: 12,
        netRevenueBeforeAdsUsd: 18,
        roas: 1.5,
        cpaUsd: 4,
      },
    },
  });
  assert.equal(plan.selectionBasis, 'verified_purchase_performance');
  assert.equal(plan.selectedPlatformId, 'meta_ads');
  assert.equal(plan.allocations.meta_ads.authorizedDailyCad, 2);
  assert.equal(plan.allocations.bing_ads.authorizedDailyCad, 0);
  assert.equal(plan.allocations.pinterest_ads.authorizedDailyCad, 0);
  assert.equal(plan.totalAuthorizedDailyCad, 2);
  assert.equal(plan.constraints.combinedDailyCapEnforced, true);
  assert.equal(
    plan.recommendations.some((r) => r.type === 'NO_BUDGET_INCREASE'),
    true
  );
  assert.equal(plan.performanceComparison[0].platform, 'meta_ads');
});

test('impressions/clicks engagement metrics without verified purchases do not trigger performance selection', () => {
  const selection = selectSequentialPlatform({
    platforms: [
      platform('bing_ads', { fundingAvailableCad: 10 }),
      platform('meta_ads', { fundingAvailableCad: 10 }),
    ],
    performanceByPlatform: {
      bing: { impressions: 100000, clicks: 5000, purchases: 0, spendingUsd: 0 },
      meta: {
        impressions: 100,
        clicks: 5,
        purchases: 1,
        spendingUsd: 2,
        netRevenueBeforeAdsUsd: 6,
      },
    },
  });
  assert.equal(selection.selectedPlatformId, 'meta_ads');
  assert.equal(selection.selectionBasis, 'verified_purchase_performance');
});

test('monthly ceiling CA$61 and remaining monthly balance strictly cap daily allocation', () => {
  const nearCap = evaluateSequentialAllocation({
    platforms: [platform('bing_ads')],
    net20AvailableUsd: 50,
    fxUsdCad: 1.4,
    monthlySpendCad: 60.25,
  });
  assert.equal(nearCap.remainingMonthlyCeilingCad, 0.75);
  assert.equal(nearCap.eligibleDailyTargetCad, 0.75);
  assert.equal(nearCap.allocations.bing_ads.authorizedDailyCad, 0.75);
  assert.equal(nearCap.totalAuthorizedDailyCad, 0.75);

  const exhausted = evaluateSequentialAllocation({
    platforms: [platform('bing_ads')],
    net20AvailableUsd: 50,
    fxUsdCad: 1.4,
    monthlySpendCad: 61,
  });
  assert.equal(exhausted.remainingMonthlyCeilingCad, 0);
  assert.equal(exhausted.eligibleDailyTargetCad, 0);
  assert.equal(exhausted.selectedPlatformId, null);
  assert.equal(exhausted.totalAuthorizedDailyCad, 0);
});

test('allocator never exceeds available funding and respects minimum daily budget', () => {
  // CA$2 daily target is below a CA$5 minimum -> allocation zero, platform not activated.
  const belowMin = evaluateSequentialAllocation({
    platforms: [platform('meta_ads', { minimumDailyBudgetCad: 5 })],
    net20AvailableUsd: 0,
    metaStartupAuthorization: META_STARTUP,
    fxUsdCad: 1.4,
  });
  assert.equal(belowMin.allocations.meta_ads.authorizedDailyCad, 0);
  assert.equal(
    belowMin.allocations.meta_ads.reason,
    'below_platform_minimum_daily_budget_within_combined_target'
  );

  // Only CA$1 remaining lifetime available -> daily allocation capped at CA$1.
  const lowFunding = evaluateSequentialAllocation({
    platforms: [platform('meta_ads')],
    net20AvailableUsd: 0,
    metaStartupAuthorization: { ...META_STARTUP, availableCad: 1, remainingLifetimeCad: 1 },
    fxUsdCad: 1.4,
  });
  assert.equal(lowFunding.allocations.meta_ads.authorizedDailyCad, 1);
});

test('zero or negative net20 revenue yields zero revenue-funded allocation', () => {
  const plan = evaluateSequentialAllocation({
    platforms: [platform('bing_ads'), platform('pinterest_ads')],
    net20AvailableUsd: 0,
    fxUsdCad: 1.4,
  });
  assert.equal(plan.totalAuthorizedDailyCad, 0);
  assert.equal(plan.allocations.bing_ads.authorizedDailyCad, 0);
  assert.equal(plan.allocations.pinterest_ads.authorizedDailyCad, 0);
  assert.equal(plan.selectedPlatformId, null);
  assert.equal(plan.constraints.singleActivePlatformOnly, true);
});

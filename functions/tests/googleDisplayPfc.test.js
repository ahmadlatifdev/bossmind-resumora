'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  GOOGLE_DISPLAY_PFC,
  calculateAffordableTargetCpa,
  assessGoogleDisplayPfcEligibility,
} = require('../lib/googleDisplayPfc');

const PERFECT_INPUT = {
  conversionHistory: {
    verifiedWithGoogle: true,
    last30DaysConversions: 150,
    within7DaysRatio: 0.95,
    maxConversionDelayDays: 5,
  },
  accountEligibility: {
    verifiedWithGoogle: true,
    eligible: true,
    payForConversionsBillingAvailable: true,
  },
  campaign: {
    type: 'DISPLAY',
    biddingStrategy: 'TARGET_CPA',
    payForConversions: true,
    billingMode: 'PAY_FOR_CONVERSIONS',
    sharedBudget: false,
    portfolioBidStrategy: false,
  },
  conversionAction: {
    name: 'Resumora Purchase',
    category: 'PURCHASE',
    includeInConversions: true,
    storeVisitsIncluded: false,
    storeVisitsExcluded: true,
    eligible: true,
    verifiedWithGoogle: true,
  },
  financials: {
    verifiedNetRevenueUsd: 500,
    purchases: 10,
    availableAdvertisingFundsUsd: 20,
    maxCpaShare: 0.3,
  },
  targetCpaUsd: 12,
  fxUsdCad: 1.4,
  safetyHoldActive: false,
  fundingConfirmed: true,
  ownerApproved: true,
  campaignApproved: true,
  existingCampaignOwnerPaused: true,
};

test('official Pay for Conversions requirements are encoded and never substituted with ordinary Target CPA', () => {
  assert.equal(GOOGLE_DISPLAY_PFC.billingMode, 'PAY_FOR_CONVERSIONS');
  assert.equal(GOOGLE_DISPLAY_PFC.minConversionsLast30DaysExclusive, 100);
  assert.equal(GOOGLE_DISPLAY_PFC.minWithin7DaysRatio, 0.9);
  assert.equal(GOOGLE_DISPLAY_PFC.maxConversionDelayDays, 7);
  assert.equal(GOOGLE_DISPLAY_PFC.maxTargetCpaUsdExclusive, 200);
  assert.equal(GOOGLE_DISPLAY_PFC.sharedBudgetSupported, false);
  assert.equal(GOOGLE_DISPLAY_PFC.portfolioBidStrategySupported, false);
  assert.equal(GOOGLE_DISPLAY_PFC.qualifyingConversionCategory, 'PURCHASE');
  const result = assessGoogleDisplayPfcEligibility(PERFECT_INPUT);
  assert.equal(result.genuinePayForConversionsOnly, true);
  assert.equal(result.ordinaryTargetCpaSubstitutionAllowed, false);
  assert.equal(result.unapprovedConversionActionsCharged, false);
  assert.equal(result.billingMode, 'PAY_FOR_CONVERSIONS');
  assert.equal(result.existingCampaign.name, 'Power Resume Builder');
  assert.equal(result.existingCampaign.ownerPausedPreserved, true);
  assert.equal(result.existingCampaign.autoReactivateAllowed, false);
});

test('eligible only when every official requirement, funding, safety and approval pass', () => {
  const ok = assessGoogleDisplayPfcEligibility(PERFECT_INPUT);
  assert.equal(ok.eligible, true, ok.reasons.join(','));
  assert.equal(ok.readyToActivate, true);
  assert.equal(ok.disabled, false);
  assert.equal(ok.targetCpaUsd, 12);

  const hold = assessGoogleDisplayPfcEligibility({ ...PERFECT_INPUT, safetyHoldActive: true });
  assert.equal(hold.eligible, false);
  assert.ok(hold.reasons.includes('SETUP_SAFETY_HOLD'));
  assert.equal(hold.readyToActivate, false);
  assert.equal(hold.disabled, true);

  const noApproval = assessGoogleDisplayPfcEligibility({
    ...PERFECT_INPUT,
    ownerApproved: false,
    campaignApproved: false,
  });
  assert.equal(noApproval.eligible, false);
  assert.ok(noApproval.reasons.includes('owner_approval_required'));
  assert.ok(noApproval.reasons.includes('campaign_approval_required'));
});

test('rejects insufficient conversion volume/timing, >$200 CPA, shared budget, portfolio strategy, Store visits, ordinary tCPA', () => {
  const lowVolume = assessGoogleDisplayPfcEligibility({
    ...PERFECT_INPUT,
    conversionHistory: { ...PERFECT_INPUT.conversionHistory, last30DaysConversions: 100 },
  });
  assert.ok(lowVolume.reasons.includes('conversion_volume_below_100_last_30_days'));

  const slow = assessGoogleDisplayPfcEligibility({
    ...PERFECT_INPUT,
    conversionHistory: {
      ...PERFECT_INPUT.conversionHistory,
      within7DaysRatio: 0.89,
      maxConversionDelayDays: 8,
    },
  });
  assert.ok(slow.reasons.includes('under_90_percent_within_7_days'));
  assert.ok(slow.reasons.includes('conversion_delay_over_7_days'));

  const highCpa = assessGoogleDisplayPfcEligibility({ ...PERFECT_INPUT, targetCpaUsd: 200 });
  assert.ok(highCpa.reasons.includes('target_cpa_must_be_below_200_usd'));

  const unaffordable = assessGoogleDisplayPfcEligibility({ ...PERFECT_INPUT, targetCpaUsd: 50 });
  assert.ok(unaffordable.reasons.includes('target_cpa_exceeds_affordable_target_from_net_revenue'));

  const wrongBilling = assessGoogleDisplayPfcEligibility({
    ...PERFECT_INPUT,
    campaign: { ...PERFECT_INPUT.campaign, payForConversions: false, billingMode: 'CLICKS' },
  });
  assert.ok(wrongBilling.reasons.includes('pay_for_conversions_billing_not_selected'));
  assert.equal(wrongBilling.eligible, false);

  const restrictions = assessGoogleDisplayPfcEligibility({
    ...PERFECT_INPUT,
    campaign: { ...PERFECT_INPUT.campaign, sharedBudget: true, portfolioBidStrategy: true },
    conversionAction: { ...PERFECT_INPUT.conversionAction, storeVisitsIncluded: true },
    accountEligibility: {
      verifiedWithGoogle: true,
      eligible: true,
      payForConversionsBillingAvailable: false,
    },
  });
  assert.ok(restrictions.reasons.includes('shared_budget_not_supported'));
  assert.ok(restrictions.reasons.includes('portfolio_bid_strategy_not_supported'));
  assert.ok(restrictions.reasons.includes('store_visits_must_be_excluded'));
  assert.ok(restrictions.reasons.includes('pay_for_conversions_billing_unavailable_or_unverified'));
});

test('unverified live Google account stays disabled with explicit blockers', () => {
  const live = assessGoogleDisplayPfcEligibility({
    conversionHistory: { verifiedWithGoogle: false },
    accountEligibility: {
      verifiedWithGoogle: false,
      eligible: false,
      payForConversionsBillingAvailable: false,
    },
    campaign: {
      type: 'DISPLAY',
      biddingStrategy: 'TARGET_CPA',
      payForConversions: false,
      sharedBudget: false,
      portfolioBidStrategy: false,
    },
    conversionAction: { category: 'PURCHASE', verifiedWithGoogle: false },
    financials: { verifiedNetRevenueUsd: 0, purchases: 0, availableAdvertisingFundsUsd: 0 },
    fxUsdCad: 1.4,
    safetyHoldActive: true,
    fundingConfirmed: false,
    ownerApproved: false,
    campaignApproved: false,
    existingCampaignOwnerPaused: true,
  });
  assert.equal(live.eligible, false);
  assert.equal(live.disabled, true);
  assert.equal(live.status, 'DISABLED_PENDING_ELIGIBILITY');
  assert.ok(live.reasons.includes('conversion_history_unverified'));
  assert.ok(live.reasons.includes('account_eligibility_unverified_with_google'));
  assert.ok(live.reasons.includes('SETUP_SAFETY_HOLD'));
  assert.ok(live.reasons.includes('funding_unconfirmed'));
});

test('affordable Target CPA uses actual verified net revenue and profitability', () => {
  const ok = calculateAffordableTargetCpa({
    verifiedNetRevenueUsd: 500,
    purchases: 10,
    availableAdvertisingFundsUsd: 20,
    maxCpaShare: 0.3,
    fxUsdCad: 1.4,
  });
  assert.equal(ok.averageNetRevenuePerPurchaseUsd, 50);
  assert.equal(ok.affordableTargetCpaUsd, 15);
  assert.equal(ok.affordableTargetCpaCad, 21);
  assert.equal(ok.affordable, true);
  assert.equal(ok.affordableTargetCpaUsd < 200, true);

  const noRevenue = calculateAffordableTargetCpa({
    verifiedNetRevenueUsd: 0,
    purchases: 0,
    availableAdvertisingFundsUsd: 20,
  });
  assert.equal(noRevenue.affordableTargetCpaUsd, 0);
  assert.equal(noRevenue.affordable, false);
  assert.equal(noRevenue.reason, 'insufficient_verified_net_revenue');

  const noFund = calculateAffordableTargetCpa({
    verifiedNetRevenueUsd: 500,
    purchases: 10,
    availableAdvertisingFundsUsd: 0,
  });
  assert.equal(noFund.affordableTargetCpaUsd, 0);
  assert.equal(noFund.reason, 'no_available_advertising_fund');
});

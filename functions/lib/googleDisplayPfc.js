/**
 * Google Display Pay for Conversions (genuine PFC) readiness assessment.
 * Official eligibility checked: >100 conversions in last 30 days, 90% within
 * <7 days, conversion delay <=7 days, Target CPA <US$200, Display campaign,
 * Target CPA bidding with Pay for Conversions billing (never ordinary tCPA),
 * no shared budget/portfolio bid strategy, no Store visits conversion, and
 * direct Google account eligibility + billing availability verified.
 *
 * Always disabled until every verification, funding, financial protection and
 * campaign approval passes. Preserves Power Resume Builder manual pause and
 * Google Ads account 975-348-9156.
 */
'use strict';

const { PRICES, round2, convertUsdToCad } = require('./adsGuardrail');

const GOOGLE_DISPLAY_PFC = Object.freeze({
  accountId: '9753489156',
  existingCampaignName: 'Power Resume Builder',
  campaignType: 'DISPLAY',
  biddingStrategy: 'TARGET_CPA',
  billingMode: 'PAY_FOR_CONVERSIONS',
  minConversionsLast30DaysExclusive: 100,
  minWithin7DaysRatio: 0.9,
  maxConversionDelayDays: 7,
  maxTargetCpaUsdExclusive: 200,
  sharedBudgetSupported: false,
  portfolioBidStrategySupported: false,
  qualifyingConversionName: 'Resumora Purchase',
  qualifyingConversionCategory: 'PURCHASE',
  storeVisitsExcluded: true,
  officialDocs: [
    'https://support.google.com/google-ads/answer/7528254',
    'https://developers.google.com/google-ads/api/docs/release-notes',
  ],
  notes: [
    'Pay for conversions works only with Target CPA bidding in Display campaigns and is billed on conversions at Target CPA.',
    'Pay for conversions does not work with shared budgets; portfolio bid strategies are not supported.',
    'Target CPA must be below $200 USD equivalent; account must have >100 conversions in last 30 days and 90% within <7 days.',
    'Eligibility can be ineligible for undisclosed reasons and can change daily; direct Google confirmation is required.',
    'Pay-for-conversions daily spend may exceed average daily budget by more than 2x; require strict monthly/lifetime financial controls.',
    'Never substitute ordinary Target CPA pay-for-clicks as Pay for Conversions.',
  ],
});

function calculateAffordableTargetCpa({
  verifiedNetRevenueUsd = 0,
  purchases = 0,
  availableAdvertisingFundsUsd = 0,
  maxCpaShare = 0.3,
  fxUsdCad = 0,
  maxAllowedUsd = GOOGLE_DISPLAY_PFC.maxTargetCpaUsdExclusive,
} = {}) {
  const net = Math.max(0, Number(verifiedNetRevenueUsd) || 0);
  const buys = Math.max(0, Math.floor(Number(purchases) || 0));
  const available = Math.max(0, Number(availableAdvertisingFundsUsd) || 0);
  const rate = Number(fxUsdCad);
  const fxOk = Number.isFinite(rate) && rate > 0;
  const base = {
    currency: 'USD',
    reportingCurrency: 'CAD',
    maxCpaShare: Number(maxCpaShare) || 0.3,
    payForConversionsMaxCpaUsdExclusive: maxAllowedUsd,
    minPlanPriceUsd: Math.min(...Object.values(PRICES)),
  };
  if (buys <= 0 || net <= 0) {
    return {
      ...base,
      affordableTargetCpaUsd: 0,
      affordableTargetCpaCad: fxOk ? 0 : null,
      averageNetRevenuePerPurchaseUsd: null,
      reason: 'insufficient_verified_net_revenue',
      affordable: false,
    };
  }
  if (available <= 0) {
    return {
      ...base,
      affordableTargetCpaUsd: 0,
      affordableTargetCpaCad: fxOk ? 0 : null,
      averageNetRevenuePerPurchaseUsd: round2(net / buys),
      reason: 'no_available_advertising_fund',
      affordable: false,
    };
  }
  const averageNetRevenuePerPurchaseUsd = round2(net / buys);
  const shareCap = averageNetRevenuePerPurchaseUsd * Math.max(0, Number(maxCpaShare) || 0);
  const maxBelowLimit = Math.max(0, Number(maxAllowedUsd) - 0.01);
  const affordableTargetCpaUsd = round2(Math.max(0, Math.min(shareCap, maxBelowLimit)));
  return {
    ...base,
    averageNetRevenuePerPurchaseUsd,
    affordableTargetCpaUsd,
    affordableTargetCpaCad: fxOk ? convertUsdToCad(affordableTargetCpaUsd, rate) : null,
    belowPayForConversionsLimit: affordableTargetCpaUsd < maxAllowedUsd,
    reason:
      affordableTargetCpaUsd > 0 ? 'calculated_from_verified_net_revenue' : 'zero_affordable_cpa',
    affordable: affordableTargetCpaUsd > 0,
  };
}

function assessGoogleDisplayPfcEligibility({
  conversionHistory = {},
  accountEligibility = {},
  campaign = {},
  conversionAction = {},
  financials = {},
  targetCpaUsd = null,
  fxUsdCad = 0,
  safetyHoldActive = false,
  fundingConfirmed = false,
  ownerApproved = false,
  campaignApproved = false,
  existingCampaignOwnerPaused = true,
} = {}) {
  const reasons = [];
  const history =
    conversionHistory && typeof conversionHistory === 'object' ? conversionHistory : {};
  const account =
    accountEligibility && typeof accountEligibility === 'object' ? accountEligibility : {};
  const camp = campaign && typeof campaign === 'object' ? campaign : {};
  const action = conversionAction && typeof conversionAction === 'object' ? conversionAction : {};
  const fin = financials && typeof financials === 'object' ? financials : {};

  const historyVerified = history.verifiedWithGoogle === true;
  const conversions = Number(history.last30DaysConversions);
  const in30dValid = historyVerified && Number.isFinite(conversions);
  if (!in30dValid) reasons.push('conversion_history_unverified');
  else if (conversions <= GOOGLE_DISPLAY_PFC.minConversionsLast30DaysExclusive) {
    reasons.push('conversion_volume_below_100_last_30_days');
  }
  const timingRatio = Number(history.within7DaysRatio);
  const timingValid = historyVerified && Number.isFinite(timingRatio);
  if (!timingValid) reasons.push('conversion_timing_unverified');
  else if (timingRatio < GOOGLE_DISPLAY_PFC.minWithin7DaysRatio) {
    reasons.push('under_90_percent_within_7_days');
  }
  const delay = Number(history.maxConversionDelayDays);
  const delayValid = historyVerified && Number.isFinite(delay);
  if (!delayValid) reasons.push('conversion_delay_unverified');
  else if (delay > GOOGLE_DISPLAY_PFC.maxConversionDelayDays) {
    reasons.push('conversion_delay_over_7_days');
  }

  if (account.verifiedWithGoogle !== true)
    reasons.push('account_eligibility_unverified_with_google');
  else if (account.eligible !== true) reasons.push('account_ineligible_for_pay_for_conversions');
  if (account.payForConversionsBillingAvailable !== true) {
    reasons.push('pay_for_conversions_billing_unavailable_or_unverified');
  }

  if (String(camp.type || '').toUpperCase() !== GOOGLE_DISPLAY_PFC.campaignType) {
    reasons.push('campaign_type_not_display');
  }
  if (String(camp.biddingStrategy || '').toUpperCase() !== GOOGLE_DISPLAY_PFC.biddingStrategy) {
    reasons.push('bidding_strategy_not_target_cpa');
  }
  if (
    camp.payForConversions !== true ||
    String(camp.billingMode || camp.billing || '').toUpperCase() !== GOOGLE_DISPLAY_PFC.billingMode
  ) {
    reasons.push('pay_for_conversions_billing_not_selected');
  }
  if (camp.sharedBudget === true) reasons.push('shared_budget_not_supported');
  if (camp.portfolioBidStrategy === true) reasons.push('portfolio_bid_strategy_not_supported');

  if (
    String(action.category || '').toUpperCase() !== GOOGLE_DISPLAY_PFC.qualifyingConversionCategory
  ) {
    reasons.push('qualifying_conversion_must_be_purchase');
  }
  if (action.includeInConversions === false) reasons.push('purchase_conversion_excluded');
  if (action.storeVisitsIncluded === true || action.storeVisitsExcluded === false) {
    reasons.push('store_visits_must_be_excluded');
  }
  if (action.eligible === false) reasons.push('conversion_action_ineligible');
  if (action.verifiedWithGoogle !== true) reasons.push('conversion_action_unverified_with_google');

  const affordable = calculateAffordableTargetCpa({
    verifiedNetRevenueUsd: fin.verifiedNetRevenueUsd,
    purchases: fin.purchases,
    availableAdvertisingFundsUsd: fin.availableAdvertisingFundsUsd,
    maxCpaShare: fin.maxCpaShare ?? 0.3,
    fxUsdCad,
  });
  const effectiveTargetCpa =
    targetCpaUsd !== null && targetCpaUsd !== undefined
      ? Number(targetCpaUsd)
      : affordable.affordableTargetCpaUsd;
  if (!Number.isFinite(effectiveTargetCpa) || effectiveTargetCpa <= 0) {
    reasons.push('target_cpa_unavailable_or_not_affordable');
  } else {
    if (effectiveTargetCpa >= GOOGLE_DISPLAY_PFC.maxTargetCpaUsdExclusive) {
      reasons.push('target_cpa_must_be_below_200_usd');
    }
    if (effectiveTargetCpa > affordable.affordableTargetCpaUsd + 0.009) {
      reasons.push('target_cpa_exceeds_affordable_target_from_net_revenue');
    }
  }

  if (safetyHoldActive) reasons.push('SETUP_SAFETY_HOLD');
  if (!fundingConfirmed) reasons.push('funding_unconfirmed');
  if (!ownerApproved) reasons.push('owner_approval_required');
  if (!campaignApproved) reasons.push('campaign_approval_required');

  const uniqueReasons = [...new Set(reasons)];
  const eligible = uniqueReasons.length === 0;
  const readyToActivate =
    eligible && ownerApproved && campaignApproved && fundingConfirmed && !safetyHoldActive;
  return {
    accountId: GOOGLE_DISPLAY_PFC.accountId,
    existingCampaign: {
      name: GOOGLE_DISPLAY_PFC.existingCampaignName,
      ownerPausedPreserved: existingCampaignOwnerPaused === true,
      autoReactivateAllowed: false,
    },
    status: readyToActivate
      ? 'READY_FOR_OWNER_APPROVAL'
      : eligible
        ? 'ELIGIBLE_PENDING_APPROVAL_AND_FUNDING'
        : 'DISABLED_PENDING_ELIGIBILITY',
    eligible,
    readyToActivate,
    disabled: !readyToActivate,
    billingMode: GOOGLE_DISPLAY_PFC.billingMode,
    biddingStrategy: GOOGLE_DISPLAY_PFC.biddingStrategy,
    genuinePayForConversionsOnly: true,
    ordinaryTargetCpaSubstitutionAllowed: false,
    chargesOnlyApprovedPurchaseConversion: true,
    unapprovedConversionActionsCharged: false,
    qualifyingConversion: {
      name: GOOGLE_DISPLAY_PFC.qualifyingConversionName,
      category: GOOGLE_DISPLAY_PFC.qualifyingConversionCategory,
      configuredAsIntendedPurchase: true,
    },
    targetCpaUsd:
      Number.isFinite(effectiveTargetCpa) && effectiveTargetCpa > 0
        ? round2(effectiveTargetCpa)
        : null,
    affordableTargetCpa: affordable,
    requirements: GOOGLE_DISPLAY_PFC,
    checks: {
      conversionHistoryVerified: historyVerified,
      last30DaysConversions: Number.isFinite(conversions) ? conversions : null,
      within7DaysRatio: Number.isFinite(timingRatio) ? timingRatio : null,
      maxConversionDelayDays: Number.isFinite(delay) ? delay : null,
      accountVerifiedWithGoogle: account.verifiedWithGoogle === true,
      accountEligible: account.eligible === true,
      billingAvailableVerified: account.payForConversionsBillingAvailable === true,
      campaignTypeDisplay: String(camp.type || '').toUpperCase() === 'DISPLAY',
      targetCpaBidding: String(camp.biddingStrategy || '').toUpperCase() === 'TARGET_CPA',
      genuinePayForConversionsSelected: camp.payForConversions === true,
      sharedBudget: camp.sharedBudget === true,
      portfolioBidStrategy: camp.portfolioBidStrategy === true,
      safetyHoldActive: safetyHoldActive === true,
      fundingConfirmed: fundingConfirmed === true,
      ownerApproved: ownerApproved === true,
      campaignApproved: campaignApproved === true,
    },
    reasons: uniqueReasons,
    updatedAt: new Date().toISOString(),
  };
}

module.exports = {
  GOOGLE_DISPLAY_PFC,
  calculateAffordableTargetCpa,
  assessGoogleDisplayPfcEligibility,
};

/**
 * Independent eligibility controls for Microsoft Bing Ads and Pinterest Ads.
 * Both platforms are funded ONLY from the shared 20% verified-net-revenue
 * allowance; owner-confirmed Meta startup funds cannot be transferred.
 * Activation requires verified account/currency/minimum budget/taxes, verified
 * platform conversion tracking backed by Stripe, explicit owner approval for
 * the exact expenditure, a platform-scoped safety hold release and clear
 * emergency stops/manual pauses. Google Ads is never required or touched.
 */
'use strict';

const {
  isPlatformSafetyHoldActive,
  isPlatformStopped,
  isPlatformOwnerPaused,
} = require('./adSafetyLock');

function normalizeId(value) {
  return String(value || '').replace(/\D/g, '');
}

function baseSafetyChecks(safetyControl, platformId) {
  return {
    safetyHoldReleased: !isPlatformSafetyHoldActive(safetyControl, platformId),
    emergencyStopsClear:
      !isPlatformStopped(safetyControl, platformId) &&
      !(
        safetyControl &&
        (safetyControl.globalEmergencyStop === true || safetyControl.ownerEmergencyStop === true)
      ),
    ownerManualPauseClear: !isPlatformOwnerPaused(safetyControl, platformId),
  };
}

function ownerApprovalState(control, maxExactCad = null) {
  const ownerApproval =
    control && control.ownerApproval && typeof control.ownerApproval === 'object'
      ? control.ownerApproval
      : {};
  const approvals = ownerApproval.approved === true && control.campaignApprovedByOwner === true;
  const exactRaw = Number(ownerApproval.exactExpenditureCad);
  const exactExpenditureCad = Number.isFinite(exactRaw) && exactRaw > 0 ? exactRaw : null;
  const withinCap =
    exactExpenditureCad !== null &&
    (maxExactCad === null || exactExpenditureCad <= maxExactCad + 1e-9);
  return {
    ownerApproval,
    campaignApprovedByOwner: approvals,
    exactExpenditureCad,
    exactExpenditureApproved: approvals && exactExpenditureCad !== null && withinCap,
  };
}

function fundingState(net20Funding, exactExpenditureCad, fxUsdCad) {
  const availableUsd = Math.max(0, Number(net20Funding && net20Funding.availableUsd) || 0);
  const rate = Number(fxUsdCad);
  const availableCad =
    net20Funding && Number.isFinite(Number(net20Funding.availableCad))
      ? Math.max(0, Number(net20Funding.availableCad))
      : Number.isFinite(rate) && rate > 0
        ? Math.round(availableUsd * rate * 100) / 100
        : null;
  const fundingConfirmed = Boolean(net20Funding && net20Funding.fundingConfirmed === true);
  const net20AllowanceAvailable = Boolean(
    net20Funding && net20Funding.net20AllowanceAvailable === true
  );
  const withinAvailable =
    exactExpenditureCad !== null &&
    (availableCad === null || exactExpenditureCad <= availableCad + 1e-9);
  const fundingReady = Boolean(fundingConfirmed && net20AllowanceAvailable && availableUsd > 0);
  return {
    fundingConfirmed,
    net20AllowanceAvailable,
    availableUsd,
    availableCad,
    fundingSource: fundingReady ? 'NET20_REVENUE' : 'NONE',
    exactExpenditureWithinAvailable: withinAvailable,
    fundingReady,
    metaStartupFundsTransferable: false,
  };
}

function evaluateBingEligibility({
  bingConfig = {},
  bingAccount = null,
  bingControl = {},
  bingAccounting = {},
  safetyControl = null,
  conversionTracking = {},
  campaign = {},
  net20Funding = {},
  tokenHealth = null,
  fxUsdCad = 0,
  nowMs = Date.now(),
} = {}) {
  const control = bingControl && typeof bingControl === 'object' ? bingControl : {};
  const accounting = bingAccounting && typeof bingAccounting === 'object' ? bingAccounting : {};
  const account = bingAccount && typeof bingAccount === 'object' ? bingAccount : {};
  const safety = baseSafetyChecks(safetyControl, 'bing_ads');
  const approval = ownerApprovalState(control, 61);
  const funding = fundingState(net20Funding, approval.exactExpenditureCad, fxUsdCad);
  const liveAccountId =
    normalizeId(account.id || account.accountId || '') ||
    normalizeId(bingConfig && bingConfig.accountId);
  const verifiedAccountId = normalizeId(control.verifiedAccountId || accounting.accountId || '');
  const accountIdMatches = Boolean(
    liveAccountId && verifiedAccountId && liveAccountId === verifiedAccountId
  );
  const currency = String(
    account.currency || accounting.accountCurrency || control.verifiedAccountCurrency || ''
  ).toUpperCase();
  const minimumDailyBudgetCad =
    Number(control.verifiedMinimumDailyBudgetCad ?? accounting.minimumDailyBudgetCad) || 0;
  const taxesVerified =
    accounting.taxesAndFeesVerified === true || account.taxesAndFeesVerified === true;
  const configured = bingConfig && bingConfig.configured === true;

  const checks = {
    googleAdsOAuthRequired: false,
    platform: 'bing_ads',
    bingCredentialsConfigured: configured,
    bingTokenHealthy: Boolean(!configured || (tokenHealth && tokenHealth.status === 'VALID')),
    bingTokenStatus: tokenHealth ? tokenHealth.status : 'UNVERIFIED',
    bingAccountVerified: Boolean(
      control.accountVerifiedByOwner === true && accountIdMatches && account.status !== 'SUSPENDED'
    ),
    bingAccountCurrencyVerified: ['CAD', 'USD'].includes(currency),
    bingMinimumDailyBudgetVerified: minimumDailyBudgetCad > 0,
    bingTaxesAndFeesVerified: taxesVerified,
    bingUetConfigured: conversionTracking.uetTagConfigured === true,
    bingVerifiedStripePurchaseTracking: conversionTracking.stripePurchaseTrackingVerified === true,
    bingConversionTrackingVerified: conversionTracking.verified === true,
    campaignPrepared: campaign.prepared === true,
    campaignApprovedByOwner: approval.campaignApprovedByOwner,
    exactExpenditureApproved: approval.exactExpenditureApproved,
    safetyHoldReleasedForBing: safety.safetyHoldReleased,
    emergencyStopsClear: safety.emergencyStopsClear,
    ownerManualPauseClear: safety.ownerManualPauseClear,
    noAutoRenewOrRecharge: !(
      control.autoRenew === true ||
      control.autoRecharge === true ||
      policyAutoRenew(control) ||
      control.additionalPersonalFundingAllowed === true ||
      control.personalFundingIsBusinessRevenue === true
    ),
    paymentVerified: approval.exactExpenditureApproved,
    net20FundingAvailable: funding.fundingReady && funding.exactExpenditureWithinAvailable,
    minimumBudgetSatisfied:
      funding.fundingReady && funding.exactExpenditureWithinAvailable && minimumDailyBudgetCad > 0,
  };
  checks.fundingReady = checks.net20FundingAvailable;

  const blockers = [];
  if (!checks.bingCredentialsConfigured) blockers.push('bing_ads_credentials_missing');
  else {
    if (!checks.bingTokenHealthy) {
      blockers.push(
        checks.bingTokenStatus === 'UNVERIFIED'
          ? 'bing_token_health_unverified'
          : `bing_token_${String(checks.bingTokenStatus).toLowerCase()}`
      );
    }
    if (!checks.bingAccountVerified) blockers.push('bing_account_unverified');
    if (!checks.bingAccountCurrencyVerified) blockers.push('bing_account_currency_unverified');
    if (!checks.bingMinimumDailyBudgetVerified) {
      blockers.push('bing_minimum_daily_budget_unverified');
    }
    if (!checks.bingTaxesAndFeesVerified) blockers.push('bing_taxes_and_fees_unverified');
  }
  if (!checks.bingUetConfigured) blockers.push('bing_uet_tag_not_configured');
  if (!checks.bingVerifiedStripePurchaseTracking) {
    blockers.push('bing_verified_stripe_purchase_tracking_unverified');
  }
  if (!checks.bingConversionTrackingVerified)
    blockers.push('bing_conversion_tracking_not_verified');
  if (!checks.campaignPrepared) blockers.push('bing_campaign_not_prepared');
  if (!checks.noAutoRenewOrRecharge) blockers.push('bing_funding_policy_not_safe');
  if (!checks.emergencyStopsClear) blockers.push('emergency_stop_active');
  if (!checks.ownerManualPauseClear) blockers.push('owner_manual_pause_active');
  if (!checks.campaignApprovedByOwner || !checks.exactExpenditureApproved) {
    blockers.push('owner_approval_required_for_exact_expenditure');
  }
  if (!checks.safetyHoldReleasedForBing)
    blockers.push('owner_safety_hold_release_required_for_bing');
  if (!checks.fundingReady) blockers.push('bing_net20_funding_not_available');
  if (!checks.minimumBudgetSatisfied) blockers.push('bing_minimum_budget_not_satisfied');

  const uniqueBlockers = [...new Set(blockers)];
  const readinessExcluded = new Set([
    'owner_approval_required_for_exact_expenditure',
    'owner_safety_hold_release_required_for_bing',
    'bing_net20_funding_not_available',
    'bing_minimum_budget_not_satisfied',
  ]);
  const readinessBlockers = uniqueBlockers.filter((b) => !readinessExcluded.has(b));
  const readyForOwnerApproval = readinessBlockers.length === 0;
  const readyToActivate =
    uniqueBlockers.length === 0 &&
    checks.campaignApprovedByOwner &&
    checks.exactExpenditureApproved &&
    checks.safetyHoldReleasedForBing &&
    checks.fundingReady &&
    checks.minimumBudgetSatisfied;
  return {
    platform: 'bing_ads',
    independentOfGoogleAdsOAuth: true,
    googleAdsOAuthRequired: false,
    googleAdsDeferred: true,
    status: readyToActivate
      ? 'READY_TO_ACTIVATE'
      : readyForOwnerApproval
        ? 'READY_FOR_OWNER_APPROVAL'
        : 'BLOCKED',
    readyForOwnerApproval,
    readyToActivate,
    checks,
    blockers: uniqueBlockers,
    tokenHealth: tokenHealth || { status: 'UNVERIFIED' },
    proposed: {
      campaignName: campaign.name || 'Resumora_Launch_Bing_Search',
      objective: campaign.objective || 'PURCHASE_CONVERSIONS',
      conversionEvent: 'purchase',
      geo: campaign.geo || 'CA',
      languages: ['EN', 'FR', 'ES'],
      exactExpenditureCad: approval.exactExpenditureCad,
      fundingSource: funding.fundingSource,
      maxExactExpenditureCad: 61,
    },
    approval: {
      campaignApprovedByOwner: checks.campaignApprovedByOwner,
      exactExpenditureApproved: checks.exactExpenditureApproved,
      approvedExactExpenditureCad: approval.exactExpenditureCad,
      safetyHoldReleasedForBing: checks.safetyHoldReleasedForBing,
      approvedAt: approval.ownerApproval.approvedAt || null,
    },
    funding,
    updatedAt: new Date(nowMs).toISOString(),
  };
}

function evaluatePinterestEligibility({
  pinterestConfig = {},
  pinterestAccount = null,
  pinterestControl = {},
  pinterestAccounting = {},
  safetyControl = null,
  conversionTracking = {},
  campaign = {},
  net20Funding = {},
  tokenHealth = null,
  fxUsdCad = 0,
  nowMs = Date.now(),
} = {}) {
  const control = pinterestControl && typeof pinterestControl === 'object' ? pinterestControl : {};
  const accounting =
    pinterestAccounting && typeof pinterestAccounting === 'object' ? pinterestAccounting : {};
  const account = pinterestAccount && typeof pinterestAccount === 'object' ? pinterestAccount : {};
  const safety = baseSafetyChecks(safetyControl, 'pinterest_ads');
  const approval = ownerApprovalState(control, 61);
  const funding = fundingState(net20Funding, approval.exactExpenditureCad, fxUsdCad);
  const liveAccountId =
    normalizeId(account.id || account.accountId || '') ||
    normalizeId(pinterestConfig && pinterestConfig.adAccountId);
  const verifiedAccountId = normalizeId(control.verifiedAccountId || accounting.accountId || '');
  const accountIdMatches = Boolean(
    liveAccountId && verifiedAccountId && liveAccountId === verifiedAccountId
  );
  const currency = String(
    account.currency || accounting.accountCurrency || control.verifiedAccountCurrency || ''
  ).toUpperCase();
  const minimumDailyBudgetCad =
    Number(control.verifiedMinimumDailyBudgetCad ?? accounting.minimumDailyBudgetCad) || 0;
  const taxesVerified =
    accounting.taxesAndFeesVerified === true || account.taxesAndFeesVerified === true;
  const configured = pinterestConfig && pinterestConfig.configured === true;
  const tagConfigured =
    conversionTracking.tagConfigured === true || conversionTracking.pinterestTagConfigured === true;

  const checks = {
    googleAdsOAuthRequired: false,
    platform: 'pinterest_ads',
    pinterestCredentialsConfigured: configured,
    pinterestTokenHealthy: Boolean(!configured || (tokenHealth && tokenHealth.status === 'VALID')),
    pinterestTokenStatus: tokenHealth ? tokenHealth.status : 'UNVERIFIED',
    pinterestAccountVerified: Boolean(
      control.accountVerifiedByOwner === true && accountIdMatches && account.status !== 'SUSPENDED'
    ),
    pinterestAccountCurrencyVerified: ['CAD', 'USD'].includes(currency),
    pinterestMinimumDailyBudgetVerified: minimumDailyBudgetCad > 0,
    pinterestTaxesAndFeesVerified: taxesVerified,
    pinterestTagConfigured: tagConfigured,
    pinterestCapiConfigured:
      conversionTracking.capiConfigured === true ||
      conversionTracking.pinterestCapiConfigured === true,
    pinterestVerifiedStripePurchaseTracking:
      conversionTracking.stripePurchaseTrackingVerified === true,
    pinterestConversionTrackingVerified: conversionTracking.verified === true,
    campaignPrepared: campaign.prepared === true,
    campaignApprovedByOwner: approval.campaignApprovedByOwner,
    exactExpenditureApproved: approval.exactExpenditureApproved,
    safetyHoldReleasedForPinterest: safety.safetyHoldReleased,
    emergencyStopsClear: safety.emergencyStopsClear,
    ownerManualPauseClear: safety.ownerManualPauseClear,
    noAutoRenewOrRecharge: !(
      control.autoRenew === true ||
      control.autoRecharge === true ||
      control.additionalPersonalFundingAllowed === true ||
      control.personalFundingIsBusinessRevenue === true
    ),
    paymentVerified: approval.exactExpenditureApproved,
    net20FundingAvailable: funding.fundingReady && funding.exactExpenditureWithinAvailable,
    minimumBudgetSatisfied:
      funding.fundingReady && funding.exactExpenditureWithinAvailable && minimumDailyBudgetCad > 0,
  };
  checks.fundingReady = checks.net20FundingAvailable;

  const blockers = [];
  if (!checks.pinterestCredentialsConfigured) blockers.push('pinterest_ads_credentials_missing');
  else {
    if (!checks.pinterestTokenHealthy) {
      blockers.push(
        checks.pinterestTokenStatus === 'UNVERIFIED'
          ? 'pinterest_token_health_unverified'
          : `pinterest_token_${String(checks.pinterestTokenStatus).toLowerCase()}`
      );
    }
    if (!checks.pinterestAccountVerified) blockers.push('pinterest_account_unverified');
    if (!checks.pinterestAccountCurrencyVerified) {
      blockers.push('pinterest_account_currency_unverified');
    }
    if (!checks.pinterestMinimumDailyBudgetVerified) {
      blockers.push('pinterest_minimum_daily_budget_unverified');
    }
    if (!checks.pinterestTaxesAndFeesVerified) blockers.push('pinterest_taxes_and_fees_unverified');
  }
  if (!checks.pinterestTagConfigured) blockers.push('pinterest_tag_not_configured');
  if (!checks.pinterestVerifiedStripePurchaseTracking) {
    blockers.push('pinterest_verified_stripe_purchase_tracking_unverified');
  }
  if (!checks.pinterestConversionTrackingVerified) {
    blockers.push('pinterest_conversion_tracking_not_verified');
  }
  if (!checks.campaignPrepared) blockers.push('pinterest_campaign_not_prepared');
  if (!checks.noAutoRenewOrRecharge) blockers.push('pinterest_funding_policy_not_safe');
  if (!checks.emergencyStopsClear) blockers.push('emergency_stop_active');
  if (!checks.ownerManualPauseClear) blockers.push('owner_manual_pause_active');
  if (!checks.campaignApprovedByOwner || !checks.exactExpenditureApproved) {
    blockers.push('owner_approval_required_for_exact_expenditure');
  }
  if (!checks.safetyHoldReleasedForPinterest) {
    blockers.push('owner_safety_hold_release_required_for_pinterest');
  }
  if (!checks.fundingReady) blockers.push('pinterest_net20_funding_not_available');
  if (!checks.minimumBudgetSatisfied) blockers.push('pinterest_minimum_budget_not_satisfied');

  const uniqueBlockers = [...new Set(blockers)];
  const readinessExcluded = new Set([
    'owner_approval_required_for_exact_expenditure',
    'owner_safety_hold_release_required_for_pinterest',
    'pinterest_net20_funding_not_available',
    'pinterest_minimum_budget_not_satisfied',
  ]);
  const readinessBlockers = uniqueBlockers.filter((b) => !readinessExcluded.has(b));
  const readyForOwnerApproval = readinessBlockers.length === 0;
  const readyToActivate =
    uniqueBlockers.length === 0 &&
    checks.campaignApprovedByOwner &&
    checks.exactExpenditureApproved &&
    checks.safetyHoldReleasedForPinterest &&
    checks.fundingReady &&
    checks.minimumBudgetSatisfied;
  return {
    platform: 'pinterest_ads',
    independentOfGoogleAdsOAuth: true,
    googleAdsOAuthRequired: false,
    googleAdsDeferred: true,
    status: readyToActivate
      ? 'READY_TO_ACTIVATE'
      : readyForOwnerApproval
        ? 'READY_FOR_OWNER_APPROVAL'
        : 'BLOCKED',
    readyForOwnerApproval,
    readyToActivate,
    checks,
    blockers: uniqueBlockers,
    tokenHealth: tokenHealth || { status: 'UNVERIFIED' },
    proposed: {
      campaignName: campaign.name || 'Resumora_Launch_Pinterest_Conversions',
      objective: campaign.objective || 'WEB_CONVERSIONS',
      conversionEvent: campaign.conversionEvent || 'checkout',
      geo: campaign.geo || 'CA',
      languages: ['EN', 'FR', 'ES'],
      exactExpenditureCad: approval.exactExpenditureCad,
      fundingSource: funding.fundingSource,
      maxExactExpenditureCad: 61,
    },
    approval: {
      campaignApprovedByOwner: checks.campaignApprovedByOwner,
      exactExpenditureApproved: checks.exactExpenditureApproved,
      approvedExactExpenditureCad: approval.exactExpenditureCad,
      safetyHoldReleasedForPinterest: checks.safetyHoldReleasedForPinterest,
      approvedAt: approval.ownerApproval.approvedAt || null,
    },
    funding,
    updatedAt: new Date(nowMs).toISOString(),
  };
}

function policyAutoRenew(control) {
  return Boolean(
    control &&
    control.fundingPolicy &&
    typeof control.fundingPolicy === 'object' &&
    (control.fundingPolicy.autoRenew === true || control.fundingPolicy.autoRecharge === true)
  );
}

module.exports = {
  normalizeId,
  baseSafetyChecks,
  fundingState,
  evaluateBingEligibility,
  evaluatePinterestEligibility,
};

/**
 * Independent Meta (Facebook + Instagram) advertising eligibility controls.
 * Meta readiness does NOT depend on Google Ads OAuth or Google Ads credentials.
 * It requires verified Meta account/minimum budget/taxes, Meta Pixel/verified
 * Stripe purchase tracking, CA$10 lifetime cash protection, explicit owner
 * approval for the exact expenditure, a platform-scoped safety hold release,
 * and all emergency stops / manual pauses to be clear.
 */
'use strict';

const {
  isPlatformSafetyHoldActive,
  isPlatformStopped,
  isPlatformOwnerPaused,
} = require('./adSafetyLock');

function evaluateMetaEligibility({
  metaConfig = {},
  metaAccount = null,
  metaControl = {},
  safetyControl = null,
  startupFunding = null,
  conversionTracking = {},
  campaign = {},
  net20Funding = {},
  tokenHealth = null,
  nowMs = Date.now(),
} = {}) {
  const startup = startupFunding && typeof startupFunding === 'object' ? startupFunding : null;
  const ownerApproval =
    metaControl && metaControl.ownerApproval && typeof metaControl.ownerApproval === 'object'
      ? metaControl.ownerApproval
      : {};
  const approvals = ownerApproval.approved === true && metaControl.campaignApprovedByOwner === true;
  const exactExpenditure =
    Number.isFinite(Number(ownerApproval.exactExpenditureCad)) &&
    Number(ownerApproval.exactExpenditureCad) > 0
      ? Number(ownerApproval.exactExpenditureCad)
      : null;
  const exactExpenditureApproved =
    approvals && exactExpenditure !== null && exactExpenditure <= 10 + 1e-9;

  const checks = {
    googleAdsOAuthRequired: false,
    metaCredentialsConfigured: metaConfig && metaConfig.configured === true,
    metaTokenHealthy: Boolean(
      !(metaConfig && metaConfig.configured === true) ||
      (tokenHealth && tokenHealth.status === 'VALID')
    ),
    metaTokenStatus: tokenHealth ? tokenHealth.status : 'UNVERIFIED',
    metaAccountVerified: Boolean(startup && startup.accountVerified === true),
    metaAccountCurrencyVerified: Boolean(
      metaAccount && ['CAD', 'USD'].includes(String(metaAccount.currency || '').toUpperCase())
    ),
    metaMinimumDailyBudgetVerified: Boolean(startup && Number(startup.minimumDailyBudgetCad) > 0),
    metaTaxesAndFeesVerified: Boolean(startup && startup.taxesAndFeesVerified === true),
    metaLifetimeBudgetWithinCa10: Boolean(
      startup &&
      Number(startup.fixedLifetimeSpendLimitCad) > 0 &&
      Number(startup.totalCashRequiredCad) > 0 &&
      Number(startup.totalCashRequiredCad) <= 10 + 1e-9 &&
      startup.taxesAndFeesWithinCap === true
    ),
    metaPixelConfigured: conversionTracking.pixelConfigured === true,
    metaCapiConfigured: conversionTracking.capiConfigured === true,
    metaVerifiedStripePurchaseTracking: conversionTracking.stripePurchaseTrackingVerified === true,
    metaConversionTrackingVerified: conversionTracking.verified === true,
    campaignPrepared: campaign.prepared === true,
    campaignApprovedByOwner: approvals,
    exactExpenditureApproved,
    safetyHoldReleasedForMeta: !isPlatformSafetyHoldActive(safetyControl, 'meta_ads'),
    emergencyStopsClear:
      !isPlatformStopped(safetyControl, 'meta_ads') &&
      !(
        safetyControl &&
        (safetyControl.globalEmergencyStop === true || safetyControl.ownerEmergencyStop === true)
      ),
    ownerManualPauseClear:
      !isPlatformOwnerPaused(safetyControl, 'meta_ads') && metaControl.ownerManualPause !== true,
    noAutoRenewOrRecharge: Boolean(
      startup &&
      startup.autoRenew === false &&
      startup.autoRecharge === false &&
      startup.personalFundingIsBusinessRevenue === false &&
      startup.ownerDepositIsBusinessRevenue !== true &&
      startup.additionalPersonalFundingAllowed !== true
    ),
    ownerDepositConfirmedPendingExpenditureApproval: Boolean(
      startup && startup.depositConfirmed === true && startup.ownerApproved !== true
    ),
    paymentVerified: Boolean(startup && startup.paymentVerified === true),
    startupFundingActive: Boolean(startup && startup.active === true),
    net20FundingAvailable: Boolean(
      net20Funding &&
      net20Funding.fundingConfirmed === true &&
      net20Funding.net20AllowanceAvailable === true &&
      Number(net20Funding.availableUsd ?? 0) > 0
    ),
    minimumBudgetSatisfied: Boolean(
      (startup && startup.active === true) ||
      (net20Funding &&
        net20Funding.fundingConfirmed === true &&
        net20Funding.minBudgetSatisfied !== false &&
        Number(net20Funding.availableUsd ?? 0) > 0)
    ),
  };
  checks.fundingReady = checks.startupFundingActive || checks.net20FundingAvailable;

  const blockers = [];
  if (!checks.metaCredentialsConfigured) blockers.push('meta_ads_credentials_missing');
  else {
    if (!checks.metaTokenHealthy) {
      blockers.push(
        checks.metaTokenStatus === 'UNVERIFIED'
          ? 'meta_token_health_unverified'
          : `meta_token_${String(checks.metaTokenStatus).toLowerCase()}`
      );
    }
    if (!checks.metaAccountVerified) blockers.push('meta_account_unverified');
    if (!checks.metaAccountCurrencyVerified) blockers.push('meta_account_currency_unverified');
    if (!checks.metaMinimumDailyBudgetVerified)
      blockers.push('meta_minimum_daily_budget_unverified');
    if (!checks.metaTaxesAndFeesVerified) blockers.push('meta_taxes_and_fees_unverified');
    if (!checks.metaLifetimeBudgetWithinCa10) {
      blockers.push('meta_lifetime_budget_not_verified_within_ca10');
    }
  }
  if (!checks.metaPixelConfigured) blockers.push('meta_pixel_not_configured');
  if (!checks.metaCapiConfigured) blockers.push('meta_capi_not_configured');
  if (!checks.metaVerifiedStripePurchaseTracking) {
    blockers.push('meta_verified_stripe_purchase_tracking_unverified');
  }
  if (!checks.metaConversionTrackingVerified)
    blockers.push('meta_conversion_tracking_not_verified');
  if (!checks.campaignPrepared) blockers.push('meta_campaign_not_prepared');
  if (!checks.noAutoRenewOrRecharge) blockers.push('meta_funding_policy_not_safe');
  if (!checks.emergencyStopsClear) blockers.push('emergency_stop_active');
  if (!checks.ownerManualPauseClear) blockers.push('owner_manual_pause_active');
  if (!checks.campaignApprovedByOwner || !checks.exactExpenditureApproved) {
    blockers.push('owner_approval_required_for_exact_expenditure');
  }
  if (!checks.safetyHoldReleasedForMeta)
    blockers.push('owner_safety_hold_release_required_for_meta');
  if (!checks.fundingReady) blockers.push('funding_not_available');
  if (startup && startup.status === 'MINIMUM_EXCEEDS_DEPOSIT') {
    blockers.push('minimum_meta_budget_exceeds_authorized_ca10');
  }
  if (!checks.minimumBudgetSatisfied) blockers.push('meta_minimum_budget_not_satisfied');
  if (!checks.paymentVerified && !checks.net20FundingAvailable) {
    blockers.push('meta_startup_payment_not_verified');
  }

  const uniqueBlockers = [...new Set(blockers)];
  const readinessBlockers = uniqueBlockers.filter(
    (b) =>
      ![
        'owner_approval_required_for_exact_expenditure',
        'owner_safety_hold_release_required_for_meta',
        'meta_startup_payment_not_verified',
        'funding_not_available',
        'meta_minimum_budget_not_satisfied',
      ].includes(b)
  );
  const readyForOwnerApproval = readinessBlockers.length === 0;
  const readyToActivate =
    uniqueBlockers.length === 0 &&
    checks.campaignApprovedByOwner &&
    checks.exactExpenditureApproved &&
    checks.safetyHoldReleasedForMeta &&
    checks.fundingReady &&
    checks.minimumBudgetSatisfied;

  return {
    platform: 'meta_ads',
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
      campaignName: campaign.name || 'Resumora_Launch_Meta_Conversions',
      objective: campaign.objective || 'OUTCOME_SALES',
      conversionEvent: campaign.conversionEvent || 'PURCHASE',
      geo: campaign.geo || 'CA',
      lifetimeBudgetCad: startup ? startup.fixedLifetimeSpendLimitCad : null,
      taxesAndFeesCad: startup ? startup.taxesAndFeesCad : null,
      totalCashRequiredCad: startup ? startup.totalCashRequiredCad : null,
      exactExpenditureCad: startup ? startup.minimumViableCampaignCad : null,
      endDate: startup ? startup.endDate : null,
      maxOneTimeCashCapCad: 10,
    },
    approval: {
      campaignApprovedByOwner: checks.campaignApprovedByOwner,
      exactExpenditureApproved: checks.exactExpenditureApproved,
      approvedExactExpenditureCad: exactExpenditure,
      safetyHoldReleasedForMeta: checks.safetyHoldReleasedForMeta,
      approvedAt: ownerApproval.approvedAt || null,
    },
    funding: {
      attachment: startup ? startup.status : 'NONE',
      fundingSource: checks.startupFundingActive
        ? 'STARTUP'
        : checks.net20FundingAvailable
          ? 'NET20'
          : 'NONE',
      autoRenew: startup ? startup.autoRenew : false,
      autoRecharge: startup ? startup.autoRecharge : false,
      personalFundingIsBusinessRevenue: false,
    },
    updatedAt: new Date(nowMs).toISOString(),
  };
}

module.exports = { evaluateMetaEligibility };

/**
 * Central advertising fund + multi-platform controller.
 * One shared 20% net-revenue allocation across all authorized platforms.
 * Unauthorized / unconfigured platforms stay DISABLED with zero spending.
 * Global SETUP_SAFETY_HOLD and owner emergency stops always block activation.
 */
'use strict';

const {
  budgetStatus,
  round2,
  convertUsdToCad,
  convertCadToUsd,
  CHANNELS,
} = require('./adsGuardrail');
const {
  isGlobalSafetyHoldActive,
  isPlatformSafetyHoldActive,
  isPlatformStopped,
  isPlatformOwnerPaused,
  listOwnerPausedPlatforms,
  getSafetyControl,
  setGlobalSafetyHold,
  evaluateHoldRelease,
  recordPlatformPauseVerification,
} = require('./adSafetyLock');
const { syncGoogleAdsProtection, safeError } = require('./googleAdsController');
const metaAdsClient = require('./metaAdsClient');
const metaAdsController = require('./metaAdsController');
const {
  META_CAMPAIGN_NAME,
  META_OBJECTIVE,
  META_CONVERSION_EVENT,
  META_OPTIMIZATION_GOAL,
  META_PLACEMENTS,
} = require('./metaCampaign');
const { evaluateStartupFunding, MAX_INITIAL_META_DEPOSIT_CAD } = require('./metaStartupFunding');
const { simulateProposedAllocation, ACTIVE_DEFAULT_SPLIT } = require('./advertisingAllocation');
const { computeAdvertisingPerformance } = require('./advertisingPerformance');
const { evaluateCampaignOperatingRule } = require('./advertisingOperations');
const { evaluateMetaEligibility } = require('./metaEligibility');
const { assessGoogleDisplayPfcEligibility } = require('./googleDisplayPfc');
const { resolveSecretsIntoEnv } = require('./runtimeSecrets');
const { submitPausedMetaCampaign, submitPausedMetaHierarchy } = require('./metaAdsSubmission');
const { discoverMetaIntegrations } = require('./metaIntegrations');
const {
  getDefaultBingCampaignConfig,
  buildBingCampaignPlan,
  BING_CAMPAIGN_NAME,
  BING_OBJECTIVE,
} = require('./bingCampaign');
const {
  getDefaultPinterestCampaignConfig,
  buildPinterestCampaignPlan,
  PINTEREST_CAMPAIGN_NAME,
  PINTEREST_OBJECTIVE,
} = require('./pinterestCampaign');
const bingAdsClient = require('./bingAdsClient');
const pinterestAdsClient = require('./pinterestAdsClient');
const {
  evaluateBingEligibility,
  evaluatePinterestEligibility,
} = require('./bingPinterestEligibility');
const { evaluateSequentialAllocation } = require('./sequentialAllocation');

const CENTRAL_DOC = 'central_ad_fund';
const COLLECTION = 'ads_guardrails';
const DEFAULT_GOOGLE_CAMPAIGN = 'Power Resume Builder';

const PLATFORM_DEFS = Object.freeze([
  {
    id: 'google_ads',
    name: 'Google Ads (EXCLUDED — paused/untouched)',
    priority: 0,
    channel: 'google',
    excludedFromGrowthStrategy: true,
    // Developer token is obsolete (sunset 2026-09-09); OAuth refresh-token
    // credentials only. Customer ID defaults to the authorized account.
    env: ['GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_REFRESH_TOKEN'],
    optionalEnv: ['GOOGLE_ADS_CUSTOMER_ID', 'GOOGLE_ADS_LOGIN_CUSTOMER_ID'],
    currency: 'CAD',
    sharedGroup: 'google',
  },
  {
    id: 'bing_ads',
    name: 'Microsoft Bing Ads (Search)',
    priority: 1,
    channel: 'bing',
    env: [
      'BING_ADS_CLIENT_ID',
      'BING_ADS_CLIENT_SECRET',
      'BING_ADS_REFRESH_TOKEN',
      'BING_ADS_DEVELOPER_TOKEN',
      'BING_ADS_CUSTOMER_ID',
      'BING_ADS_ACCOUNT_ID',
    ],
    optionalEnv: ['BING_UET_TAG_ID', 'BING_ADS_API_VERSION'],
    currency: 'CAD',
    sharedGroup: 'bing',
  },
  {
    id: 'meta_ads',
    name: 'Meta Ads (Facebook + Instagram shared allocation)',
    priority: 2,
    channel: 'meta',
    env: ['META_ADS_ACCESS_TOKEN', 'META_AD_ACCOUNT_ID'],
    currency: 'CAD',
    sharedGroup: 'meta',
  },
  {
    id: 'pinterest_ads',
    name: 'Pinterest Ads',
    priority: 3,
    channel: 'pinterest',
    env: ['PINTEREST_ACCESS_TOKEN', 'PINTEREST_AD_ACCOUNT_ID'],
    optionalEnv: ['PINTEREST_TAG_ID', 'PINTEREST_CAPI_TOKEN', 'PINTEREST_API_VERSION'],
    currency: 'CAD',
    sharedGroup: 'pinterest',
  },
  {
    id: 'linkedin_ads',
    name: 'LinkedIn Ads',
    priority: 3,
    channel: 'linkedin',
    env: ['LINKEDIN_ADS_ACCESS_TOKEN', 'LINKEDIN_AD_ACCOUNT_ID'],
    currency: 'CAD',
    sharedGroup: 'linkedin',
  },
  {
    id: 'tiktok_ads',
    name: 'TikTok Ads',
    priority: 4,
    channel: 'tiktok',
    env: ['TIKTOK_ADS_ACCESS_TOKEN', 'TIKTOK_ADVERTISER_ID'],
    currency: 'CAD',
    sharedGroup: 'tiktok',
  },
]);

function discoverPlatforms(env = process.env) {
  return PLATFORM_DEFS.map((p) => {
    const missing = p.env.filter((k) => !String(env[k] || '').trim());
    return {
      ...p,
      configured: missing.length === 0,
      missing,
      connectionStatus: missing.length === 0 ? 'CONFIGURED_NOT_SYNCED' : 'NOT_CONFIGURED',
    };
  });
}

function conversionTrackingVerified(env = process.env, accounting = {}) {
  if (accounting.conversionTrackingVerified === true) return true;
  return Boolean(
    String(env.VITE_GA_MEASUREMENT_ID || '').trim() &&
    String(env.VITE_GOOGLE_ADS_ID || '').trim() &&
    String(env.VITE_GOOGLE_ADS_CONVERSION_LABEL || '').trim()
  );
}

/**
 * Meta conversion tracking verification independent of Google Ads OAuth/IDs.
 * Requires a configured Meta Pixel and verified Stripe purchase tracking.
 */
function metaConversionTrackingStatus(env = process.env, accounting = {}) {
  const pixelId = String(
    env.VITE_META_PIXEL_ID || env.META_PIXEL_ID || env.META_DATASET_ID || ''
  ).trim();
  const pixelConfigured = /^\d{10,20}$/.test(pixelId) || accounting.metaPixelConfigured === true;
  const capiConfigured =
    Boolean(String(env.META_CAPI_TOKEN || '').trim()) || accounting.metaCapiConfigured === true;
  const stripePurchaseTrackingVerified =
    accounting.purchaseTrackingVerified === true ||
    accounting.metaPurchaseTrackingVerified === true ||
    accounting.metaStripePurchaseTrackingVerified === true;
  const verified =
    accounting.metaConversionTrackingVerified === true ||
    (pixelConfigured && capiConfigured && stripePurchaseTrackingVerified);
  return {
    pixelConfigured,
    pixelId: /^\d{10,20}$/.test(pixelId) ? pixelId : accounting.pixelId || null,
    capiConfigured,
    datasetId: /^\d{10,20}$/.test(pixelId) ? pixelId : accounting.datasetId || null,
    stripePurchaseTrackingVerified,
    verified,
    googleAdsOAuthRequired: false,
    source: pixelId
      ? 'env_pixel_or_dataset_id'
      : accounting.metaPixelConfigured
        ? 'accounting_pixel_flag'
        : 'missing',
  };
}

function metaConversionTrackingVerified(env = process.env, accounting = {}) {
  return metaConversionTrackingStatus(env, accounting).verified;
}

/**
 * Bing UET + verified Stripe purchase tracking status (independent of Google).
 */
function bingConversionTrackingStatus(env = process.env, accounting = {}) {
  const tagId = String(env.VITE_BING_UET_TAG_ID || env.BING_UET_TAG_ID || '').trim();
  const uetTagConfigured = /^\d{5,20}$/.test(tagId) || accounting.bingUetTagConfigured === true;
  const stripePurchaseTrackingVerified =
    accounting.purchaseTrackingVerified === true ||
    accounting.bingPurchaseTrackingVerified === true;
  const verified =
    accounting.bingConversionTrackingVerified === true ||
    (uetTagConfigured && stripePurchaseTrackingVerified);
  return {
    uetTagConfigured,
    bingUetTagConfigured: uetTagConfigured,
    stripePurchaseTrackingVerified,
    verified,
    googleAdsOAuthRequired: false,
    source: tagId
      ? 'env_uet_tag'
      : accounting.bingUetTagConfigured
        ? 'accounting_uet_flag'
        : 'missing',
  };
}

/**
 * Pinterest Tag + Conversions API + verified Stripe purchase tracking status.
 */
function pinterestConversionTrackingStatus(env = process.env, accounting = {}) {
  const tagId = String(env.VITE_PINTEREST_TAG_ID || env.PINTEREST_TAG_ID || '').trim();
  const tagConfigured = /^\d{5,20}$/.test(tagId) || accounting.pinterestTagConfigured === true;
  const capiConfigured =
    Boolean(String(env.PINTEREST_CAPI_TOKEN || '').trim()) ||
    accounting.pinterestCapiConfigured === true;
  const stripePurchaseTrackingVerified =
    accounting.purchaseTrackingVerified === true ||
    accounting.pinterestPurchaseTrackingVerified === true;
  const verified =
    accounting.pinterestConversionTrackingVerified === true ||
    (tagConfigured && stripePurchaseTrackingVerified);
  return {
    tagConfigured,
    pinterestTagConfigured: tagConfigured,
    capiConfigured,
    pinterestCapiConfigured: capiConfigured,
    stripePurchaseTrackingVerified,
    verified,
    googleAdsOAuthRequired: false,
    source: tagId
      ? 'env_tag_id'
      : accounting.pinterestTagConfigured
        ? 'accounting_tag_flag'
        : 'missing',
  };
}

function resolveFxRate({ googleLive, fxUsdCad }) {
  const fromGoogle = Number(googleLive && googleLive.finance && googleLive.finance.usdCadRate);
  if (Number.isFinite(fromGoogle) && fromGoogle > 0) return fromGoogle;
  const provided = Number(fxUsdCad);
  return Number.isFinite(provided) && provided > 0 ? provided : 0;
}

function computeCentralFund({
  guard,
  accounting = {},
  googleLive = null,
  platforms = [],
  safetyControl = null,
  nowMs = Date.now(),
  fxUsdCad = 0,
  performance = null,
  startupFunding = null,
}) {
  const holdActive = isGlobalSafetyHoldActive(safetyControl);
  const globalStop = Boolean(safetyControl && safetyControl.globalEmergencyStop === true);
  const fxRate = resolveFxRate({ googleLive, fxUsdCad });
  const eligibleRevenueUsd = Math.max(0, Number(guard.monthlyNetUsd) || 0);
  const totalAllowanceUsd = round2(Math.max(0, Number(guard.monthlyCap) || 0));
  const reservePct = 0.28; // 15% safety + 13% tax reserve default
  const reserveUsd = round2(totalAllowanceUsd * reservePct);
  const outstandingLiabilitiesUsd = round2(
    Math.max(0, Number(accounting.outstandingLiabilitiesCad) || 0) +
      (googleLive && googleLive.finance && googleLive.finance.unreportedReserveCad
        ? Number(googleLive.finance.unreportedReserveCad) || 0
        : 0)
  );
  const spendCandidate =
    performance && performance.totals && Number.isFinite(Number(performance.totals.spendingUsd))
      ? Number(performance.totals.spendingUsd)
      : Number.isFinite(Number(guard.monthlySpendUsd))
        ? Number(guard.monthlySpendUsd)
        : Number(accounting.monthSpendCad) || 0;
  const monthlySpendUsd = round2(Math.max(0, spendCandidate));
  const availableFundsUsd = round2(
    Math.max(0, totalAllowanceUsd - monthlySpendUsd - outstandingLiabilitiesUsd - reserveUsd)
  );
  const sharedChannels = guard.channels || {};
  const googleAuthDailyCad =
    googleLive &&
    googleLive.finance &&
    Number.isFinite(Number(googleLive.finance.googleAuthorizedDailyBudgetCad))
      ? Number(googleLive.finance.googleAuthorizedDailyBudgetCad)
      : 0;
  const conversionRate = fxRate > 0 ? fxRate : 0;
  const toCad = (usd) => (conversionRate > 0 ? convertUsdToCad(usd, conversionRate) : null);
  return {
    currency: 'CAD',
    reportingCurrency: 'USD',
    generatedAt: new Date(nowMs).toISOString(),
    fxUsdCad: conversionRate > 0 ? conversionRate : null,
    confirmedEligibleRevenueUsd: eligibleRevenueUsd,
    confirmedEligibleRevenueCad: toCad(eligibleRevenueUsd),
    confirmedPurchases: performance && performance.totals ? performance.totals.purchases : 0,
    confirmedPurchaseRevenueUsd:
      performance && performance.totals ? performance.totals.confirmedRevenueUsd : 0,
    totalAdvertisingAllowanceUsd: totalAllowanceUsd,
    totalAdvertisingAllowanceCad: toCad(totalAllowanceUsd),
    reservePct,
    reservedFundsUsd: reserveUsd,
    reservedFundsCad: toCad(reserveUsd),
    outstandingLiabilitiesUsd,
    outstandingLiabilitiesCad: toCad(outstandingLiabilitiesUsd),
    monthlySpendUsd,
    monthlySpendCad: toCad(monthlySpendUsd),
    availableFundsUsd,
    availableFundsCad: toCad(availableFundsUsd),
    sharedChannelAllocationsUsd: {
      google: Math.max(0, Number(sharedChannels.google) || 0),
      bing: Math.max(0, Number(sharedChannels.bing) || 0),
      meta: Math.max(0, Number(sharedChannels.meta) || 0),
      pinterest: Math.max(0, Number(sharedChannels.pinterest) || 0),
      linkedin: Math.max(0, Number(sharedChannels.linkedin) || 0),
      tiktok: Math.max(0, Number(sharedChannels.tiktok) || 0),
    },
    combinedDailyTargetCad: 2,
    combinedMonthlyCeilingCad: 61,
    growthPlatformPriority: ['bing_ads', 'meta_ads', 'pinterest_ads'],
    googleAdsExcludedFromGrowthStrategy: true,
    googleAdsPausedUntouched: true,
    metaStartupFundsTransferable: false,
    googleAuthorizedDailyBudgetCad: holdActive || globalStop ? 0 : googleAuthDailyCad,
    fundingConfirmed:
      eligibleRevenueUsd > 0 ||
      Boolean(
        googleLive && googleLive.finance && Number(googleLive.finance.promoCreditAvailableCad) > 0
      ),
    startupFundingProposedMaxCad: MAX_INITIAL_META_DEPOSIT_CAD,
    startupFundingCampaignLimitCad: startupFunding
      ? startupFunding.campaignLimitCad
      : MAX_INITIAL_META_DEPOSIT_CAD,
    startupFundingAccountDepositUsd: startupFunding ? startupFunding.accountDepositUsd : 0,
    startupFundingAccountDepositCad: startupFunding ? startupFunding.accountDepositCad : null,
    startupFundingDepositStatus: startupFunding ? startupFunding.depositStatus : 'UNFUNDED',
    startupFundingDepositConfirmed: Boolean(
      startupFunding && startupFunding.depositConfirmed === true
    ),
    startupFundingGstHstCad: startupFunding ? startupFunding.gstHstCad : null,
    startupFundingExcessUnallocatedUsd: startupFunding
      ? startupFunding.excessDepositUnallocatedUsd
      : null,
    startupFundingExcessUnallocatedCad: startupFunding
      ? startupFunding.excessDepositUnallocatedCad
      : null,
    startupFundingExcessNotAuthorizedForSpend: true,
    startupFundingAvailableCad:
      startupFunding && startupFunding.active === true
        ? Number(startupFunding.availableCad) || 0
        : 0,
    startupFundingIsBusinessRevenue: false,
    ownerDepositCountedInNet20: false,
    additionalPersonalFundingAllowed: false,
    personalFundingIsBusinessRevenue: false,
    safetyHoldActive: holdActive,
    safetyHold: holdActive
      ? safetyControl.safetyHold || safetyControl.holdType || 'SETUP_SAFETY_HOLD'
      : null,
    globalEmergencyStop: globalStop,
    ownerPausedPlatforms: listOwnerPausedPlatforms(safetyControl),
    platformCount: platforms.length,
  };
}

function buildExtendedPlatformMetrics({
  p,
  guard,
  accounting,
  googleLive,
  safetyControl,
  performance,
  startupFunding,
  fxRate,
}) {
  const channel = p.channel;
  const activeSplit = guard.channelSplit || ACTIVE_DEFAULT_SPLIT;
  const share = Math.max(0, Number(activeSplit[channel]) || 0);
  const totalAllowanceUsd = Math.max(0, Number(guard.monthlyCap) || 0);
  const reserveUsd = round2(totalAllowanceUsd * 0.28);
  const perf =
    performance && performance.byPlatform ? performance.byPlatform[channel] || null : null;
  const dailyAllocationUsd = Math.max(0, Number(guard.channels && guard.channels[channel]) || 0);
  const startupAvailableCad =
    p.id === 'meta_ads' && startupFunding && startupFunding.active === true
      ? Math.max(0, Number(startupFunding.availableCad) || 0)
      : 0;
  const startupAvailableUsd =
    startupAvailableCad > 0 && fxRate > 0
      ? round2(convertCadToUsd(startupAvailableCad, fxRate))
      : 0;
  const toCad = (usd) => (fxRate > 0 ? convertUsdToCad(usd, fxRate) : null);
  const availableAdvertisingBalanceUsd = round2(dailyAllocationUsd + startupAvailableUsd);
  const remainingFundsUsd = round2(
    Math.max(0, dailyAllocationUsd - (Number(perf && perf.spendingTodayUsd) || 0))
  );
  const automatic20AllocationUsd = round2(totalAllowanceUsd * share);
  const reservedBudgetUsd = round2(reserveUsd * share);
  const confirmedRevenueUsd = Number(perf && perf.confirmedRevenueUsd) || 0;
  const netRevenueUsd = Number(perf && perf.netRevenueBeforeAdsUsd) || 0;
  const spendingMonthUsd = Number(perf && perf.spendingUsd) || 0;
  const spendingTodayUsd = Number(perf && perf.spendingTodayUsd) || 0;
  const netProfitAfterAdsUsd =
    perf && Number.isFinite(Number(perf.netProfitAfterAdsUsd))
      ? Number(perf.netProfitAfterAdsUsd)
      : round2(netRevenueUsd - spendingMonthUsd);
  return {
    allocationSharePct: share,
    total20AllowanceUsd: totalAllowanceUsd,
    total20AllowanceCad: toCad(totalAllowanceUsd),
    automatic20AllocationUsd,
    automatic20AllocationCad: toCad(automatic20AllocationUsd),
    reservedBudgetUsd,
    reservedBudgetCad: toCad(reservedBudgetUsd),
    availableAdvertisingBalanceUsd,
    availableAdvertisingBalanceCad: toCad(availableAdvertisingBalanceUsd),
    remainingFundsUsd,
    remainingFundsCad: toCad(remainingFundsUsd),
    confirmedRevenueUsd,
    confirmedRevenueCad: toCad(confirmedRevenueUsd),
    netRevenueBeforeAdsUsd: netRevenueUsd,
    netRevenueBeforeAdsCad: toCad(netRevenueUsd),
    actualExpenditureTodayUsd: spendingTodayUsd,
    actualExpenditureTodayCad: toCad(spendingTodayUsd),
    actualExpenditureMonthUsd: spendingMonthUsd,
    actualExpenditureMonthCad: toCad(spendingMonthUsd),
    purchases: Number(perf && perf.purchases) || 0,
    cpaUsd: perf ? (perf.cpaUsd ?? null) : null,
    cpaCad: perf ? (perf.cpaCad ?? null) : null,
    roas: perf ? (perf.roas ?? null) : null,
    advertisingProfitability: perf ? perf.advertisingProfitability : 'NO_SPEND',
    netProfitAfterAdsUsd,
    netProfitAfterAdsCad: toCad(netProfitAfterAdsUsd),
    performance: perf,
    performancePeriod: performance
      ? {
          period: 'month_to_date',
          currency: 'USD',
          reportingCurrency: 'CAD',
          fxUsdCad: performance.fxUsdCad,
        }
      : null,
    startupFundingAvailableCad: p.id === 'meta_ads' ? startupAvailableCad : 0,
    emergencyStop: {
      platformStopped: isPlatformStopped(safetyControl, p.id),
      globalEmergencyStop: Boolean(
        safetyControl &&
        (safetyControl.globalEmergencyStop === true || safetyControl.ownerEmergencyStop === true)
      ),
      ownerConfirmedPaused: isPlatformOwnerPaused(safetyControl, p.id),
    },
    currencyDisplay: {
      localCurrency: p.currency || 'CAD',
      reportingCurrency: 'USD',
      fxUsdCad: fxRate > 0 ? fxRate : null,
    },
  };
}

function buildPlatformStates({
  guard,
  accounting = {},
  googleLive = null,
  platforms,
  safetyControl,
  conversionVerified,
  metaConversionVerified = conversionVerified,
  metaLive = null,
  startupFunding = null,
  performance = null,
  googlePfc = null,
  metaEligibility = null,
  metaPixelConfigured = false,
  fxUsdCad = 0,
  growth = {},
}) {
  const channels = guard.channels || {};
  const fxRate = resolveFxRate({ googleLive, fxUsdCad });
  const sequentialAllocation = growth.sequentialAllocation || null;
  return platforms.map((p) => {
    const holdActive = isPlatformSafetyHoldActive(safetyControl, p.id);
    const platformStopped = isPlatformStopped(safetyControl, p.id);
    const globalStop = Boolean(
      safetyControl &&
      (safetyControl.globalEmergencyStop === true || safetyControl.ownerEmergencyStop === true)
    );
    const stopped = holdActive || platformStopped || globalStop;
    const ownerPaused = isPlatformOwnerPaused(safetyControl, p.id);
    const pauseEntry =
      safetyControl && safetyControl.platformPauseStatus
        ? safetyControl.platformPauseStatus[p.id] || null
        : null;
    const pauseVerified = Boolean(pauseEntry && pauseEntry.verifiedPaused === true);
    const ownerConfirmedPaused =
      ownerPaused || Boolean(pauseEntry && pauseEntry.ownerConfirmedPaused === true);
    const metrics = buildExtendedPlatformMetrics({
      p,
      guard,
      accounting,
      googleLive,
      safetyControl,
      performance,
      startupFunding,
      fxRate,
    });
    const seqAlloc =
      sequentialAllocation && sequentialAllocation.allocations
        ? sequentialAllocation.allocations[p.id] || null
        : null;
    const sequentialFields = {
      sequentialAllocation: seqAlloc,
      sequentialAuthorizedDailyCad: seqAlloc ? Number(seqAlloc.authorizedDailyCad) || 0 : 0,
    };

    if (p.id === 'google_ads') {
      const campaignStatus = googleLive && googleLive.campaign ? googleLive.campaign.status : null;
      const liveStatus = campaignStatus || (ownerPaused ? 'OWNER_CONFIRMED_PAUSED' : 'UNKNOWN');
      const connected = Boolean(
        googleLive && googleLive.connectionStatus === 'CONNECTED_AND_VERIFIED'
      );
      const protection =
        googleLive && googleLive.protectionStatus ? googleLive.protectionStatus : 'UNVERIFIED';
      const authorizedCad =
        googleLive &&
        googleLive.finance &&
        Number.isFinite(Number(googleLive.finance.googleAuthorizedDailyBudgetCad))
          ? Number(googleLive.finance.googleAuthorizedDailyBudgetCad)
          : 0;
      return {
        id: p.id,
        name: p.name,
        priority: p.priority,
        sharedGroup: p.sharedGroup,
        connected,
        connectionStatus:
          googleLive && googleLive.connectionStatus
            ? googleLive.connectionStatus
            : p.configured
              ? 'NOT_SYNCHRONIZED'
              : 'NOT_CONFIGURED',
        protectionStatus: protection,
        authorizedDailyBudgetCad: stopped || ownerConfirmedPaused ? 0 : authorizedCad,
        sharedAllocationUsd: Math.max(0, Number(channels.google) || 0),
        actualSpendTodayCad:
          googleLive && googleLive.finance ? googleLive.finance.actualSpendTodayCad : null,
        actualSpendMonthCad:
          googleLive && googleLive.finance ? googleLive.finance.actualSpendMonthCad : null,
        outstandingLiabilitiesCad:
          googleLive && googleLive.finance ? googleLive.finance.outstandingLiabilitiesCad : 0,
        promoCreditAvailableCad:
          googleLive && googleLive.finance ? googleLive.finance.promoCreditAvailableCad : 0,
        promoCreditStatus:
          googleLive && googleLive.finance ? googleLive.finance.promoCreditStatus : 'unverified',
        campaign: googleLive && googleLive.campaign ? googleLive.campaign : null,
        deliveryStatus: liveStatus,
        ownerConfirmedPaused,
        pendingIndependentVerification: ownerConfirmedPaused && !pauseVerified,
        pauseVerificationStatus: pauseVerified
          ? 'PAUSED_VERIFIED'
          : ownerConfirmedPaused
            ? 'OWNER_CONFIRMED_PAUSED'
            : pauseEntry && pauseEntry.status
              ? pauseEntry.status
              : 'UNVERIFIED — MAY STILL SPEND',
        ownerPauseNote: pauseEntry ? pauseEntry.note || '' : '',
        ownerConfirmedAt: pauseEntry ? pauseEntry.ownerConfirmedAt || null : null,
        conversionActions:
          googleLive && Array.isArray(googleLive.conversionActions)
            ? googleLive.conversionActions
            : [],
        billingInfo: googleLive && googleLive.billingInfo ? googleLive.billingInfo : null,
        startupFunding: null,
        googlePayForConversionsEligibility: googlePfc || null,
        autoActivationStatus: stopped
          ? `BLOCKED:${holdActive ? 'SETUP_SAFETY_HOLD' : platformStopped ? 'PLATFORM_STOP' : 'OWNER_CONFIRMED_PAUSED'}`
          : ownerPaused
            ? 'BLOCKED:OWNER_CONFIRMED_PAUSED'
            : metrics.performance && metrics.performance.pauseRecommended
              ? 'BLOCKED:PERFORMANCE_SUSPENDED'
              : connected && conversionVerified && authorizedCad > 0
                ? 'ELIGIBLE_PROTECTED'
                : 'PAUSED_OR_BLOCKED',
        suspensionReason: holdActive
          ? 'SETUP_SAFETY_HOLD'
          : ownerPaused
            ? 'owner_confirmed_paused'
            : metrics.performance && metrics.performance.pauseRecommended
              ? 'performance_suspended'
              : googleLive && googleLive.pauseReason
                ? googleLive.pauseReason
                : p.configured
                  ? 'protection_not_verified'
                  : 'credentials_missing',
        lastSyncAt: googleLive ? googleLive.lastSyncAt || null : null,
        lastSuccessSyncAt: googleLive ? googleLive.lastSuccessSyncAt || null : null,
        conversionVerified: conversionVerified === true,
        warnings: googleLive && Array.isArray(googleLive.warnings) ? googleLive.warnings : [],
        excludedFromGrowthStrategy: true,
        ...sequentialFields,
        ...metrics,
      };
    }

    if (p.id === 'bing_ads' || p.id === 'pinterest_ads') {
      const isBing = p.id === 'bing_ads';
      const growthLive = isBing ? growth.bingLive || null : growth.pinterestLive || null;
      const eligibility = isBing
        ? growth.bingEligibility || null
        : growth.pinterestEligibility || null;
      const tracking = isBing ? growth.bingTracking || null : growth.pinterestTracking || null;
      const preparedPlan = isBing
        ? growth.bingCampaignPlan || null
        : growth.pinterestCampaignPlan || null;
      const configuredGrowth =
        p.configured ||
        Boolean(growthLive && growthLive.configured === true) ||
        Boolean(
          eligibility &&
          eligibility.checks &&
          (isBing
            ? eligibility.checks.bingCredentialsConfigured
            : eligibility.checks.pinterestCredentialsConfigured)
        );
      const connected = Boolean(growthLive && growthLive.connected === true);
      const campaignStatus = growthLive && growthLive.campaign ? growthLive.campaign.status : null;
      const deliveryStatus =
        campaignStatus ||
        (ownerPaused ? 'OWNER_CONFIRMED_PAUSED' : preparedPlan ? 'PAUSED_PREPARED' : 'UNVERIFIED');
      const sequentialDailyCad = seqAlloc ? Number(seqAlloc.authorizedDailyCad) || 0 : 0;
      let autoActivationStatus;
      if (stopped) {
        autoActivationStatus = `BLOCKED:${
          holdActive
            ? 'SETUP_SAFETY_HOLD'
            : globalStop
              ? 'GLOBAL_EMERGENCY_STOP'
              : platformStopped
                ? 'PLATFORM_STOP'
                : 'OWNER_CONFIRMED_PAUSED'
        }`;
      } else if (ownerPaused) autoActivationStatus = 'BLOCKED:OWNER_CONFIRMED_PAUSED';
      else if (metrics.performance && metrics.performance.pauseRecommended) {
        autoActivationStatus = 'BLOCKED:PERFORMANCE_SUSPENDED';
      } else if (!configuredGrowth) autoActivationStatus = 'DISABLED_ZERO_SPENDING';
      else if (eligibility && eligibility.readyToActivate === true) {
        autoActivationStatus = 'ELIGIBLE_PROTECTED';
      } else {
        autoActivationStatus = `BLOCKED:${
          eligibility && eligibility.blockers && eligibility.blockers.length
            ? eligibility.blockers[0]
            : 'verification_incomplete'
        }`;
      }
      let suspensionReason;
      if (holdActive) suspensionReason = 'SETUP_SAFETY_HOLD';
      else if (ownerPaused) suspensionReason = 'owner_confirmed_paused';
      else if (platformStopped || globalStop) suspensionReason = 'owner_manual_stop';
      else if (metrics.performance && metrics.performance.pauseRecommended) {
        suspensionReason = 'performance_suspended';
      } else if (growthLive && growthLive.error) suspensionReason = growthLive.error;
      else if (eligibility && eligibility.blockers && eligibility.blockers.length) {
        suspensionReason = eligibility.blockers[0];
      } else if (p.configured) suspensionReason = 'protection_not_verified';
      else suspensionReason = `credentials_missing:${p.missing.join(',')}`;
      const campaignSummary =
        growthLive && growthLive.campaign
          ? growthLive.campaign
          : preparedPlan
            ? {
                name: preparedPlan.campaignName,
                status: 'PAUSED_PREPARED',
                live: false,
                objective: preparedPlan.objective || preparedPlan.objectiveType || null,
              }
            : null;
      return {
        id: p.id,
        name: p.name,
        priority: p.priority,
        sharedGroup: p.sharedGroup,
        connected,
        connectionStatus:
          growthLive && growthLive.connectionStatus
            ? growthLive.connectionStatus
            : p.configured
              ? 'NOT_SYNCHRONIZED'
              : 'NOT_CONFIGURED',
        protectionStatus: connected ? 'UNVERIFIED' : 'UNVERIFIED',
        authorizedDailyBudgetCad: sequentialDailyCad,
        authorizedDailyBudgetUsd:
          sequentialDailyCad > 0 && fxRate > 0
            ? round2(convertCadToUsd(sequentialDailyCad, fxRate))
            : 0,
        sharedAllocationUsd: Math.max(0, Number(channels[p.channel]) || 0),
        actualSpendTodayCad: metrics.actualExpenditureTodayCad,
        actualSpendMonthCad: metrics.actualExpenditureMonthCad,
        outstandingLiabilitiesCad: 0,
        promoCreditAvailableCad: 0,
        promoCreditStatus: 'unverified',
        campaign: campaignSummary,
        campaignPlan: preparedPlan || null,
        deliveryStatus,
        ownerConfirmedPaused,
        pendingIndependentVerification: ownerConfirmedPaused && !pauseVerified,
        pauseVerificationStatus: pauseVerified
          ? 'PAUSED_VERIFIED'
          : ownerConfirmedPaused
            ? 'OWNER_CONFIRMED_PAUSED'
            : pauseEntry && pauseEntry.status
              ? pauseEntry.status
              : 'UNVERIFIED — MAY STILL SPEND',
        ownerPauseNote: pauseEntry ? pauseEntry.note || '' : '',
        ownerConfirmedAt: pauseEntry ? pauseEntry.ownerConfirmedAt || null : null,
        conversionActions: [],
        conversionTracking: tracking,
        billingInfo: growthLive && growthLive.account ? growthLive.account : null,
        startupFunding: null,
        eligibility,
        bingEligibility: isBing ? eligibility : null,
        pinterestEligibility: isBing ? null : eligibility,
        metaEligibility: null,
        googlePayForConversionsEligibility: null,
        autoActivationStatus,
        suspensionReason,
        lastSyncAt: growthLive && growthLive.checkedAt ? growthLive.checkedAt : null,
        lastSuccessSyncAt:
          connected && growthLive && growthLive.checkedAt ? growthLive.checkedAt : null,
        conversionVerified: Boolean(tracking && tracking.verified === true),
        warnings:
          growthLive && growthLive.error
            ? [String(growthLive.error).slice(0, 200)]
            : p.configured
              ? []
              : [`Missing credentials: ${p.missing.join(', ')}`],
        excludedFromGrowthStrategy: false,
        fundingSource: seqAlloc ? seqAlloc.fundingSource : 'NONE',
        ...sequentialFields,
        ...metrics,
      };
    }

    if (p.id === 'meta_ads') {
      const configuredMeta =
        p.configured ||
        Boolean(
          metaLive && metaLive.connectionStatus && metaLive.connectionStatus !== 'NOT_CONFIGURED'
        );
      const metaConnected = Boolean(
        metaLive && metaLive.connectionStatus === 'CONNECTED_AND_VERIFIED'
      );
      const metaCampaignStatus = metaLive && metaLive.campaign ? metaLive.campaign.status : null;
      const deliveryStatus =
        metaCampaignStatus || (ownerPaused ? 'OWNER_CONFIRMED_PAUSED' : 'UNVERIFIED');
      const protectionStatus =
        metaLive && metaLive.protectionStatus ? metaLive.protectionStatus : 'UNVERIFIED';
      const authorizedUsd =
        stopped || ownerPaused ? 0 : configuredMeta ? Math.max(0, Number(channels.meta) || 0) : 0;
      const authorizedCad =
        authorizedUsd > 0 && fxRate > 0 ? convertUsdToCad(authorizedUsd, fxRate) : 0;
      let autoActivationStatus;
      if (stopped) {
        autoActivationStatus = `BLOCKED:${
          holdActive
            ? 'SETUP_SAFETY_HOLD'
            : globalStop
              ? 'GLOBAL_EMERGENCY_STOP'
              : platformStopped
                ? 'PLATFORM_STOP'
                : 'OWNER_CONFIRMED_PAUSED'
        }`;
      } else if (ownerPaused) autoActivationStatus = 'BLOCKED:OWNER_CONFIRMED_PAUSED';
      else if (metrics.performance && metrics.performance.pauseRecommended) {
        autoActivationStatus = 'BLOCKED:PERFORMANCE_SUSPENDED';
      } else if (!configuredMeta) autoActivationStatus = 'DISABLED_ZERO_SPENDING';
      else if (metaConnected && metaConversionVerified && authorizedUsd > 0) {
        autoActivationStatus = 'ELIGIBLE_PROTECTED';
      } else autoActivationStatus = 'PAUSED_OR_BLOCKED';
      let suspensionReason;
      if (holdActive) suspensionReason = 'SETUP_SAFETY_HOLD';
      else if (ownerPaused) suspensionReason = 'owner_confirmed_paused';
      else if (platformStopped || globalStop) suspensionReason = 'owner_manual_stop';
      else if (metrics.performance && metrics.performance.pauseRecommended) {
        suspensionReason = 'performance_suspended';
      } else if (metaLive && metaLive.pauseReason) suspensionReason = metaLive.pauseReason;
      else if (p.configured) suspensionReason = 'protection_not_verified';
      else suspensionReason = `credentials_missing:${p.missing.join(',')}`;
      return {
        id: p.id,
        name: p.name,
        priority: p.priority,
        sharedGroup: p.sharedGroup,
        connected: metaConnected,
        connectionStatus:
          metaLive && metaLive.connectionStatus
            ? metaLive.connectionStatus
            : p.configured
              ? 'NOT_SYNCHRONIZED'
              : 'NOT_CONFIGURED',
        protectionStatus,
        authorizedDailyBudgetUsd: authorizedUsd,
        authorizedDailyBudgetCad: authorizedCad,
        sharedAllocationUsd: Math.max(0, Number(channels.meta) || 0),
        actualSpendTodayCad: metrics.actualExpenditureTodayCad,
        actualSpendMonthCad: metrics.actualExpenditureMonthCad,
        outstandingLiabilitiesCad: 0,
        promoCreditAvailableCad: 0,
        promoCreditStatus: 'unverified',
        campaign: metaLive && metaLive.campaign ? metaLive.campaign : null,
        deliveryStatus,
        ownerConfirmedPaused,
        pendingIndependentVerification: ownerConfirmedPaused && !pauseVerified,
        pauseVerificationStatus: pauseVerified
          ? 'PAUSED_VERIFIED'
          : ownerConfirmedPaused
            ? 'OWNER_CONFIRMED_PAUSED'
            : pauseEntry && pauseEntry.status
              ? pauseEntry.status
              : 'UNVERIFIED — MAY STILL SPEND',
        ownerPauseNote: pauseEntry ? pauseEntry.note || '' : '',
        ownerConfirmedAt: pauseEntry ? pauseEntry.ownerConfirmedAt || null : null,
        conversionActions: [],
        metaPixelConfigured: Boolean(metaPixelConfigured),
        billingInfo: metaLive && metaLive.account ? metaLive.account : null,
        startupFunding: startupFunding || null,
        metaEligibility: metaEligibility || null,
        googlePayForConversionsEligibility: null,
        autoActivationStatus,
        suspensionReason,
        lastSyncAt: metaLive ? metaLive.lastSyncAt || null : null,
        lastSuccessSyncAt: metaLive ? metaLive.lastSuccessSyncAt || null : null,
        conversionVerified: metaConversionVerified === true,
        warnings:
          metaLive && Array.isArray(metaLive.warnings) && metaLive.warnings.length
            ? metaLive.warnings
            : p.configured
              ? []
              : [`Missing credentials: ${p.missing.join(', ')}`],
        ...sequentialFields,
        ...metrics,
      };
    }

    const channelKey = p.channel;
    return {
      id: p.id,
      name: p.name,
      priority: p.priority,
      sharedGroup: p.sharedGroup,
      connected: false,
      connectionStatus: p.configured ? 'CONFIGURED_NOT_SYNCED' : 'NOT_CONFIGURED',
      protectionStatus: 'UNVERIFIED',
      authorizedDailyBudgetCad: 0,
      sharedAllocationUsd: Math.max(0, Number(channels[channelKey]) || 0),
      actualSpendTodayCad: metrics.actualExpenditureTodayCad,
      actualSpendMonthCad: metrics.actualExpenditureMonthCad,
      outstandingLiabilitiesCad: 0,
      promoCreditAvailableCad: 0,
      promoCreditStatus: 'unverified',
      campaign: null,
      deliveryStatus: ownerPaused ? 'OWNER_CONFIRMED_PAUSED' : 'UNVERIFIED',
      ownerConfirmedPaused,
      pendingIndependentVerification: ownerConfirmedPaused && !pauseVerified,
      pauseVerificationStatus: pauseVerified
        ? 'PAUSED_VERIFIED'
        : ownerConfirmedPaused
          ? 'OWNER_CONFIRMED_PAUSED'
          : 'UNVERIFIED — MAY STILL SPEND',
      ownerPauseNote: pauseEntry ? pauseEntry.note || '' : '',
      ownerConfirmedAt: pauseEntry ? pauseEntry.ownerConfirmedAt || null : null,
      conversionActions: [],
      billingInfo: null,
      startupFunding: null,
      metaEligibility: null,
      googlePayForConversionsEligibility: null,
      autoActivationStatus: 'DISABLED_ZERO_SPENDING',
      suspensionReason: p.configured
        ? 'ad_controller_not_verified'
        : `credentials_missing:${p.missing.join(',')}`,
      lastSyncAt: null,
      lastSuccessSyncAt: null,
      conversionVerified: conversionVerified === true,
      warnings: p.configured ? [] : [`Missing credentials: ${p.missing.join(', ')}`],
      ...sequentialFields,
      ...metrics,
    };
  });
}

function evaluateAutomaticActivation({
  platformState,
  fund,
  safetyControl,
  conversionVerified,
  campaignApproved = true,
  fundingConfirmed = true,
  apiVerified = true,
  minBudgetSatisfied = true,
  performance = null,
  startupFunding = null,
}) {
  const reasons = [];
  if (isPlatformSafetyHoldActive(safetyControl, platformState.id)) {
    reasons.push('SETUP_SAFETY_HOLD');
  }
  if (safetyControl && safetyControl.globalEmergencyStop === true)
    reasons.push('GLOBAL_EMERGENCY_STOP');
  if (isPlatformStopped(safetyControl, platformState.id)) reasons.push('OWNER_MANUAL_STOP');
  if (
    isPlatformOwnerPaused(safetyControl, platformState.id) ||
    platformState.ownerConfirmedPaused === true
  ) {
    reasons.push('OWNER_CONFIRMED_PAUSED');
  }
  if (performance && performance.pauseRecommended === true) reasons.push('PERFORMANCE_SUSPENDED');
  const startupActive = Boolean(
    startupFunding && startupFunding.active === true && startupFunding.ownerApproved === true
  );
  if (!startupActive && (!fundingConfirmed || fund.confirmedEligibleRevenueUsd <= 0))
    reasons.push('FUNDING_UNCONFIRMED');
  if (!platformState.connected || !apiVerified) reasons.push('PROTECTION_DISCONNECTED');
  if (!conversionVerified) reasons.push('CONVERSION_TRACKING_NOT_VERIFIED');
  if (!campaignApproved) reasons.push('CAMPAIGN_NOT_APPROVED');
  if (!minBudgetSatisfied) reasons.push('MIN_BUDGET_NOT_SATISFIED');
  if (
    !startupActive &&
    Number(platformState.authorizedDailyBudgetCad) <= 0 &&
    Number(fund.googleAuthorizedDailyBudgetCad) <= 0 &&
    Number(platformState.authorizedDailyBudgetUsd) <= 0
  ) {
    reasons.push('INSUFFICIENT_FUNDING');
  }
  return { eligible: reasons.length === 0, reasons };
}

function watchdogEvaluate({ central, googleLive, nowMs = Date.now(), maxAgeMs = 15 * 60 * 1000 }) {
  const warnings = [];
  if (!central || !central.lastSyncAt) warnings.push('central_fund_never_synced');
  else if (nowMs - Date.parse(central.lastSyncAt) > maxAgeMs)
    warnings.push('central_fund_sync_stale');
  if (!googleLive || googleLive.connectionStatus !== 'CONNECTED_AND_VERIFIED') {
    warnings.push('google_ads_protection_not_connected_verified');
  }
  if (central && central.safetyHoldActive !== true) {
    warnings.push('safety_hold_not_active');
  }
  return { healthy: warnings.length === 0, warnings };
}

function aggregateMonthSpend(days, monthKey, todayKey) {
  const spendByPlatform = { google: 0, meta: 0, linkedin: 0, tiktok: 0 };
  const spendTodayByPlatform = { google: 0, meta: 0, linkedin: 0, tiktok: 0 };
  for (const day of Array.isArray(days) ? days : []) {
    const date = String(day.date || '');
    if (!date.startsWith(monthKey)) continue;
    const byChannel =
      day.spendByChannel && typeof day.spendByChannel === 'object' ? day.spendByChannel : {};
    for (const channel of CHANNELS) {
      const amount = Math.max(0, Number(byChannel[channel]) || 0);
      spendByPlatform[channel] = round2(spendByPlatform[channel] + amount);
      if (date === todayKey) {
        spendTodayByPlatform[channel] = round2(spendTodayByPlatform[channel] + amount);
      }
    }
  }
  return { spendByPlatform, spendTodayByPlatform };
}

async function syncCentralAdvertisingFund({
  db,
  env = process.env,
  nowMs = Date.now(),
  trigger = 'manual',
  notify,
  metaClient = metaAdsClient,
  metaController = metaAdsController,
  resolveRuntimeSecrets = resolveSecretsIntoEnv,
} = {}) {
  if (!db) throw new Error('Firestore db required');
  let effectiveEnv = env;
  let runtimeSecretsResolved = [];
  try {
    const resolved = await resolveRuntimeSecrets(env, [
      'META_ADS_ACCESS_TOKEN',
      'META_AD_ACCOUNT_ID',
      'META_PIXEL_ID',
      'META_DATASET_ID',
      'META_CAPI_TOKEN',
      'META_APP_ID',
      'META_APP_SECRET',
      'META_PAGE_ID',
      'FACEBOOK_PAGE_ID',
      'META_BUSINESS_ID',
      'META_GRAPH_API_VERSION',
      'WHATSAPP_BUSINESS_ACCOUNT_ID',
      'WHATSAPP_ACCESS_TOKEN',
      'WHATSAPP_VERIFY_TOKEN',
      'THREADS_ACCESS_TOKEN',
      'THREADS_USER_ID',
      'BING_ADS_CLIENT_ID',
      'BING_ADS_CLIENT_SECRET',
      'BING_ADS_REFRESH_TOKEN',
      'BING_ADS_DEVELOPER_TOKEN',
      'BING_ADS_CUSTOMER_ID',
      'BING_ADS_ACCOUNT_ID',
      'BING_UET_TAG_ID',
      'PINTEREST_ACCESS_TOKEN',
      'PINTEREST_AD_ACCOUNT_ID',
      'PINTEREST_TAG_ID',
      'PINTEREST_CAPI_TOKEN',
    ]);
    if (resolved && resolved.env) effectiveEnv = resolved.env;
    runtimeSecretsResolved = (resolved && resolved.resolved) || [];
  } catch {
    effectiveEnv = env;
  }
  const { FieldValue } = require('firebase-admin/firestore');
  const { logAudit } = require('./auditLog');
  const asOf = new Date(nowMs).toISOString().slice(0, 10);
  const monthKey = asOf.slice(0, 7);
  const collection = db.collection(COLLECTION);

  // Run Google Ads protection controller (fail-closed, respects safety hold).
  let googleSync = null;
  try {
    googleSync = await syncGoogleAdsProtection({ db, env, nowMs, notify });
  } catch (err) {
    googleSync = { ok: false, error: safeError(err) };
  }

  const [
    settingsSnap,
    daysSnap,
    accountingSnap,
    safetyControl,
    googleLiveSnap,
    previousMetaLiveSnap,
    startupSnap,
    metaControlSnap,
    metaAccountingSnap,
    bingControlSnap,
    bingAccountingSnap,
    pinterestControlSnap,
    pinterestAccountingSnap,
  ] = await Promise.all([
    collection.doc('settings').get(),
    collection.where('date', '<=', asOf).orderBy('date', 'desc').limit(31).get(),
    collection.doc('google_ads_accounting').get(),
    getSafetyControl(db),
    collection.doc('google_ads_live_state').get(),
    collection.doc('meta_ads_live_state').get(),
    collection.doc('meta_startup_funding').get(),
    collection.doc('meta_ads_control').get(),
    collection.doc('meta_ads_accounting').get(),
    collection.doc('bing_ads_control').get(),
    collection.doc('bing_ads_accounting').get(),
    collection.doc('pinterest_ads_control').get(),
    collection.doc('pinterest_ads_accounting').get(),
  ]);
  const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
  const days = daysSnap.docs.map((d) => d.data());
  const accounting = accountingSnap.exists ? accountingSnap.data() || {} : {};
  const googleLive = googleLiveSnap.exists ? googleLiveSnap.data() || null : null;
  const previousMetaLive = previousMetaLiveSnap.exists ? previousMetaLiveSnap.data() || null : null;
  const startupDoc = startupSnap.exists ? startupSnap.data() || {} : {};
  const metaControl = metaControlSnap.exists ? metaControlSnap.data() || {} : {};
  const metaAccounting = metaAccountingSnap.exists ? metaAccountingSnap.data() || {} : {};
  const bingControl = bingControlSnap.exists ? bingControlSnap.data() || {} : {};
  const bingAccounting = bingAccountingSnap.exists ? bingAccountingSnap.data() || {} : {};
  const pinterestControl = pinterestControlSnap.exists ? pinterestControlSnap.data() || {} : {};
  const pinterestAccounting = pinterestAccountingSnap.exists
    ? pinterestAccountingSnap.data() || {}
    : {};
  const explicitMetaAccountId = String(effectiveEnv.META_AD_ACCOUNT_ID || '').replace(/\D/g, '');

  const guard = budgetStatus(settings, days, asOf);
  const platforms = discoverPlatforms(effectiveEnv);
  const conversionVerified = conversionTrackingVerified(effectiveEnv, accounting);
  const metaTracking = metaConversionTrackingStatus(effectiveEnv, metaAccounting);
  let metaConversionVerified = metaTracking.verified;
  const bingTracking = bingConversionTrackingStatus(effectiveEnv, bingAccounting);
  const pinterestTracking = pinterestConversionTrackingStatus(effectiveEnv, pinterestAccounting);
  let metaDiscovery = null;
  if (
    String(effectiveEnv.META_ADS_ACCESS_TOKEN || '').trim() &&
    !String(effectiveEnv.META_AD_ACCOUNT_ID || '').trim() &&
    typeof metaClient.discoverAdAccount === 'function'
  ) {
    try {
      const discovered = await metaClient.discoverAdAccount({
        accessToken: effectiveEnv.META_ADS_ACCESS_TOKEN,
        apiVersion: effectiveEnv.META_API_VERSION || metaClient.DEFAULT_META_API_VERSION,
      });
      metaDiscovery = discovered;
      if (discovered && discovered.selectedAccountId) {
        effectiveEnv = {
          ...effectiveEnv,
          META_AD_ACCOUNT_ID: discovered.selectedAccountId,
        };
      }
    } catch (err) {
      metaDiscovery = { error: safeError(err) };
    }
  }

  // Read-only Meta integration discovery (token permissions, Pages/IG,
  // dedicated website dataset/Pixel, CAPI config, WhatsApp, Threads).
  let metaIntegrations = null;
  try {
    metaIntegrations = await discoverMetaIntegrations({ env: effectiveEnv, nowMs });
  } catch (err) {
    metaIntegrations = {
      checkedAt: new Date(nowMs).toISOString(),
      configured: false,
      status: 'BLOCKED',
      blockers: ['meta_integration_discovery_failed'],
      missingSecrets: [],
      error: safeError(err),
    };
  }
  if (metaIntegrations && metaIntegrations.websiteDataset && metaIntegrations.websiteDataset.id) {
    metaTracking.pixelConfigured = true;
    metaTracking.pixelId = metaIntegrations.websiteDataset.id;
    metaTracking.datasetId = metaIntegrations.websiteDataset.id;
    metaTracking.capiConfigured = Boolean(
      metaIntegrations.capi && metaIntegrations.capi.configured
    );
    metaTracking.stripePurchaseTrackingVerified =
      metaTracking.stripePurchaseTrackingVerified === true;
    metaTracking.verified =
      metaAccounting.metaConversionTrackingVerified === true ||
      (metaTracking.pixelConfigured &&
        metaTracking.capiConfigured &&
        metaTracking.stripePurchaseTrackingVerified);
    metaConversionVerified = metaTracking.verified;
  }

  let fxUsdCad = resolveFxRate({ googleLive, fxUsdCad: 0 });
  if (!(fxUsdCad > 0)) {
    try {
      const { getFxRates } = require('./financeLedger');
      const rates = await getFxRates();
      const rate = Number(rates && rates.CAD);
      if (Number.isFinite(rate) && rate > 0) fxUsdCad = rate;
    } catch {
      fxUsdCad = 0;
    }
  }

  // Confirmed Stripe purchase ledger docs (dedupe handled in performance module).
  let revenueDocs = [];
  try {
    const snap = await db.collection('revenue_ledger').limit(500).get();
    revenueDocs = snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
  } catch {
    revenueDocs = [];
  }
  const { spendByPlatform, spendTodayByPlatform } = aggregateMonthSpend(days, monthKey, asOf);
  const performance = computeAdvertisingPerformance({
    purchaseDocs: revenueDocs,
    spendByPlatform,
    spendTodayByPlatform,
    fxUsdCad,
    periodStartMs: Date.parse(`${monthKey}-01T00:00:00Z`),
    plan: 'pro',
  });

  // Meta read-only account context (only when Meta Ads credentials exist).
  const metaConfig = metaClient.getMetaAdsConfig(effectiveEnv);
  let metaLiveInput = null;
  let metaSubmission = {
    ok: false,
    submitted: false,
    activeAllowed: false,
    requestedStatus: 'PAUSED',
    blocked: 'meta_ads_credentials_missing',
    error: null,
  };
  let metaAccountSnapshot = null;
  let metaFundingDetails = null;
  let metaMinimumBudgets = [];
  let metaTokenMetadata = null;
  let metaTokenHealth = metaAdsClient.evaluateMetaTokenHealth(null, { nowMs });
  if (metaConfig.configured) {
    try {
      metaAccountSnapshot = await metaClient.readAccountSnapshot(metaConfig);
      if (
        metaAccounting.taxesAndFeesVerified === true &&
        (!metaAccounting.accountId ||
          String(metaAccounting.accountId).replace(/\D/g, '') ===
            String(metaAccountSnapshot.accountId || metaConfig.adAccountId))
      ) {
        metaAccountSnapshot = {
          ...metaAccountSnapshot,
          taxesAndFeesVerified: true,
          taxesAndFeesCad: Math.max(0, Number(metaAccounting.taxesAndFeesCad) || 0),
        };
      }
      if (typeof metaClient.readTokenMetadata === 'function') {
        try {
          metaTokenMetadata = await metaClient.readTokenMetadata(metaConfig);
          metaTokenHealth = metaAdsClient.evaluateMetaTokenHealth(metaTokenMetadata, { nowMs });
        } catch {
          metaTokenMetadata = null;
          metaTokenHealth = metaAdsClient.evaluateMetaTokenHealth(null, { nowMs });
        }
      }
      try {
        metaFundingDetails = await metaClient.readFundingDetails(metaConfig);
        if (metaFundingDetails && metaFundingDetails.accessible) {
          metaAccountSnapshot = {
            ...metaAccountSnapshot,
            coupons: metaFundingDetails.coupons || [],
            fundingDetails: metaFundingDetails,
          };
        }
      } catch {
        /* best effort billing detail */
      }
      try {
        metaMinimumBudgets = await metaClient.readMinimumBudgets(metaConfig);
      } catch {
        metaMinimumBudgets = [];
      }
      const campaignState = await metaClient.readCampaignState(metaConfig, {
        campaignName: META_CAMPAIGN_NAME,
      });
      const metaSpend =
        campaignState && campaignState.found && campaignState.campaign
          ? await metaClient.readCampaignSpend(metaConfig, {
              campaignId: campaignState.campaign.id,
              nowMs,
              timeZone: metaAccountSnapshot.timeZone,
            })
          : null;
      metaLiveInput = {
        connected: true,
        account: metaAccountSnapshot,
        campaignFound: Boolean(campaignState && campaignState.found),
        campaign: campaignState && campaignState.campaign ? campaignState.campaign : null,
        matches: campaignState ? campaignState.matches : 0,
        spend: metaSpend,
        fundingDetails: metaFundingDetails,
      };
    } catch (err) {
      metaLiveInput = { connected: false, error: safeError(err) };
    }
  }

  // Microsoft Bing Ads + Pinterest read-only live context (only when configured).
  const bingConfig = bingAdsClient.getBingAdsConfig(effectiveEnv);
  let bingLiveInput = null;
  if (bingConfig.configured) {
    try {
      bingLiveInput = await bingAdsClient.readLiveState(bingConfig, {
        campaignName: BING_CAMPAIGN_NAME,
        nowMs,
      });
    } catch (err) {
      bingLiveInput = {
        connected: false,
        configured: true,
        connectionStatus: 'CONNECTION_FAILED',
        error: safeError(err),
        account: null,
        campaigns: [],
        campaignFound: false,
        campaign: null,
        matches: 0,
        tokenHealth: bingAdsClient.evaluateBingTokenHealth({
          configured: true,
          tokenValid: false,
          error: safeError(err),
        }),
      };
    }
  }
  const pinterestConfig = pinterestAdsClient.getPinterestAdsConfig(effectiveEnv);
  let pinterestLiveInput = null;
  if (pinterestConfig.configured) {
    try {
      pinterestLiveInput = await pinterestAdsClient.readLiveState(pinterestConfig, {
        campaignName: PINTEREST_CAMPAIGN_NAME,
        nowMs,
      });
    } catch (err) {
      pinterestLiveInput = {
        connected: false,
        configured: true,
        connectionStatus: 'CONNECTION_FAILED',
        error: safeError(err),
        account: null,
        campaigns: [],
        conversionTags: [],
        campaignFound: false,
        campaign: null,
        matches: 0,
        tokenHealth: pinterestAdsClient.evaluatePinterestTokenHealth({
          configured: true,
          tokenValid: false,
          nowMs,
          error: safeError(err),
        }),
      };
    }
  }
  const bingTokenHealth = bingLiveInput
    ? bingLiveInput.tokenHealth
    : bingAdsClient.evaluateBingTokenHealth({ configured: false });
  const pinterestTokenHealth = pinterestLiveInput
    ? pinterestLiveInput.tokenHealth
    : pinterestAdsClient.evaluatePinterestTokenHealth({ configured: false });
  const bingLiveForState = bingLiveInput;
  const pinterestLiveForState = pinterestLiveInput;
  const promoStatusSnapshot = settings.promoStatus || settings.launchPromo || null;
  const bingCampaignPlan = buildBingCampaignPlan(
    getDefaultBingCampaignConfig(),
    promoStatusSnapshot,
    nowMs
  );
  const pinterestCampaignPlan = buildPinterestCampaignPlan(
    getDefaultPinterestCampaignConfig(),
    promoStatusSnapshot,
    nowMs
  );

  if (!metaAccountSnapshot && metaAccounting.taxesAndFeesVerified === true) {
    metaAccountSnapshot = {
      taxesAndFeesVerified: true,
      taxesAndFeesCad: Math.max(0, Number(metaAccounting.taxesAndFeesCad) || 0),
      source: 'owner_confirmed_meta_accounting',
    };
  }
  const startupFunding = evaluateStartupFunding({
    startup: startupDoc,
    metaAccount: metaAccountSnapshot,
    minimumBudgets: metaMinimumBudgets,
    fxUsdCad,
    nowMs,
  });

  const metaAccountVerifiedByOwner = Boolean(
    metaConfig.configured &&
    explicitMetaAccountId &&
    metaControl.accountVerifiedByOwner === true &&
    String(metaControl.verifiedAdAccountId || '').replace(/\D/g, '') === explicitMetaAccountId
  );
  const metaAccountReadyForPausedSubmission = Boolean(
    metaConfig.configured &&
    explicitMetaAccountId &&
    explicitMetaAccountId ===
      String((metaAccountSnapshot && metaAccountSnapshot.accountId) || '') &&
    metaAccountVerifiedByOwner &&
    metaLiveInput &&
    metaLiveInput.connected &&
    metaLiveInput.account &&
    (metaLiveInput.account.accountStatus === 1 ||
      String(metaLiveInput.account.accountStatus || '').toUpperCase() === 'ACTIVE') &&
    ['CAD', 'USD'].includes(String(metaLiveInput.account.currency || '').toUpperCase()) &&
    startupFunding.accountVerified === true &&
    Number(startupFunding.minimumDailyBudgetCad) > 0 &&
    startupFunding.taxesAndFeesVerified === true &&
    startupFunding.taxesAndFeesWithinCap === true
  );

  if (metaConfig.configured && metaLiveInput && metaLiveInput.connected) {
    if (metaLiveInput.campaignFound) {
      const existingCampaign = metaLiveInput.campaign;
      metaSubmission = {
        ok: true,
        submitted: true,
        created: false,
        duplicatePrevented: true,
        activeAllowed: false,
        requestedStatus: 'PAUSED',
        campaignId: existingCampaign ? existingCampaign.id : null,
        status: existingCampaign ? existingCampaign.status : null,
        pausedVerified:
          Boolean(existingCampaign) &&
          String(existingCampaign.status || '').toUpperCase() === 'PAUSED',
        campaign: existingCampaign || null,
        error: null,
      };
    } else {
      if (metaAccountReadyForPausedSubmission && typeof metaClient.createCampaign === 'function') {
        try {
          metaSubmission = await submitPausedMetaCampaign({
            config: metaConfig,
            client: metaClient,
            allowCreate: true,
            accountVerified: true,
          });
          if (metaSubmission && metaSubmission.submitted && metaSubmission.campaign) {
            metaLiveInput = {
              ...metaLiveInput,
              campaignFound: true,
              campaign: metaSubmission.campaign,
              matches: 1,
            };
          }
        } catch (err) {
          metaSubmission = {
            ok: false,
            submitted: false,
            activeAllowed: false,
            requestedStatus: 'PAUSED',
            error: safeError(err),
          };
        }
      } else {
        let blocked = 'meta_account_not_verified_for_submission';
        if (!explicitMetaAccountId) blocked = 'meta_ad_account_id_not_explicit';
        else if (!metaAccountVerifiedByOwner) blocked = 'meta_account_not_verified_by_owner';
        else if (!startupFunding.accountVerified) blocked = 'meta_account_unverified';
        else if (!startupFunding.taxesAndFeesVerified) blocked = 'meta_taxes_and_fees_unverified';
        else if (!startupFunding.taxesAndFeesWithinCap) {
          blocked = 'meta_lifetime_budget_not_verified_within_ca10';
        }
        metaSubmission = {
          ok: false,
          submitted: false,
          activeAllowed: false,
          requestedStatus: 'PAUSED',
          blocked,
          error: null,
        };
      }
    }
  } else if (metaLiveInput && !metaLiveInput.connected && metaConfig.configured) {
    metaSubmission = {
      ok: false,
      submitted: false,
      activeAllowed: false,
      requestedStatus: 'PAUSED',
      blocked: 'meta_read_failed',
      error: metaLiveInput.error || null,
    };
  }

  const metaPageId = String(
    effectiveEnv.META_PAGE_ID || effectiveEnv.FACEBOOK_PAGE_ID || ''
  ).trim();
  const metaPixelId = String(
    effectiveEnv.META_DATASET_ID ||
      effectiveEnv.META_PIXEL_ID ||
      (metaIntegrations && metaIntegrations.websiteDataset && metaIntegrations.websiteDataset.id) ||
      ''
  ).trim();
  if (
    metaConfig.configured &&
    metaLiveInput &&
    metaLiveInput.connected &&
    metaAccountReadyForPausedSubmission &&
    metaConversionVerified &&
    /^\d{10,20}$/.test(metaPixelId) &&
    /^\d{5,20}$/.test(metaPageId) &&
    metaSubmission &&
    metaSubmission.campaignId &&
    typeof submitPausedMetaHierarchy === 'function'
  ) {
    try {
      const hierarchyResult = await submitPausedMetaHierarchy({
        config: metaConfig,
        client: metaClient,
        allowCreate: true,
        accountVerified: true,
        trackingVerified: true,
        pageId: metaPageId,
        pixelId: metaPixelId,
        promo: promoStatusSnapshot,
        nowMs,
      });
      metaSubmission = {
        ...metaSubmission,
        ...hierarchyResult,
        campaign: metaSubmission.campaign || metaLiveInput.campaign || null,
      };
      if (hierarchyResult.campaignId && (!metaLiveInput.campaign || !metaLiveInput.campaignFound)) {
        metaLiveInput = {
          ...metaLiveInput,
          campaignFound: true,
          campaign: metaSubmission.campaign || {
            id: hierarchyResult.campaignId,
            name: META_CAMPAIGN_NAME,
            status: 'PAUSED',
          },
          matches: 1,
        };
      }
    } catch (err) {
      metaSubmission = {
        ...metaSubmission,
        hierarchyError: safeError(err),
      };
    }
  }

  const provisionalFund = computeCentralFund({
    guard,
    accounting,
    googleLive,
    platforms,
    safetyControl,
    nowMs,
    fxUsdCad,
    performance,
    startupFunding,
  });
  const provisionalMetaLive =
    metaLiveInput && metaLiveInput.connected
      ? {
          connectionStatus: 'CONNECTED_UNVERIFIED',
          protectionStatus: 'UNVERIFIED',
          campaign: metaLiveInput.campaign,
          lastSyncAt: new Date(nowMs).toISOString(),
        }
      : previousMetaLive;
  const provisionalStates = buildPlatformStates({
    guard,
    accounting,
    googleLive,
    platforms,
    safetyControl,
    conversionVerified,
    metaConversionVerified,
    metaLive: provisionalMetaLive,
    metaPixelConfigured: Boolean(metaTracking && metaTracking.pixelConfigured),
    startupFunding,
    performance,
    fxUsdCad,
  });
  const metaPreview = provisionalStates.find((s) => s.id === 'meta_ads') || {};
  const metaConnectedVerified = Boolean(
    metaConfig.configured &&
    metaLiveInput &&
    metaLiveInput.connected &&
    metaLiveInput.account &&
    metaLiveInput.campaignFound &&
    metaLiveInput.spend &&
    metaLiveInput.spend.dataComplete === true
  );
  const metaCampaignStatus =
    metaLiveInput && metaLiveInput.campaign
      ? metaLiveInput.campaign.status
      : previousMetaLive && previousMetaLive.campaign
        ? previousMetaLive.campaign.status
        : 'UNKNOWN';
  const metaAuthorizedUsd = Math.max(0, Number(guard.channels && guard.channels.meta) || 0);
  const metaMinBudgetUsd = 5;
  const metaFunding = {
    fundingConfirmed: Boolean(provisionalFund.fundingConfirmed || startupFunding.active),
    net20AllowanceAvailable: metaAuthorizedUsd > 0,
    availableUsd: metaAuthorizedUsd,
    minBudgetSatisfied:
      startupFunding.active === true ? true : metaAuthorizedUsd >= metaMinBudgetUsd,
  };
  const metaOperation = evaluateCampaignOperatingRule({
    platformId: 'meta_ads',
    safetyControl,
    apiVerified: Boolean(
      metaConfig.configured &&
      metaLiveInput &&
      metaLiveInput.connected &&
      metaLiveInput.account &&
      metaLiveInput.campaignFound
    ),
    connectionVerified: metaConnectedVerified,
    protectionVerified: metaConnectedVerified,
    conversionVerified: metaConversionVerified,
    campaignApproved: metaControl.campaignApprovedByOwner === true,
    funding: metaFunding,
    startupFunding,
    performance: performance.byPlatform.meta,
    liveStatus: metaCampaignStatus,
    lastSuspensionWasSystem: Boolean(
      previousMetaLive &&
      previousMetaLive.protectionPaused === true &&
      previousMetaLive.ownerManualPause !== true
    ),
  });
  let budgetTarget = null;
  if (
    metaConfig.configured &&
    metaLiveInput &&
    metaLiveInput.account &&
    metaOperation.desiredStatus === 'ACTIVE'
  ) {
    const currency = String(metaLiveInput.account.currency || 'CAD').toUpperCase();
    if (
      metaOperation.fundingSource === 'STARTUP' &&
      Number(startupFunding.fixedLifetimeSpendLimitCad) > 0
    ) {
      const amount =
        currency === 'USD' && fxUsdCad > 0
          ? round2(Number(startupFunding.fixedLifetimeSpendLimitCad) / fxUsdCad)
          : Number(startupFunding.fixedLifetimeSpendLimitCad);
      budgetTarget = {
        type: 'lifetime',
        amount,
        currency,
        endTime: startupFunding.endDate,
      };
    } else if (metaOperation.fundingSource === 'NET20' && metaAuthorizedUsd > 0) {
      const amount =
        currency === 'CAD' && fxUsdCad > 0
          ? convertUsdToCad(metaAuthorizedUsd, fxUsdCad)
          : metaAuthorizedUsd;
      budgetTarget = { type: 'daily', amount, currency };
    }
  }
  const metaControlResult = await metaController.applyMetaAdsControl({
    db,
    live: metaLiveInput,
    operationDecision: metaOperation,
    env: effectiveEnv,
    config: metaConfig,
    safetyControl,
    previousState: previousMetaLive,
    nowMs,
    budgetTarget,
    persist: true,
  });
  const metaLive = metaControlResult.state || null;

  const fund = computeCentralFund({
    guard,
    accounting,
    googleLive,
    platforms,
    safetyControl,
    nowMs,
    fxUsdCad,
    performance,
    startupFunding,
  });

  const activeSplit = guard.channelSplit || ACTIVE_DEFAULT_SPLIT;
  const proposedAllocationSimulation = {
    enabled: false,
    approved: false,
    requiresOwnerApproval: true,
    proposedSplit: { google: 0.4, meta: 0.5, linkedin: 0.1, tiktok: 0 },
    activeSplit,
    currentCeiling: simulateProposedAllocation({
      ceilingUsd: guard.ceiling,
      fxUsdCad,
      activeSplit,
      approved: false,
    }),
    atApprovedGlobalCeiling: simulateProposedAllocation({
      ceilingUsd: guard.hardCeilingUsd || 10,
      fxUsdCad,
      activeSplit,
      approved: false,
    }),
  };

  const googlePurchaseAction = (
    googleLive && Array.isArray(googleLive.conversionActions) ? googleLive.conversionActions : []
  ).find((a) => String(a.category || '').toUpperCase() === 'PURCHASE');
  const googleDisplayPfc = assessGoogleDisplayPfcEligibility({
    conversionHistory:
      googleLive && googleLive.conversionHistory
        ? googleLive.conversionHistory
        : { verifiedWithGoogle: false },
    accountEligibility: {
      verifiedWithGoogle: Boolean(
        googleLive && googleLive.connectionStatus === 'CONNECTED_AND_VERIFIED'
      ),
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
    conversionAction: googlePurchaseAction
      ? {
          ...googlePurchaseAction,
          includeInConversions: googlePurchaseAction.includeInConversions !== false,
          storeVisitsIncluded: false,
          storeVisitsExcluded: true,
          verifiedWithGoogle: Boolean(
            googleLive && googleLive.connectionStatus === 'CONNECTED_AND_VERIFIED'
          ),
        }
      : {
          name: 'Resumora Purchase',
          category: 'PURCHASE',
          verifiedWithGoogle: false,
          eligible: false,
        },
    financials: {
      verifiedNetRevenueUsd: Number(guard.monthlyNetUsd) || 0,
      purchases: performance.totals.purchases,
      availableAdvertisingFundsUsd: fund.availableFundsUsd,
    },
    targetCpaUsd: null,
    fxUsdCad,
    safetyHoldActive: isGlobalSafetyHoldActive(safetyControl),
    fundingConfirmed: fund.fundingConfirmed === true,
    ownerApproved: false,
    campaignApproved: false,
    existingCampaignOwnerPaused: true,
  });

  const metaEligibility = evaluateMetaEligibility({
    metaConfig,
    metaAccount:
      (metaLiveInput && metaLiveInput.account) ||
      (metaLive && metaLive.account) ||
      metaAccountSnapshot ||
      null,
    metaControl,
    safetyControl,
    startupFunding,
    conversionTracking: {
      ...metaTracking,
      verified: metaConversionVerified,
    },
    campaign: {
      prepared: true,
      name: META_CAMPAIGN_NAME,
      objective: META_OBJECTIVE,
      conversionEvent: META_CONVERSION_EVENT,
      geo: 'CA',
    },
    net20Funding: metaFunding,
    tokenHealth: metaTokenHealth,
    nowMs,
  });

  // Bing + Pinterest use only the shared 20% verified-net-revenue allowance.
  // Meta startup funds are separate and never transferable.
  const growthNet20Funding = {
    fundingConfirmed: fund.fundingConfirmed === true || Number(fund.availableFundsUsd) > 0,
    net20AllowanceAvailable: Number(fund.availableFundsUsd) > 0,
    availableUsd: Math.max(0, Number(fund.availableFundsUsd) || 0),
    availableCad:
      fxUsdCad > 0
        ? convertUsdToCad(Math.max(0, Number(fund.availableFundsUsd) || 0), fxUsdCad)
        : null,
    metaStartupFundsTransferable: false,
  };
  const bingEligibility = evaluateBingEligibility({
    bingConfig,
    bingAccount: (bingLiveForState && bingLiveForState.account) || {
      id: bingAccounting.accountId || bingConfig.accountId || '',
      currency: bingAccounting.accountCurrency || bingControl.verifiedAccountCurrency || '',
      taxesAndFeesVerified: bingAccounting.taxesAndFeesVerified === true,
    },
    bingControl,
    bingAccounting,
    safetyControl,
    conversionTracking: bingTracking,
    campaign: {
      prepared: true,
      name: BING_CAMPAIGN_NAME,
      objective: BING_OBJECTIVE,
      conversionEvent: 'purchase',
      geo: 'CA',
    },
    net20Funding: growthNet20Funding,
    tokenHealth: bingTokenHealth,
    fxUsdCad,
    nowMs,
  });
  const pinterestEligibility = evaluatePinterestEligibility({
    pinterestConfig,
    pinterestAccount: (pinterestLiveForState && pinterestLiveForState.account) || {
      id: pinterestAccounting.accountId || pinterestConfig.adAccountId || '',
      currency:
        pinterestAccounting.accountCurrency || pinterestControl.verifiedAccountCurrency || '',
      taxesAndFeesVerified: pinterestAccounting.taxesAndFeesVerified === true,
    },
    pinterestControl,
    pinterestAccounting,
    safetyControl,
    conversionTracking: pinterestTracking,
    campaign: {
      prepared: true,
      name: PINTEREST_CAMPAIGN_NAME,
      objective: PINTEREST_OBJECTIVE,
      conversionEvent: 'checkout',
      geo: 'CA',
    },
    net20Funding: growthNet20Funding,
    tokenHealth: pinterestTokenHealth,
    fxUsdCad,
    nowMs,
  });

  const metaStartupAuthorization = {
    active:
      startupFunding.active === true &&
      startupFunding.ownerApproved === true &&
      metaControl.campaignApprovedByOwner === true,
    ownerApproved: metaControl.campaignApprovedByOwner === true,
    availableCad: Math.max(0, Number(startupFunding.availableCad) || 0),
    remainingLifetimeCad: Math.max(
      0,
      (Number(startupFunding.fixedLifetimeSpendLimitCad) || 0) -
        (Number(startupFunding.spentCad) || 0)
    ),
  };
  const sequentialAllocation = evaluateSequentialAllocation({
    platforms: [
      {
        id: 'bing_ads',
        eligible: bingEligibility.readyToActivate === true,
        minimumDailyBudgetCad:
          Number(
            bingControl.verifiedMinimumDailyBudgetCad ?? bingAccounting.minimumDailyBudgetCad
          ) || 0,
      },
      {
        id: 'meta_ads',
        eligible: metaEligibility.readyToActivate === true,
        minimumDailyBudgetCad: Number(startupFunding.minimumDailyBudgetCad) || 0,
      },
      {
        id: 'pinterest_ads',
        eligible: pinterestEligibility.readyToActivate === true,
        minimumDailyBudgetCad:
          Number(
            pinterestControl.verifiedMinimumDailyBudgetCad ??
              pinterestAccounting.minimumDailyBudgetCad
          ) || 0,
      },
    ],
    performanceByPlatform: performance.byPlatform,
    net20AvailableUsd: growthNet20Funding.availableUsd,
    fxUsdCad,
    monthlySpendCad: Number(fund.monthlySpendCad) || 0,
    metaStartupAuthorization,
  });

  const platformStates = buildPlatformStates({
    guard,
    accounting,
    googleLive,
    platforms,
    safetyControl,
    conversionVerified,
    metaConversionVerified,
    metaLive,
    startupFunding,
    performance,
    googlePfc: googleDisplayPfc,
    metaEligibility,
    metaPixelConfigured: Boolean(metaTracking && metaTracking.pixelConfigured),
    fxUsdCad,
    growth: {
      bingLive: bingLiveForState,
      pinterestLive: pinterestLiveForState,
      bingEligibility,
      pinterestEligibility,
      bingTracking,
      pinterestTracking,
      bingCampaignPlan,
      pinterestCampaignPlan,
      sequentialAllocation,
    },
  });

  const activationDecisions = {};
  for (const p of platformStates) {
    const isBing = p.id === 'bing_ads';
    const isPinterest = p.id === 'pinterest_ads';
    const isGrowth = isBing || isPinterest;
    const channelKey = isBing
      ? 'bing'
      : isPinterest
        ? 'pinterest'
        : p.id === 'linkedin_ads'
          ? 'linkedin'
          : p.id === 'tiktok_ads'
            ? 'tiktok'
            : p.id === 'meta_ads'
              ? 'meta'
              : 'google';
    const growthLive = isBing ? bingLiveForState : pinterestLiveForState;
    const growthConfig = isBing ? bingConfig : pinterestConfig;
    const growthControl = isBing ? bingControl : pinterestControl;
    const growthTrackingVerified = isBing
      ? bingTracking.verified === true
      : pinterestTracking.verified === true;
    const growthEligibility = isBing ? bingEligibility : pinterestEligibility;
    const growthConnectedVerified = Boolean(
      growthConfig.configured && growthLive && growthLive.connected && growthLive.account
    );
    const growthApiVerified = Boolean(
      growthConnectedVerified && growthLive && growthLive.campaignFound
    );
    const liveStatus = isGrowth
      ? growthLive && growthLive.campaign
        ? growthLive.campaign.status
        : 'UNKNOWN'
      : p.id === 'meta_ads'
        ? metaLive && metaLive.campaign
          ? metaLive.campaign.status
          : metaCampaignStatus
        : p.id === 'google_ads'
          ? googleLive && googleLive.campaign
            ? googleLive.campaign.status
            : 'UNKNOWN'
          : 'UNKNOWN';
    const fundingForRule = isGrowth
      ? {
          fundingConfirmed: growthNet20Funding.fundingConfirmed,
          net20AllowanceAvailable: growthNet20Funding.net20AllowanceAvailable,
          availableUsd: growthNet20Funding.availableUsd,
          minBudgetSatisfied: Boolean(
            growthEligibility &&
            growthEligibility.checks &&
            growthEligibility.checks.minimumBudgetSatisfied
          ),
        }
      : p.id === 'meta_ads'
        ? metaFunding
        : p.id === 'google_ads'
          ? {
              fundingConfirmed: fund.fundingConfirmed,
              net20AllowanceAvailable: Number(guard.channels && guard.channels.google) > 0,
              availableUsd: Number(guard.channels && guard.channels.google) || 0,
              minBudgetSatisfied: true,
            }
          : {
              fundingConfirmed: fund.fundingConfirmed,
              net20AllowanceAvailable: Number(guard.channels && guard.channels[channelKey]) > 0,
              availableUsd: Number(guard.channels && guard.channels[channelKey]) || 0,
              minBudgetSatisfied: false,
            };
    const operating = evaluateCampaignOperatingRule({
      platformId: p.id,
      safetyControl,
      apiVerified: isGrowth
        ? growthApiVerified
        : p.id === 'google_ads'
          ? Boolean(p.connected)
          : p.id === 'meta_ads'
            ? Boolean(
                metaConfig.configured &&
                metaLiveInput &&
                metaLiveInput.connected &&
                metaLiveInput.campaignFound
              )
            : false,
      connectionVerified: isGrowth
        ? growthConnectedVerified
        : p.id === 'google_ads'
          ? p.connected === true
          : p.id === 'meta_ads'
            ? metaConnectedVerified
            : false,
      protectionVerified: isGrowth
        ? growthConnectedVerified
        : p.id === 'google_ads'
          ? Boolean(
              googleLive &&
              googleLive.connectionStatus === 'CONNECTED_AND_VERIFIED' &&
              googleLive.readbackVerified === true
            )
          : p.id === 'meta_ads'
            ? metaConnectedVerified
            : false,
      conversionVerified: isGrowth
        ? growthTrackingVerified
        : p.id === 'meta_ads'
          ? metaConversionVerified
          : conversionVerified,
      campaignApproved: isGrowth
        ? growthControl.campaignApprovedByOwner === true
        : p.id === 'google_ads'
          ? true
          : p.id === 'meta_ads'
            ? metaControl.campaignApprovedByOwner === true
            : false,
      funding: fundingForRule,
      startupFunding: p.id === 'meta_ads' ? startupFunding : null,
      performance: performance.byPlatform[channelKey] || null,
      liveStatus,
      lastSuspensionWasSystem: isGrowth
        ? false
        : p.id === 'google_ads'
          ? Boolean(
              googleLive && googleLive.protectionPaused === true && !googleLive.ownerManualPause
            )
          : p.id === 'meta_ads'
            ? Boolean(
                previousMetaLive &&
                previousMetaLive.protectionPaused === true &&
                !previousMetaLive.ownerManualPause
              )
            : false,
    });
    const legacy = evaluateAutomaticActivation({
      platformState: p,
      fund,
      safetyControl,
      conversionVerified: isGrowth
        ? growthTrackingVerified
        : p.id === 'meta_ads'
          ? metaConversionVerified
          : conversionVerified,
      campaignApproved: isGrowth
        ? growthControl.campaignApprovedByOwner === true
        : p.id === 'google_ads'
          ? true
          : p.id === 'meta_ads'
            ? metaControl.campaignApprovedByOwner === true
            : false,
      fundingConfirmed: isGrowth
        ? growthNet20Funding.fundingConfirmed
        : p.id === 'meta_ads'
          ? metaFunding.fundingConfirmed
          : fund.fundingConfirmed,
      apiVerified: isGrowth
        ? growthApiVerified
        : p.id === 'google_ads'
          ? Boolean(p.connected)
          : p.id === 'meta_ads'
            ? Boolean(metaConnectedVerified)
            : false,
      minBudgetSatisfied: isGrowth
        ? Boolean(
            growthEligibility &&
            growthEligibility.checks &&
            growthEligibility.checks.minimumBudgetSatisfied
          )
        : p.id === 'meta_ads'
          ? metaFunding.minBudgetSatisfied
          : p.id === 'google_ads'
            ? Number(p.authorizedDailyBudgetCad) >= 1
            : false,
      performance: performance.byPlatform[channelKey] || null,
      startupFunding: p.id === 'meta_ads' ? startupFunding : null,
    });
    activationDecisions[p.id] = {
      ...legacy,
      eligible: operating.desiredStatus === 'ACTIVE' && operating.action !== 'HOLD_PAUSED',
      reasons: [...new Set([...(operating.reasons || []), ...(legacy.reasons || [])])],
      operatingAction: operating.action,
      operatingReasons: operating.reasons,
      desiredStatus: operating.desiredStatus,
      fundingSource: operating.fundingSource,
      startupTransitionedToNet20: operating.startupTransitionedToNet20,
      ownerManualStop: operating.ownerManualStop,
      systemPaused: operating.systemPaused,
    };
  }

  // SETUP_SAFETY_HOLD release only when every verification passes; otherwise keep active.
  const releaseEval = evaluateHoldRelease({
    control: safetyControl,
    protectionVerified:
      googleLive &&
      googleLive.connectionStatus === 'CONNECTED_AND_VERIFIED' &&
      googleLive.readbackVerified === true,
    googleConnectedVerified: Boolean(
      googleLive && googleLive.connectionStatus === 'CONNECTED_AND_VERIFIED'
    ),
    conversionVerified,
    financialVerified:
      googleSync &&
      googleSync.state &&
      googleSync.state.finance &&
      googleSync.state.finance.spendReliable === true,
  });
  if (releaseEval.canRelease) {
    await setGlobalSafetyHold({
      db,
      active: false,
      reason: 'released_after_verified_protection_checks',
      nowMs,
      updatedBy: 'system',
    });
  }

  const doc = {
    lastSyncAt: new Date(nowMs).toISOString(),
    trigger,
    guard: {
      netUsd: guard.netUsd,
      weeklyNetUsd: guard.weeklyNetUsd,
      monthlyNetUsd: guard.monthlyNetUsd,
      dailyCap: guard.dailyCap,
      weeklyCap: guard.weeklyCap,
      monthlyCap: guard.monthlyCap,
      guardrailCap: guard.guardrailCap,
      ceiling: guard.ceiling,
      hardCeilingUsd: guard.hardCeilingUsd,
      hardCeilingCurrency: guard.hardCeilingCurrency || 'USD',
      hardCeilingScope: guard.hardCeilingScope || 'shared_daily_all_channels',
      metaLifetimeCeilingCad: guard.metaLifetimeCeilingCad ?? 10,
      combinedDailyBudgetTargetCad: guard.combinedDailyBudgetTargetCad ?? 2,
      combinedMonthlyCeilingCad: guard.combinedMonthlyCeilingCad ?? 61,
      channelSplit: guard.channelSplit,
      channels: guard.channels,
      paused: guard.paused,
      pauseReasons: guard.pauseReasons || [],
    },
    fund,
    platforms: platformStates,
    activationDecisions,
    safetyHold: safetyControl
      ? {
          active: isGlobalSafetyHoldActive(safetyControl),
          safetyHold: safetyControl.safetyHold || safetyControl.holdType || null,
          globalEmergencyStop: safetyControl.globalEmergencyStop === true,
          platformStops: safetyControl.platformStops || {},
          platformSafetyReleases: safetyControl.platformSafetyReleases || {},
          unverifiedPlatforms: safetyControl.unverifiedPlatforms || [],
          verifiedPausedPlatforms: safetyControl.verifiedPausedPlatforms || [],
          ownerConfirmedPausedPlatforms: listOwnerPausedPlatforms(safetyControl),
        }
      : { active: false },
    holdReleaseEvaluation: releaseEval,
    googleSync: googleSync
      ? {
          ok: googleSync.ok !== false,
          skipped: googleSync.skipped || null,
          error: googleSync.error || null,
        }
      : null,
    metaSync: {
      ok: metaControlResult.ok !== false,
      configured: metaConfig.configured,
      connectionStatus: metaLive ? metaLive.connectionStatus : 'NOT_CONFIGURED',
      actions: metaLive && Array.isArray(metaLive.actions) ? metaLive.actions : [],
      operationDecision: metaOperation,
      account: metaAccountSnapshot,
      fundingDetails: metaFundingDetails,
      minimumBudgets: metaMinimumBudgets,
      runtimeSecretsResolved,
      discovery: metaDiscovery,
      submission: metaSubmission,
      tokenMetadata: metaTokenMetadata,
      tokenHealth: metaTokenHealth,
      accounting: metaAccounting,
      integrations: metaIntegrations,
      pageId: metaPageId || null,
      pixelId: metaPixelId || null,
    },
    metaCampaign: {
      campaignName: META_CAMPAIGN_NAME,
      objective: META_OBJECTIVE,
      conversionEvent: META_CONVERSION_EVENT,
      optimizationGoal: META_OPTIMIZATION_GOAL,
      geo: 'CA',
      languages: ['EN', 'FR', 'ES'],
      platforms: ['facebook', 'instagram', 'threads'],
      placements: META_PLACEMENTS,
      sharedBudget: true,
      status: 'PAUSED_PREPARED',
      livePublish: false,
      ownerApproved: metaControl.campaignApprovedByOwner === true,
      promotionPolicy: 'LAUNCH20 while valid',
    },
    startupFunding,
    metaEligibility,
    metaIntegrations,
    growthStrategy: {
      strategy: 'sequential_single_platform',
      platformPriority: ['bing_ads', 'meta_ads', 'pinterest_ads'],
      combinedDailyTargetCad: 2,
      combinedMonthlyCeilingCad: 61,
      googleAdsExcluded: true,
      googleAdsPausedUntouched: true,
      metaStartupFundsTransferable: false,
      futureFunding: '20% of verified net revenue only',
      additionalPersonalFundingAllowed: false,
      autoRecharge: false,
      autoRenew: false,
    },
    bingCampaign: {
      campaignName: BING_CAMPAIGN_NAME,
      objective: BING_OBJECTIVE,
      conversionEvent: 'purchase',
      geo: 'CA',
      languages: ['EN', 'FR', 'ES'],
      status: 'PAUSED_PREPARED',
      livePublish: false,
      ownerApproved: bingControl.campaignApprovedByOwner === true,
      promotionPolicy: 'LAUNCH20 while valid',
      adGroupCount: bingCampaignPlan.adGroups.length,
      sharedNegativeKeywordCount: bingCampaignPlan.sharedNegativeKeywords.length,
      validation: bingCampaignPlan.validation,
      plan: bingCampaignPlan,
    },
    bingEligibility,
    bingSync: {
      ok: !(bingLiveForState && bingLiveForState.error),
      configured: bingConfig.configured,
      connectionStatus:
        bingLiveForState && bingLiveForState.connectionStatus
          ? bingLiveForState.connectionStatus
          : bingConfig.configured
            ? 'NOT_SYNCHRONIZED'
            : 'NOT_CONFIGURED',
      account: bingLiveForState ? bingLiveForState.account || null : null,
      campaigns: bingLiveForState ? bingLiveForState.campaigns || [] : [],
      campaignFound: Boolean(bingLiveForState && bingLiveForState.campaignFound),
      matches: bingLiveForState ? bingLiveForState.matches || 0 : 0,
      error: bingLiveForState ? bingLiveForState.error || null : null,
      tokenHealth: bingTokenHealth,
      tracking: bingTracking,
      control: bingControl,
      accounting: bingAccounting,
      runtimeSecretsResolved,
      readOnly: true,
      mutationSupported: false,
    },
    pinterestCampaign: {
      campaignName: PINTEREST_CAMPAIGN_NAME,
      objective: PINTEREST_OBJECTIVE,
      conversionEvent: 'checkout',
      geo: 'CA',
      languages: ['EN', 'FR', 'ES'],
      status: 'PAUSED_PREPARED',
      livePublish: false,
      ownerApproved: pinterestControl.campaignApprovedByOwner === true,
      promotionPolicy: 'LAUNCH20 while valid',
      adGroupCount: pinterestCampaignPlan.adGroups.length,
      validation: pinterestCampaignPlan.validation,
      plan: pinterestCampaignPlan,
    },
    pinterestEligibility,
    pinterestSync: {
      ok: !(pinterestLiveForState && pinterestLiveForState.error),
      configured: pinterestConfig.configured,
      connectionStatus:
        pinterestLiveForState && pinterestLiveForState.connectionStatus
          ? pinterestLiveForState.connectionStatus
          : pinterestConfig.configured
            ? 'NOT_SYNCHRONIZED'
            : 'NOT_CONFIGURED',
      account: pinterestLiveForState ? pinterestLiveForState.account || null : null,
      campaigns: pinterestLiveForState ? pinterestLiveForState.campaigns || [] : [],
      conversionTags: pinterestLiveForState ? pinterestLiveForState.conversionTags || [] : [],
      campaignFound: Boolean(pinterestLiveForState && pinterestLiveForState.campaignFound),
      matches: pinterestLiveForState ? pinterestLiveForState.matches || 0 : 0,
      error: pinterestLiveForState ? pinterestLiveForState.error || null : null,
      tokenHealth: pinterestTokenHealth,
      tracking: pinterestTracking,
      control: pinterestControl,
      accounting: pinterestAccounting,
      runtimeSecretsResolved,
      readOnly: true,
      mutationSupported: false,
    },
    sequentialAllocation,
    proposedAllocationSimulation,
    performance,
    googleDisplayPfc,
    currencyDisplay: {
      localCurrency: 'CAD',
      reportingCurrency: 'USD',
      fxUsdCad: fxUsdCad > 0 ? fxUsdCad : null,
    },
    updatedAt: FieldValue.serverTimestamp(),
    updatedAtIso: new Date(nowMs).toISOString(),
  };
  await collection.doc(CENTRAL_DOC).set(doc, { merge: true });
  await logAudit(db, {
    actorLevel: 'system',
    endpoint: 'advertisingFund',
    action: 'sync',
    targetId: 'central',
    summary: `trigger=${trigger} eligibleRevenueUsd=$${fund.confirmedEligibleRevenueUsd} total20=$${fund.totalAdvertisingAllowanceUsd} available=$${fund.availableFundsUsd} hold=${fund.safetyHoldActive ? fund.safetyHold : 'off'} metaStartup=${startupFunding.status} meta=${metaLive ? metaLive.connectionStatus : 'NOT_CONFIGURED'} bing=${bingLiveForState ? bingLiveForState.connectionStatus : 'NOT_CONFIGURED'} pinterest=${pinterestLiveForState ? pinterestLiveForState.connectionStatus : 'NOT_CONFIGURED'} sequentialSelected=${sequentialAllocation.selectedPlatformId || 'none'} platforms=${platformStates.map((p) => `${p.id}:${p.connectionStatus}/${p.deliveryStatus}`).join(' ')}`,
    success: true,
  });
  return {
    ok: true,
    fund,
    platforms: platformStates,
    activationDecisions,
    safetyHold: doc.safetyHold,
    holdReleaseEvaluation: releaseEval,
    startupFunding,
    metaEligibility,
    metaIntegrations,
    bingEligibility,
    pinterestEligibility,
    sequentialAllocation,
    bingCampaign: doc.bingCampaign,
    pinterestCampaign: doc.pinterestCampaign,
    proposedAllocationSimulation,
    performance,
    googleDisplayPfc,
    metaOperation,
    metaSync: doc.metaSync,
    bingSync: doc.bingSync,
    pinterestSync: doc.pinterestSync,
  };
}

async function runAdvertisingWatchdog({ db, nowMs = Date.now(), notify } = {}) {
  const collection = db.collection(COLLECTION);
  const [centralSnap, googleSnap] = await Promise.all([
    collection.doc(CENTRAL_DOC).get(),
    collection.doc('google_ads_live_state').get(),
  ]);
  const central = centralSnap.exists ? centralSnap.data() || null : null;
  const googleLive = googleSnap.exists ? googleSnap.data() || null : null;
  const evaluation = watchdogEvaluate({ central, googleLive, nowMs });
  if (!evaluation.healthy) {
    const text = `Advertising watchdog alerts: ${evaluation.warnings.join('; ')}. Protection status UNVERIFIED — campaigns may still spend. Check Google Ads/Meta/LinkedIn/TikTok consoles immediately.`;
    try {
      const { sendEmail } = require('./emailTemplates');
      await sendEmail({
        to: 'bossmind369@gmail.com',
        subject: 'Resumora advertising watchdog alert',
        text,
        html: `<pre>${text}</pre>`,
      });
    } catch {
      /* best effort */
    }
    if (central) {
      await collection
        .doc(CENTRAL_DOC)
        .set(
          { watchdog: { ...evaluation, checkedAt: new Date(nowMs).toISOString() } },
          { merge: true }
        );
    }
  }
  return evaluation;
}

async function verifyAndRecordGooglePause({ db, nowMs = Date.now() } = {}) {
  // Only records paused if a live readback is available; preserves an owner
  // confirmed manual pause as OWNER_CONFIRMED_PAUSED until API readback proves it.
  const [snap, safetyControl] = await Promise.all([
    db.collection(COLLECTION).doc('google_ads_live_state').get(),
    getSafetyControl(db),
  ]);
  const state = snap.exists ? snap.data() || {} : null;
  const verifiedPaused = Boolean(
    state && state.campaign && state.campaign.status === 'PAUSED' && state.readbackVerified === true
  );
  const ownerPaused =
    isPlatformOwnerPaused(safetyControl, 'google_ads') ||
    Boolean(state && (state.ownerManualPause === true || state.ownerConfirmedPaused === true));
  const existingEntry =
    safetyControl && safetyControl.platformPauseStatus
      ? safetyControl.platformPauseStatus.google_ads || {}
      : {};
  return recordPlatformPauseVerification({
    db,
    platform: 'google_ads',
    verifiedPaused,
    status: ownerPaused ? 'OWNER_CONFIRMED_PAUSED' : 'UNVERIFIED — MAY STILL SPEND',
    ownerConfirmedPaused: ownerPaused,
    ownerConfirmedAt: existingEntry.ownerConfirmedAt || null,
    ownerConfirmedBy: existingEntry.ownerConfirmedBy || null,
    campaignName: existingEntry.campaignName || 'Power Resume Builder',
    note: verifiedPaused
      ? `Campaign ${state.campaign.name} verified PAUSED via independent API readback`
      : ownerPaused
        ? 'Owner confirmed manual pause; pending independent API readback verification'
        : 'No verified Google Ads API readback; manual pause required',
    nowMs,
  });
}

module.exports = {
  CENTRAL_DOC,
  PLATFORM_DEFS,
  discoverPlatforms,
  conversionTrackingVerified,
  metaConversionTrackingStatus,
  metaConversionTrackingVerified,
  bingConversionTrackingStatus,
  pinterestConversionTrackingStatus,
  computeCentralFund,
  buildPlatformStates,
  evaluateAutomaticActivation,
  watchdogEvaluate,
  syncCentralAdvertisingFund,
  runAdvertisingWatchdog,
  verifyAndRecordGooglePause,
};

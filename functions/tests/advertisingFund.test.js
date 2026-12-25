'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  discoverPlatforms,
  conversionTrackingVerified,
  computeCentralFund,
  buildPlatformStates,
  evaluateAutomaticActivation,
  watchdogEvaluate,
} = require('../lib/advertisingFund');
const {
  buildInitialHoldDoc,
  isGlobalSafetyHoldActive,
  isPlatformOwnerPaused,
  evaluateHoldRelease,
} = require('../lib/adSafetyLock');

const NOW = Date.parse('2026-12-21T12:00:00Z');

function guard(overrides = {}) {
  return {
    netUsd: 0,
    weeklyNetUsd: 0,
    monthlyNetUsd: 0,
    dailyCap: 0,
    weeklyCap: 0,
    monthlyCap: 0,
    guardrailCap: 0,
    ceiling: 0,
    channels: { google: 0, meta: 0, linkedin: 0, tiktok: 0 },
    paused: true,
    ...overrides,
  };
}

test('platform discovery: only authorized/configured platforms enabled; missing stay zero-spend', () => {
  const platforms = discoverPlatforms({});
  assert.equal(platforms.length, 6);
  assert.ok(platforms.every((p) => p.configured === false));
  assert.ok(platforms.find((p) => p.id === 'meta_ads').missing.includes('META_ADS_ACCESS_TOKEN'));
  assert.ok(
    platforms.find((p) => p.id === 'bing_ads').missing.includes('BING_ADS_ACCESS_TOKEN') === false
  );
  assert.ok(platforms.find((p) => p.id === 'bing_ads').missing.includes('BING_ADS_REFRESH_TOKEN'));
  assert.ok(
    platforms.find((p) => p.id === 'pinterest_ads').missing.includes('PINTEREST_ACCESS_TOKEN')
  );
  assert.equal(platforms.find((p) => p.id === 'google_ads').excludedFromGrowthStrategy, true);
  const configured = discoverPlatforms({
    GOOGLE_ADS_CLIENT_ID: 'x',
    GOOGLE_ADS_CLIENT_SECRET: 'x',
    GOOGLE_ADS_REFRESH_TOKEN: 'x',
  });
  assert.equal(configured.find((p) => p.id === 'google_ads').configured, true);
  assert.equal(configured.find((p) => p.id === 'google_ads').missing.length, 0);
  assert.equal(
    configured.find((p) => p.id === 'google_ads').missing.includes('GOOGLE_ADS_DEVELOPER_TOKEN'),
    false
  );
  assert.equal(configured.find((p) => p.id === 'meta_ads').configured, false);
});

test('central fund: zero eligible revenue => zero allowance, no platform auto-activation', () => {
  const safetyControl = buildInitialHoldDoc({ nowMs: NOW });
  const platforms = discoverPlatforms({});
  const fund = computeCentralFund({
    guard: guard(),
    accounting: {},
    googleLive: null,
    platforms,
    safetyControl,
    nowMs: NOW,
  });
  assert.equal(fund.confirmedEligibleRevenueUsd, 0);
  assert.equal(fund.totalAdvertisingAllowanceUsd, 0);
  assert.equal(fund.availableFundsUsd, 0);
  assert.equal(fund.fundingConfirmed, false);
  assert.equal(fund.safetyHoldActive, true);
  const states = buildPlatformStates({
    guard: guard(),
    accounting: {},
    googleLive: null,
    platforms,
    safetyControl,
    conversionVerified: false,
  });
  for (const s of states) {
    assert.equal(s.authorizedDailyBudgetCad, 0);
    const d = evaluateAutomaticActivation({
      platformState: s,
      fund,
      safetyControl,
      conversionVerified: false,
      fundingConfirmed: fund.fundingConfirmed,
      apiVerified: false,
    });
    assert.equal(d.eligible, false);
    assert.ok(d.reasons.length > 0);
  }
});

test('central fund platform state reflects Meta Pixel configuration from integration tracking', () => {
  const states = buildPlatformStates({
    guard: guard(),
    accounting: {},
    googleLive: null,
    platforms: discoverPlatforms({ META_PIXEL_ID: '1226961459895853' }),
    safetyControl: buildInitialHoldDoc({ nowMs: NOW }),
    conversionVerified: false,
    metaPixelConfigured: true,
  });
  const meta = states.find((s) => s.id === 'meta_ads');
  assert.equal(meta.metaPixelConfigured, true);
  assert.equal(meta.conversionVerified, false);
});

test('central fund: confirmed revenue allocates max 20% once across channels (not per platform)', () => {
  const fund = computeCentralFund({
    guard: guard({
      netUsd: 100,
      weeklyNetUsd: 500,
      monthlyNetUsd: 500,
      dailyCap: 20,
      weeklyCap: 100,
      monthlyCap: 100,
      ceiling: 10,
      channels: { google: 4, meta: 3, linkedin: 3, tiktok: 0 },
    }),
    accounting: { monthSpendCad: 20, outstandingLiabilitiesCad: 5 },
    googleLive: { finance: { usdCadRate: 1.4, googleAuthorizedDailyBudgetCad: 2 } },
    platforms: discoverPlatforms({}),
    safetyControl: null,
    nowMs: NOW,
  });
  assert.equal(fund.totalAdvertisingAllowanceUsd, 100);
  assert.equal(fund.reservedFundsUsd, 28);
  assert.equal(fund.monthlySpendUsd, 20);
  assert.equal(fund.outstandingLiabilitiesUsd, 5);
  assert.equal(fund.availableFundsUsd, 47);
  assert.equal(fund.sharedChannelAllocationsUsd.google, 4);
  assert.equal(fund.sharedChannelAllocationsUsd.meta, 3);
  assert.equal(fund.sharedChannelAllocationsUsd.linkedin, 3);
});

test('activation requires every safety condition; owner emergency hold blocks', () => {
  const fund = {
    confirmedEligibleRevenueUsd: 100,
    totalAdvertisingAllowanceUsd: 20,
    fundingConfirmed: true,
    safetyHoldActive: false,
    globalEmergencyStop: false,
    googleAuthorizedDailyBudgetCad: 2,
  };
  const platformState = {
    id: 'google_ads',
    connected: true,
    authorizedDailyBudgetCad: 2,
  };
  const noHold = { active: false };
  assert.equal(
    evaluateAutomaticActivation({
      platformState,
      fund,
      safetyControl: noHold,
      conversionVerified: true,
      campaignApproved: true,
      fundingConfirmed: true,
      apiVerified: true,
      minBudgetSatisfied: true,
    }).eligible,
    true
  );
  const checks = [
    ['SETUP_SAFETY_HOLD', { safetyControl: buildInitialHoldDoc(), conversionVerified: true }],
    ['CONVERSION_TRACKING_NOT_VERIFIED', { safetyControl: noHold, conversionVerified: false }],
    [
      'PROTECTION_DISCONNECTED',
      { safetyControl: noHold, conversionVerified: true, apiVerified: false },
    ],
    [
      'CAMPAIGN_NOT_APPROVED',
      { safetyControl: noHold, conversionVerified: true, campaignApproved: false },
    ],
    [
      'OWNER_MANUAL_STOP',
      { safetyControl: { platformStops: { google_ads: true } }, conversionVerified: true },
    ],
  ];
  for (const [expected, over] of checks) {
    const d = evaluateAutomaticActivation({
      platformState,
      fund,
      safetyControl: over.safetyControl,
      conversionVerified: over.conversionVerified,
      campaignApproved: over.campaignApproved === undefined ? true : over.campaignApproved,
      fundingConfirmed: true,
      apiVerified: over.apiVerified === undefined ? true : over.apiVerified,
      minBudgetSatisfied: true,
    });
    assert.equal(d.eligible, false);
    assert.ok(d.reasons.includes(expected), `${d.reasons.join(',')}`);
  }
});

test('Google Ads connected+verified + conversion + funding allows eligibility (no hold); safety hold blocks', () => {
  const platforms = discoverPlatforms({});
  const googleLive = {
    connectionStatus: 'CONNECTED_AND_VERIFIED',
    protectionStatus: 'ACTIVE_PROTECTED',
    connectionVerified: true,
    readbackVerified: true,
    campaign: { name: 'Power Resume Builder', status: 'ENABLED', budgetAmountCad: 2 },
    finance: {
      usdCadRate: 1.4,
      googleAuthorizedDailyBudgetCad: 2,
      actualSpendTodayCad: 0.5,
      actualSpendMonthCad: 5,
      promoCreditAvailableCad: 0,
      promoCreditStatus: 'unverified',
      unreportedReserveCad: 0,
    },
  };
  const g = guard({
    monthlyNetUsd: 100,
    monthlyCap: 20,
    ceiling: 4,
    channels: { google: 2, meta: 1, linkedin: 1, tiktok: 0 },
  });
  const fund = computeCentralFund({
    guard: g,
    accounting: {},
    googleLive,
    platforms,
    safetyControl: { active: false },
    nowMs: NOW,
  });
  assert.equal(fund.googleAuthorizedDailyBudgetCad, 2);
  const states = buildPlatformStates({
    guard: g,
    accounting: {},
    googleLive,
    platforms,
    safetyControl: { active: false },
    conversionVerified: true,
  });
  assert.equal(states.find((p) => p.id === 'google_ads').connected, true);
  assert.equal(states.find((p) => p.id === 'meta_ads').authorizedDailyBudgetCad, 0);
  assert.equal(
    states.find((p) => p.id === 'meta_ads').autoActivationStatus,
    'DISABLED_ZERO_SPENDING'
  );
  const d = evaluateAutomaticActivation({
    platformState: states.find((p) => p.id === 'google_ads'),
    fund,
    safetyControl: { active: false },
    conversionVerified: true,
    campaignApproved: true,
    fundingConfirmed: true,
    apiVerified: true,
    minBudgetSatisfied: true,
  });
  assert.equal(d.eligible, true);
});

test('refund/negative revenue => zero confirmed eligible funding and no activation', () => {
  const fund = computeCentralFund({
    guard: guard({
      monthlyNetUsd: -30,
      monthlyCap: 0,
      channels: { google: 0, meta: 0, linkedin: 0, tiktok: 0 },
    }),
    platforms: discoverPlatforms({}),
    safetyControl: null,
    nowMs: NOW,
  });
  assert.equal(fund.confirmedEligibleRevenueUsd, 0);
  assert.equal(fund.fundingConfirmed, false);
  assert.equal(fund.totalAdvertisingAllowanceUsd, 0);
});

test('conversion tracking verification requires all three IDs or explicit accounting flag', () => {
  assert.equal(conversionTrackingVerified({}, {}), false);
  assert.equal(
    conversionTrackingVerified(
      {
        VITE_GA_MEASUREMENT_ID: 'G-TEST123',
        VITE_GOOGLE_ADS_ID: 'AW-123456789',
        VITE_GOOGLE_ADS_CONVERSION_LABEL: 'Label123',
      },
      {}
    ),
    true
  );
  assert.equal(conversionTrackingVerified({}, { conversionTrackingVerified: true }), true);
});

test('watchdog reports stale sync, disconnected Google Ads, and missing safety hold', () => {
  const now = NOW;
  const stale = watchdogEvaluate({
    central: { lastSyncAt: new Date(now - 30 * 60 * 1000).toISOString(), safetyHoldActive: true },
    googleLive: { connectionStatus: 'CONNECTED_AND_VERIFIED' },
    nowMs: now,
  });
  assert.equal(stale.healthy, false);
  assert.ok(stale.warnings.includes('central_fund_sync_stale'));
  const fresh = watchdogEvaluate({
    central: { lastSyncAt: new Date(now - 5 * 60 * 1000).toISOString(), safetyHoldActive: true },
    googleLive: { connectionStatus: 'CONNECTED_AND_VERIFIED' },
    nowMs: now,
  });
  assert.equal(fresh.healthy, true);
  const disconnected = watchdogEvaluate({
    central: { lastSyncAt: new Date(now - 5 * 60 * 1000).toISOString(), safetyHoldActive: true },
    googleLive: { connectionStatus: 'DISCONNECTED' },
    nowMs: now,
  });
  assert.ok(disconnected.warnings.includes('google_ads_protection_not_connected_verified'));
});

test('persistent safety hold is active helper', () => {
  assert.equal(isGlobalSafetyHoldActive(buildInitialHoldDoc()), true);
});

test('owner-confirmed manual pause is recorded and never auto-reactivated', () => {
  const initial = buildInitialHoldDoc({ nowMs: NOW });
  const safetyControl = {
    ...initial,
    ownerConfirmedPausedPlatforms: ['google_ads'],
    platformPauseStatus: {
      ...initial.platformPauseStatus,
      google_ads: {
        status: 'OWNER_CONFIRMED_PAUSED',
        verifiedPaused: false,
        ownerConfirmedPaused: true,
        pendingIndependentVerification: true,
        ownerConfirmedAt: new Date(NOW).toISOString(),
        note: 'Owner manually paused Power Resume Builder; pending independent API verification',
      },
    },
  };
  assert.equal(isPlatformOwnerPaused(safetyControl, 'google_ads'), true);
  assert.equal(isPlatformOwnerPaused(safetyControl, 'meta_ads'), false);
  const states = buildPlatformStates({
    guard: guard(),
    accounting: {},
    googleLive: null,
    platforms: discoverPlatforms({}),
    safetyControl,
    conversionVerified: true,
  });
  const google = states.find((p) => p.id === 'google_ads');
  assert.equal(google.ownerConfirmedPaused, true);
  assert.equal(google.deliveryStatus, 'OWNER_CONFIRMED_PAUSED');
  assert.equal(google.pauseVerificationStatus, 'OWNER_CONFIRMED_PAUSED');
  assert.equal(google.pendingIndependentVerification, true);
  assert.equal(google.autoActivationStatus, 'BLOCKED:SETUP_SAFETY_HOLD');
  // Even with hold removed and all other activation checks true, owner pause blocks.
  const noHoldOwnerPaused = {
    active: false,
    ownerConfirmedPausedPlatforms: ['google_ads'],
    platformPauseStatus: safetyControl.platformPauseStatus,
  };
  const fund = computeCentralFund({
    guard: guard({ monthlyNetUsd: 100, monthlyCap: 20 }),
    platforms: discoverPlatforms({}),
    safetyControl: noHoldOwnerPaused,
    nowMs: NOW,
  });
  assert.deepEqual(fund.ownerPausedPlatforms, ['google_ads']);
  const decision = evaluateAutomaticActivation({
    platformState: {
      id: 'google_ads',
      connected: true,
      authorizedDailyBudgetCad: 2,
      ownerConfirmedPaused: true,
    },
    fund,
    safetyControl: noHoldOwnerPaused,
    conversionVerified: true,
    campaignApproved: true,
    fundingConfirmed: true,
    apiVerified: true,
    minBudgetSatisfied: true,
  });
  assert.equal(decision.eligible, false);
  assert.ok(decision.reasons.includes('OWNER_CONFIRMED_PAUSED'));
  const release = evaluateHoldRelease({
    control: safetyControl,
    protectionVerified: true,
    googleConnectedVerified: true,
    conversionVerified: true,
    financialVerified: true,
  });
  assert.equal(release.canRelease, false);
  assert.ok(
    release.missing.includes('owner_confirmed_paused_campaign_requires_explicit_owner_resume')
  );
});

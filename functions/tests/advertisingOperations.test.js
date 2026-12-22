'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PROPOSED_ALLOCATION_SPLIT,
  simulateProposedAllocation,
} = require('../lib/advertisingAllocation');
const { evaluateCampaignOperatingRule } = require('../lib/advertisingOperations');
const { buildInitialHoldDoc } = require('../lib/adSafetyLock');

const ACTIVE_CONTROL = { active: false, safetyHold: '', globalEmergencyStop: false };

function baseDecision(overrides = {}) {
  return evaluateCampaignOperatingRule({
    platformId: 'meta_ads',
    safetyControl: ACTIVE_CONTROL,
    apiVerified: true,
    connectionVerified: true,
    protectionVerified: true,
    conversionVerified: true,
    campaignApproved: true,
    funding: {
      fundingConfirmed: true,
      net20AllowanceAvailable: true,
      availableUsd: 5,
      minBudgetSatisfied: true,
    },
    liveStatus: 'PAUSED',
    ...overrides,
  });
}

test('proposed 40/50/10/0 split simulation resolves Meta minimum within unchanged global ceiling', () => {
  assert.deepEqual(PROPOSED_ALLOCATION_SPLIT, {
    google: 0.4,
    meta: 0.5,
    linkedin: 0.1,
    tiktok: 0,
  });
  const sim = simulateProposedAllocation({ ceilingUsd: 10, fxUsdCad: 1.4 });
  assert.equal(sim.ceilingUsd, 10);
  assert.equal(sim.effectiveAllocationUsd.google, 4);
  assert.equal(sim.effectiveAllocationUsd.meta, 5);
  assert.equal(sim.effectiveAllocationUsd.linkedin, 0);
  assert.equal(sim.effectiveAllocationUsd.tiktok, 0);
  assert.equal(sim.metaMinimumSatisfied, true);
  assert.equal(sim.ceilingUnchanged, true);
  assert.equal(sim.totalEffectiveUsd <= 10, true);
  assert.equal(sim.activated, false);
  assert.equal(sim.requiresOwnerApproval, true);
  assert.equal(sim.simulationOnly, true);
  assert.equal(sim.effectiveAllocationCad.meta, 7);

  const nine = simulateProposedAllocation({ ceilingUsd: 9, fxUsdCad: 1.4 });
  assert.equal(nine.effectiveAllocationUsd.meta, 5);
  assert.equal(nine.metaShortfallFundedUsd, 1);
  assert.equal(nine.totalEffectiveUsd <= 9, true);
  assert.equal(nine.ceilingUsd, 9);

  const low = simulateProposedAllocation({ ceilingUsd: 4, fxUsdCad: 1.4 });
  assert.equal(low.effectiveAllocationUsd.meta, 0);
  assert.equal(low.metaMinimumSatisfied, false);
  assert.ok(low.reasons.meta.includes('below_meta_minimum_cannot_increase_ceiling'));
  assert.equal(low.totalEffectiveUsd <= 4, true);
});

test('Phase 5 operating rules: owner manual stop always wins over funding and safety', () => {
  const funded = baseDecision({
    safetyControl: { active: false, platformStops: { meta_ads: true } },
    liveStatus: 'ACTIVE',
  });
  assert.equal(funded.desiredStatus, 'PAUSED');
  assert.equal(funded.action, 'PAUSE');
  assert.equal(funded.ownerManualStop, true);
  assert.equal(funded.shouldActivate, false);
  assert.ok(funded.reasons.includes('OWNER_MANUAL_STOP'));

  const confirmedPaused = baseDecision({
    safetyControl: {
      active: false,
      ownerConfirmedPausedPlatforms: ['meta_ads'],
      platformPauseStatus: {
        meta_ads: { status: 'OWNER_CONFIRMED_PAUSED', ownerConfirmedPaused: true },
      },
    },
    liveStatus: 'PAUSED',
  });
  assert.equal(confirmedPaused.desiredStatus, 'PAUSED');
  assert.equal(confirmedPaused.action, 'HOLD_PAUSED');
  assert.equal(confirmedPaused.ownerManualStop, true);
  assert.ok(confirmedPaused.reasons.includes('OWNER_CONFIRMED_PAUSED'));
});

test('Phase 5 operating rules: hold, unverified protection, conversion/campaign approval block activation', () => {
  const hold = baseDecision({ safetyControl: buildInitialHoldDoc() });
  assert.equal(hold.desiredStatus, 'PAUSED');
  assert.ok(hold.reasons.includes('SETUP_SAFETY_HOLD'));

  const unverified = baseDecision({ apiVerified: false });
  assert.equal(unverified.desiredStatus, 'PAUSED');
  assert.ok(unverified.reasons.includes('UNVERIFIED_PROTECTION'));

  const conversion = baseDecision({ conversionVerified: false });
  assert.equal(conversion.desiredStatus, 'PAUSED');
  assert.ok(conversion.reasons.includes('CONVERSION_TRACKING_NOT_VERIFIED'));

  const unapproved = baseDecision({ campaignApproved: false });
  assert.equal(unapproved.desiredStatus, 'PAUSED');
  assert.ok(unapproved.reasons.includes('CAMPAIGN_NOT_APPROVED'));
});

test('Phase 5 operating rules: startup active activates approved campaign; exhausted pauses unless NET20 available', () => {
  const startupActive = {
    active: true,
    ownerApproved: true,
    availableCad: 10,
    autoRenew: false,
    autoRecharge: false,
    status: 'ACTIVE_APPROVED',
  };
  const startup = baseDecision({
    startupFunding: startupActive,
    funding: {
      fundingConfirmed: false,
      net20AllowanceAvailable: false,
      availableUsd: 0,
      minBudgetSatisfied: true,
    },
    liveStatus: 'PAUSED',
  });
  assert.equal(startup.desiredStatus, 'ACTIVE');
  assert.equal(startup.action, 'ACTIVATE');
  assert.equal(startup.fundingSource, 'STARTUP');
  assert.equal(startup.shouldActivate, true);

  const exhaustedNoNet = baseDecision({
    startupFunding: {
      active: false,
      ownerApproved: true,
      transitionToNet20: true,
      status: 'EXHAUSTED_OR_EXPIRED',
      availableCad: 0,
    },
    funding: {
      fundingConfirmed: true,
      net20AllowanceAvailable: false,
      availableUsd: 0,
      minBudgetSatisfied: true,
    },
    liveStatus: 'ACTIVE',
  });
  assert.equal(exhaustedNoNet.desiredStatus, 'PAUSED');
  assert.equal(exhaustedNoNet.action, 'PAUSE');
  assert.ok(exhaustedNoNet.reasons.includes('STARTUP_FUNDS_EXHAUSTED_NET20_UNAVAILABLE'));
  assert.equal(exhaustedNoNet.startupTransitionedToNet20, true);

  const exhaustedNet = baseDecision({
    startupFunding: {
      active: false,
      ownerApproved: true,
      transitionToNet20: true,
      status: 'EXHAUSTED_OR_EXPIRED',
      availableCad: 0,
    },
    liveStatus: 'PAUSED',
    lastSuspensionWasSystem: true,
  });
  assert.equal(exhaustedNet.desiredStatus, 'ACTIVE');
  assert.equal(exhaustedNet.action, 'RESUME_SYSTEM_PAUSED');
  assert.equal(exhaustedNet.fundingSource, 'NET20');
  assert.equal(exhaustedNet.startupTransitionedToNet20, true);
});

test('Phase 5 operating rules: confirmed net revenue activates; insufficient funding pauses; restored funding resumes system-paused', () => {
  const activated = baseDecision();
  assert.equal(activated.desiredStatus, 'ACTIVE');
  assert.equal(activated.action, 'ACTIVATE');
  assert.equal(activated.fundingSource, 'NET20');

  const resumed = baseDecision({ liveStatus: 'PAUSED', lastSuspensionWasSystem: true });
  assert.equal(resumed.desiredStatus, 'ACTIVE');
  assert.equal(resumed.action, 'RESUME_SYSTEM_PAUSED');

  const insufficient = baseDecision({
    funding: {
      fundingConfirmed: true,
      net20AllowanceAvailable: false,
      availableUsd: 0,
      minBudgetSatisfied: true,
    },
    liveStatus: 'ACTIVE',
  });
  assert.equal(insufficient.desiredStatus, 'PAUSED');
  assert.equal(insufficient.action, 'PAUSE');
  assert.ok(insufficient.reasons.includes('INSUFFICIENT_FUNDING'));

  const unconfirmed = baseDecision({
    funding: {
      fundingConfirmed: false,
      net20AllowanceAvailable: false,
      availableUsd: 0,
      minBudgetSatisfied: true,
    },
    liveStatus: 'PAUSED',
  });
  assert.equal(unconfirmed.desiredStatus, 'PAUSED');
  assert.ok(unconfirmed.reasons.includes('UNCONFIRMED_FUNDING'));
});

test('platform-scoped owner safety release decouples Meta from Google global safety hold', () => {
  const control = {
    active: true,
    safetyHold: 'SETUP_SAFETY_HOLD',
    globalEmergencyStop: false,
    platformStops: {},
    platformSafetyReleases: {
      meta_ads: { released: true, approvedByOwner: true, exactExpenditureCad: 10 },
    },
  };
  const meta = baseDecision({ safetyControl: control });
  assert.equal(meta.desiredStatus, 'ACTIVE');
  assert.equal(meta.action, 'ACTIVATE');
  assert.equal(meta.reasons.includes('SETUP_SAFETY_HOLD'), false);
  const google = baseDecision({ platformId: 'google_ads', safetyControl: control });
  assert.equal(google.desiredStatus, 'PAUSED');
  assert.ok(google.reasons.includes('SETUP_SAFETY_HOLD'));
  const metaUnapproved = baseDecision({
    safetyControl: {
      ...control,
      platformSafetyReleases: { meta_ads: { released: true, approvedByOwner: false } },
    },
  });
  assert.equal(metaUnapproved.desiredStatus, 'PAUSED');
  assert.ok(metaUnapproved.reasons.includes('SETUP_SAFETY_HOLD'));
});

test('Phase 5 operating rules: performance kill rules suspend automatically without touching impressions logic', () => {
  const perf = baseDecision({
    performance: {
      pauseRecommended: true,
      killReasons: ['no_purchases_after_$70', 'roas_below_2.5'],
    },
    liveStatus: 'ACTIVE',
  });
  assert.equal(perf.desiredStatus, 'PAUSED');
  assert.equal(perf.action, 'PAUSE');
  assert.ok(perf.reasons.includes('PERFORMANCE_SUSPENDED'));
  assert.ok(perf.reasons.includes('PERF:roas_below_2.5'));
});

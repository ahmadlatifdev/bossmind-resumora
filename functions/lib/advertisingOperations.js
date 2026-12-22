/**
 * Phase 5 operating rules for central paid-advertising activation/suspension.
 * Pure decision module used by controllers and tests. Never overrides owner
 * manual suspensions, owner-confirmed pauses or emergency stops.
 */
'use strict';

const {
  isPlatformSafetyHoldActive,
  isPlatformStopped,
  isPlatformOwnerPaused,
} = require('./adSafetyLock');

function evaluateCampaignOperatingRule({
  platformId,
  safetyControl = null,
  apiVerified = false,
  connectionVerified = false,
  protectionVerified = false,
  conversionVerified = false,
  campaignApproved = false,
  funding = {},
  startupFunding = null,
  performance = null,
  liveStatus = 'UNKNOWN',
  lastSuspensionWasSystem = false,
} = {}) {
  const reasons = [];
  const liveActive = String(liveStatus || '').toUpperCase() === 'ACTIVE';
  const livePaused = String(liveStatus || '').toUpperCase() === 'PAUSED';
  const base = {
    platformId,
    ownerManualStop: false,
    fundingSource: 'NONE',
    startupTransitionedToNet20: false,
    systemPaused: false,
    reasons,
    desiredStatus: 'PAUSED',
    action: 'HOLD_PAUSED',
    shouldActivate: false,
    shouldPause: false,
    shouldResume: false,
  };

  // 1) Owner manual stop / owner-confirmed pause / emergency stop always wins.
  const ownerStopped =
    isPlatformStopped(safetyControl, platformId) ||
    Boolean(safetyControl && safetyControl.globalEmergencyStop === true) ||
    Boolean(safetyControl && safetyControl.ownerEmergencyStop === true);
  const ownerPaused = isPlatformOwnerPaused(safetyControl, platformId);
  if (ownerStopped || ownerPaused) {
    reasons.push(ownerPaused ? 'OWNER_CONFIRMED_PAUSED' : 'OWNER_MANUAL_STOP');
    return {
      ...base,
      ownerManualStop: true,
      desiredStatus: 'PAUSED',
      action: liveActive ? 'PAUSE' : 'HOLD_PAUSED',
      shouldPause: liveActive,
      systemPaused: false,
    };
  }

  // 2) Global setup safety hold or unverified protection fails closed to paused.
  if (isPlatformSafetyHoldActive(safetyControl, platformId)) {
    reasons.push('SETUP_SAFETY_HOLD');
    return {
      ...base,
      desiredStatus: 'PAUSED',
      action: liveActive ? 'PAUSE' : 'HOLD_PAUSED',
      shouldPause: liveActive,
      systemPaused: true,
    };
  }
  if (!apiVerified || !connectionVerified || !protectionVerified) {
    reasons.push('UNVERIFIED_PROTECTION');
    return {
      ...base,
      desiredStatus: 'PAUSED',
      action: liveActive ? 'PAUSE' : 'HOLD_PAUSED',
      shouldPause: liveActive,
      systemPaused: true,
    };
  }

  // 3) Performance kill rules (existing approved financial protections).
  if (performance && performance.pauseRecommended === true) {
    reasons.push('PERFORMANCE_SUSPENDED');
    for (const r of performance.killReasons || []) reasons.push(`PERF:${r}`);
    return {
      ...base,
      desiredStatus: 'PAUSED',
      action: liveActive ? 'PAUSE' : 'HOLD_PAUSED',
      shouldPause: liveActive,
      systemPaused: true,
    };
  }

  // 4) Verification and campaign approval gates.
  if (!conversionVerified) reasons.push('CONVERSION_TRACKING_NOT_VERIFIED');
  if (!campaignApproved) reasons.push('CAMPAIGN_NOT_APPROVED');
  if (reasons.length) {
    return {
      ...base,
      desiredStatus: 'PAUSED',
      action: liveActive ? 'PAUSE' : 'HOLD_PAUSED',
      shouldPause: liveActive,
      systemPaused: true,
    };
  }

  // 5) Funding evaluation: approved startup funding first, then central NET20.
  const startup = startupFunding && typeof startupFunding === 'object' ? startupFunding : null;
  const startupActive = Boolean(
    startup &&
    startup.active === true &&
    startup.ownerApproved === true &&
    Number(startup.availableCad) > 0 &&
    startup.autoRenew !== true &&
    startup.autoRecharge !== true
  );
  const startupExhausted = Boolean(
    startup && (startup.transitionToNet20 === true || startup.status === 'EXHAUSTED_OR_EXPIRED')
  );
  const net20Confirmed = Boolean(
    funding &&
    funding.fundingConfirmed === true &&
    funding.net20AllowanceAvailable !== false &&
    Number(funding.availableUsd ?? funding.availableFundsUsd ?? 0) > 0
  );
  const minBudgetSatisfied = funding.minBudgetSatisfied !== false;

  if (startup && startup.status === 'MINIMUM_EXCEEDS_DEPOSIT' && !net20Confirmed) {
    reasons.push('MINIMUM_META_BUDGET_EXCEEDS_AUTHORIZED_DEPOSIT');
    return {
      ...base,
      desiredStatus: 'PAUSED',
      action: liveActive ? 'PAUSE' : 'HOLD_PAUSED',
      shouldPause: liveActive,
      systemPaused: true,
      startupTransitionedToNet20: false,
    };
  }
  if (!startupActive && !net20Confirmed) {
    if (startupExhausted) {
      reasons.push('STARTUP_FUNDS_EXHAUSTED_NET20_UNAVAILABLE');
      return {
        ...base,
        desiredStatus: 'PAUSED',
        action: liveActive ? 'PAUSE' : 'HOLD_PAUSED',
        shouldPause: liveActive,
        systemPaused: true,
        startupTransitionedToNet20: true,
      };
    }
    if (funding && funding.fundingConfirmed === true) {
      reasons.push('INSUFFICIENT_FUNDING');
    } else {
      reasons.push('UNCONFIRMED_FUNDING');
    }
    return {
      ...base,
      desiredStatus: 'PAUSED',
      action: liveActive ? 'PAUSE' : 'HOLD_PAUSED',
      shouldPause: liveActive,
      systemPaused: true,
    };
  }
  if (!minBudgetSatisfied) {
    reasons.push('MIN_BUDGET_NOT_SATISFIED');
    return {
      ...base,
      desiredStatus: 'PAUSED',
      action: liveActive ? 'PAUSE' : 'HOLD_PAUSED',
      shouldPause: liveActive,
      systemPaused: true,
    };
  }

  const fundingSource = startupActive ? 'STARTUP' : 'NET20';
  const startupTransitionedToNet20 = Boolean(!startupActive && net20Confirmed && startupExhausted);
  if (!liveActive && !livePaused) {
    reasons.push('CAMPAIGN_STATE_UNVERIFIED');
    return {
      ...base,
      desiredStatus: 'PAUSED',
      action: 'HOLD_PAUSED',
      fundingSource,
      startupTransitionedToNet20,
      systemPaused: true,
    };
  }

  const action = liveActive
    ? 'NOOP_ACTIVE'
    : lastSuspensionWasSystem
      ? 'RESUME_SYSTEM_PAUSED'
      : 'ACTIVATE';
  return {
    ...base,
    desiredStatus: 'ACTIVE',
    action,
    shouldActivate: true,
    shouldResume: livePaused && action === 'RESUME_SYSTEM_PAUSED',
    fundingSource,
    startupTransitionedToNet20,
    reasons: ['ALL_SAFETY_CHECKS_PASSED'],
  };
}

module.exports = {
  evaluateCampaignOperatingRule,
};

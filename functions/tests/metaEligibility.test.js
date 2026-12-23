'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateMetaEligibility } = require('../lib/metaEligibility');
const { evaluateStartupFunding } = require('../lib/metaStartupFunding');

const NOW = Date.parse('2026-12-22T15:00:00Z');
const ACCOUNT = {
  active: true,
  accountStatus: 1,
  currency: 'CAD',
  minDailyBudgetCad: 5,
  taxesAndFeesVerified: true,
  taxesAndFeesCad: 0,
  isPrepayAccount: true,
  taxIdStatus: 1,
};
const TRACKING = {
  pixelConfigured: true,
  capiConfigured: true,
  stripePurchaseTrackingVerified: true,
  verified: true,
  googleAdsOAuthRequired: false,
};

function startup(approved = true, paymentVerified = true) {
  return evaluateStartupFunding({
    startup: approved
      ? {
          approvedByOwner: true,
          paymentVerified,
          authorizedAmountCad: 10,
          approvedAt: new Date(NOW).toISOString(),
        }
      : {},
    metaAccount: ACCOUNT,
    fxUsdCad: 1.4,
    nowMs: NOW,
  });
}

function baseInput(overrides = {}) {
  return {
    metaConfig: { configured: true, apiVersion: 'v27.0' },
    metaAccount: ACCOUNT,
    metaControl: {
      campaignApprovedByOwner: true,
      ownerApproval: {
        approved: true,
        exactExpenditureCad: 10,
        lifetimeBudgetCad: 10,
        endDate: new Date(NOW + 2 * 86400000).toISOString(),
        approvedAt: new Date(NOW).toISOString(),
      },
    },
    safetyControl: {
      active: true,
      safetyHold: 'SETUP_SAFETY_HOLD',
      globalEmergencyStop: false,
      platformStops: {},
      platformSafetyReleases: {
        meta_ads: { released: true, approvedByOwner: true, exactExpenditureCad: 10 },
      },
    },
    startupFunding: startup(true, true),
    conversionTracking: TRACKING,
    campaign: { prepared: true, name: 'Resumora_Launch_Meta_Conversions' },
    net20Funding: { fundingConfirmed: false, net20AllowanceAvailable: false, availableUsd: 0 },
    tokenHealth: { status: 'VALID', healthy: true, valid: true, daysRemaining: 50 },
    nowMs: NOW,
    ...overrides,
  };
}

test('Meta eligibility is independent of Google Ads OAuth and ready only with explicit approval + Meta safety release', () => {
  const ready = evaluateMetaEligibility(baseInput());
  assert.equal(ready.independentOfGoogleAdsOAuth, true);
  assert.equal(ready.googleAdsOAuthRequired, false);
  assert.equal(ready.checks.googleAdsOAuthRequired, false);
  assert.equal(ready.readyForOwnerApproval, true);
  assert.equal(ready.readyToActivate, true);
  assert.equal(ready.status, 'READY_TO_ACTIVATE');
  assert.deepEqual(ready.blockers, []);
  assert.equal(ready.approval.safetyHoldReleasedForMeta, true);

  // Global SETUP_SAFETY_HOLD can stay active for Google while Meta is independently released.
  const googleStillHeld = baseInput({
    safetyControl: {
      active: true,
      safetyHold: 'SETUP_SAFETY_HOLD',
      platformSafetyReleases: { meta_ads: { released: true, approvedByOwner: true } },
    },
  });
  const readyWithGlobalHold = evaluateMetaEligibility(googleStillHeld);
  assert.equal(readyWithGlobalHold.readyToActivate, true);
  assert.equal(readyWithGlobalHold.checks.safetyHoldReleasedForMeta, true);
});

test('Meta blocked without Meta credentials/account/taxes/budget/pixel independently of Google', () => {
  const noCreds = evaluateMetaEligibility(
    baseInput({
      metaConfig: { configured: false },
      metaAccount: null,
      startupFunding: evaluateStartupFunding({ startup: {}, metaAccount: null, nowMs: NOW }),
      conversionTracking: {
        pixelConfigured: false,
        capiConfigured: false,
        stripePurchaseTrackingVerified: false,
        verified: false,
        googleAdsOAuthRequired: false,
      },
    })
  );
  assert.equal(noCreds.readyForOwnerApproval, false);
  assert.equal(noCreds.status, 'BLOCKED');
  assert.ok(noCreds.blockers.includes('meta_ads_credentials_missing'));
  assert.ok(noCreds.blockers.includes('meta_pixel_not_configured'));
  assert.ok(noCreds.blockers.includes('meta_conversion_tracking_not_verified'));
  assert.equal(
    noCreds.blockers.some((b) => /google/i.test(b)),
    false
  );

  const noTax = evaluateMetaEligibility(
    baseInput({
      metaAccount: { ...ACCOUNT, taxesAndFeesVerified: false, taxesAndFeesCad: undefined },
      startupFunding: evaluateStartupFunding({
        startup: {
          approvedByOwner: true,
          paymentVerified: true,
          authorizedAmountCad: 10,
          approvedAt: new Date(NOW).toISOString(),
        },
        metaAccount: { ...ACCOUNT, taxesAndFeesVerified: false, taxesAndFeesCad: undefined },
        nowMs: NOW,
      }),
    })
  );
  assert.equal(noTax.readyForOwnerApproval, false);
  assert.ok(noTax.blockers.includes('meta_taxes_and_fees_unverified'));
  assert.ok(noTax.blockers.includes('meta_lifetime_budget_not_verified_within_ca10'));
});

test('Meta stays paused without owner approval, platform safety release, payment verification or with manual stop', () => {
  const noApproval = evaluateMetaEligibility(
    baseInput({
      metaControl: { campaignApprovedByOwner: false, ownerApproval: { approved: false } },
    })
  );
  assert.equal(noApproval.readyForOwnerApproval, true);
  assert.equal(noApproval.readyToActivate, false);
  assert.equal(noApproval.status, 'READY_FOR_OWNER_APPROVAL');
  assert.ok(noApproval.blockers.includes('owner_approval_required_for_exact_expenditure'));

  const noRelease = evaluateMetaEligibility(
    baseInput({
      safetyControl: { active: true, safetyHold: 'SETUP_SAFETY_HOLD', platformSafetyReleases: {} },
    })
  );
  assert.equal(noRelease.readyToActivate, false);
  assert.ok(noRelease.blockers.includes('owner_safety_hold_release_required_for_meta'));

  const unpaid = evaluateMetaEligibility(
    baseInput({
      metaControl: {
        campaignApprovedByOwner: true,
        ownerApproval: { approved: true, exactExpenditureCad: 10 },
      },
      startupFunding: startup(true, false),
    })
  );
  assert.equal(unpaid.readyToActivate, false);
  assert.ok(unpaid.blockers.includes('meta_startup_payment_not_verified'));

  const manualStop = evaluateMetaEligibility(
    baseInput({
      metaControl: {
        campaignApprovedByOwner: true,
        ownerManualPause: true,
        ownerApproval: { approved: true, exactExpenditureCad: 10 },
      },
    })
  );
  assert.equal(manualStop.readyToActivate, false);
  assert.ok(manualStop.blockers.includes('owner_manual_pause_active'));

  const emergency = evaluateMetaEligibility(
    baseInput({
      safetyControl: {
        active: true,
        globalEmergencyStop: true,
        platformSafetyReleases: { meta_ads: { released: true, approvedByOwner: true } },
      },
    })
  );
  assert.equal(emergency.readyToActivate, false);
  assert.ok(emergency.blockers.includes('emergency_stop_active'));

  const overCap = evaluateMetaEligibility(
    baseInput({
      metaControl: {
        campaignApprovedByOwner: true,
        ownerApproval: { approved: true, exactExpenditureCad: 25 },
      },
    })
  );
  assert.equal(overCap.readyToActivate, false);
  assert.ok(overCap.blockers.includes('owner_approval_required_for_exact_expenditure'));

  const expiringToken = evaluateMetaEligibility(
    baseInput({
      tokenHealth: { status: 'EXPIRING_SOON', healthy: false, valid: true, daysRemaining: 5 },
    })
  );
  assert.equal(expiringToken.readyToActivate, false);
  assert.ok(expiringToken.blockers.includes('meta_token_expiring_soon'));
});

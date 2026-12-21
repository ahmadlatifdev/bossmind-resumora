'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SAFETY_HOLD,
  isGlobalSafetyHoldActive,
  isPlatformStopped,
  buildInitialHoldDoc,
  evaluateHoldRelease,
} = require('../lib/adSafetyLock');

test('SETUP_SAFETY_HOLD is active and all platforms initially unverified', () => {
  const doc = buildInitialHoldDoc({ nowMs: Date.parse('2026-12-21T12:00:00Z') });
  assert.equal(doc.active, true);
  assert.equal(doc.safetyHold, SAFETY_HOLD);
  assert.equal(isGlobalSafetyHoldActive(doc), true);
  assert.deepEqual(doc.unverifiedPlatforms, [
    'google_ads',
    'meta_ads',
    'linkedin_ads',
    'tiktok_ads',
  ]);
  assert.deepEqual(doc.verifiedPausedPlatforms, []);
  assert.ok(Object.values(doc.platformPauseStatus).every((s) => s.status.includes('UNVERIFIED')));
});

test('global emergency stop and per-platform stops block activation', () => {
  assert.equal(isGlobalSafetyHoldActive({ globalEmergencyStop: true }), true);
  assert.equal(isGlobalSafetyHoldActive({ active: false, safetyHold: '' }), false);
  assert.equal(isPlatformStopped({ globalEmergencyStop: true }, 'meta_ads'), true);
  assert.equal(isPlatformStopped({ platformStops: { google_ads: true } }, 'google_ads'), true);
  assert.equal(isPlatformStopped({ platformStops: { google_ads: true } }, 'meta_ads'), false);
  assert.equal(isPlatformStopped({ platformStops: ['tiktok_ads'] }, 'tiktok_ads'), true);
});

test('safety hold cannot auto-release until every verification passes and no emergency stop', () => {
  const doc = buildInitialHoldDoc();
  assert.equal(evaluateHoldRelease({ control: doc }).canRelease, false);
  assert.equal(
    evaluateHoldRelease({
      control: doc,
      protectionVerified: true,
      googleConnectedVerified: true,
      conversionVerified: true,
      financialVerified: true,
    }).canRelease,
    true
  );
  assert.equal(
    evaluateHoldRelease({
      control: { ...doc, globalEmergencyStop: true },
      protectionVerified: true,
      googleConnectedVerified: true,
      conversionVerified: true,
      financialVerified: true,
    }).reason,
    'emergency_stop_active'
  );
  assert.equal(
    evaluateHoldRelease({
      control: { active: false },
      protectionVerified: true,
    }).reason,
    'no_active_hold'
  );
});

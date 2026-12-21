/**
 * Persistent global paid-advertising safety lock.
 * SETUP_SAFETY_HOLD blocks all automatic/manual activation and budget increases
 * until protection is verified and the hold is released explicitly/by verified
 * activation engine. Independent owner emergency stop always wins.
 */
'use strict';

const SAFETY_HOLD = 'SETUP_SAFETY_HOLD';
const COLLECTION = 'ads_guardrails';
const CONTROL_DOC = 'global_safety_control';
const PLATFORMS = Object.freeze(['google_ads', 'meta_ads', 'linkedin_ads', 'tiktok_ads']);

function isGlobalSafetyHoldActive(control) {
  if (!control || typeof control !== 'object') return false;
  if (control.globalEmergencyStop === true || control.ownerEmergencyStop === true) return true;
  if (control.active === true) return true;
  return String(control.safetyHold || control.holdType || '') === SAFETY_HOLD;
}

function isPlatformStopped(control, platform) {
  if (!control || typeof control !== 'object') return false;
  if (control.globalEmergencyStop === true || control.ownerEmergencyStop === true) return true;
  const key = String(platform || '').toLowerCase();
  if (Array.isArray(control.platformStops)) {
    if (control.platformStops.includes(key) || control.platformStops.includes(`${key}_ads`))
      return true;
  }
  if (
    control.platformStops &&
    typeof control.platformStops === 'object' &&
    control.platformStops[key] === true
  ) {
    return true;
  }
  return false;
}

function buildInitialHoldDoc({
  reason = 'Protection NOT CONNECTED; pending live provider pause verification',
  nowMs = Date.now(),
} = {}) {
  return {
    active: true,
    safetyHold: SAFETY_HOLD,
    holdType: SAFETY_HOLD,
    reason,
    globalEmergencyStop: false,
    platformStops: {},
    verifiedPausedPlatforms: [],
    unverifiedPlatforms: [...PLATFORMS],
    platformPauseStatus: {
      google_ads: { status: 'UNVERIFIED — MAY STILL SPEND', verifiedPaused: false },
      meta_ads: { status: 'UNVERIFIED — MAY STILL SPEND', verifiedPaused: false },
      linkedin_ads: { status: 'UNVERIFIED — MAY STILL SPEND', verifiedPaused: false },
      tiktok_ads: { status: 'UNVERIFIED — MAY STILL SPEND', verifiedPaused: false },
    },
    createdAt: new Date(nowMs).toISOString(),
    updatedAt: new Date(nowMs).toISOString(),
    updatedBy: 'system',
  };
}

function evaluateHoldRelease({
  control,
  protectionVerified = false,
  googleConnectedVerified = false,
  conversionVerified = false,
  financialVerified = false,
} = {}) {
  if (!isGlobalSafetyHoldActive(control)) {
    return { canRelease: false, reason: 'no_active_hold' };
  }
  if (control.globalEmergencyStop === true || control.ownerEmergencyStop === true) {
    return { canRelease: false, reason: 'emergency_stop_active' };
  }
  const missing = [];
  if (!protectionVerified) missing.push('protection_not_verified');
  if (!googleConnectedVerified) missing.push('google_ads_not_connected_verified');
  if (!conversionVerified) missing.push('conversion_tracking_not_verified');
  if (!financialVerified) missing.push('financial_control_not_verified');
  if (missing.length) return { canRelease: false, reason: missing[0], missing };
  return { canRelease: true, reason: 'all_checks_passed' };
}

async function getSafetyControl(db) {
  const snap = await db.collection(COLLECTION).doc(CONTROL_DOC).get();
  return snap.exists ? snap.data() || {} : null;
}

async function setGlobalSafetyHold({
  db,
  active = true,
  safetyHold = SAFETY_HOLD,
  reason = '',
  nowMs = Date.now(),
  updatedBy = 'owner',
} = {}) {
  const { FieldValue } = require('firebase-admin/firestore');
  const ref = db.collection(COLLECTION).doc(CONTROL_DOC);
  const existingSnap = await ref.get();
  const existing = existingSnap.exists ? existingSnap.data() || {} : {};
  const patch = active
    ? {
        active: true,
        safetyHold: safetyHold || SAFETY_HOLD,
        holdType: safetyHold || SAFETY_HOLD,
        reason: String(reason || existing.reason || '').slice(0, 300),
        updatedAt: FieldValue.serverTimestamp(),
        updatedAtIso: new Date(nowMs).toISOString(),
        updatedBy,
      }
    : {
        active: false,
        safetyHold: '',
        holdType: '',
        reason: String(reason || 'released_after_verification').slice(0, 300),
        releasedAt: new Date(nowMs).toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
        updatedAtIso: new Date(nowMs).toISOString(),
        updatedBy,
      };
  await ref.set(patch, { merge: true });
  return { ...existing, ...patch };
}

async function setGlobalEmergencyStop({
  db,
  stop,
  reason = '',
  platform = '',
  nowMs = Date.now(),
} = {}) {
  const { FieldValue } = require('firebase-admin/firestore');
  const ref = db.collection(COLLECTION).doc(CONTROL_DOC);
  const existingSnap = await ref.get();
  const existing = existingSnap.exists ? existingSnap.data() || {} : {};
  const patch = {};
  if (platform) {
    const key = String(platform).toLowerCase();
    const stops =
      existing.platformStops && typeof existing.platformStops === 'object'
        ? { ...existing.platformStops }
        : {};
    if (stop) stops[key] = true;
    else delete stops[key];
    patch.platformStops = stops;
  } else {
    patch.globalEmergencyStop = Boolean(stop);
  }
  patch.emergencyReason = String(reason || '').slice(0, 300);
  patch.updatedAt = FieldValue.serverTimestamp();
  patch.updatedAtIso = new Date(nowMs).toISOString();
  patch.updatedBy = 'owner';
  await ref.set(patch, { merge: true });
  return { ...existing, ...patch };
}

async function recordPlatformPauseVerification({
  db,
  platform,
  verifiedPaused,
  status,
  note = '',
  nowMs = Date.now(),
}) {
  const { FieldValue } = require('firebase-admin/firestore');
  const ref = db.collection(COLLECTION).doc(CONTROL_DOC);
  const existingSnap = await ref.get();
  const existing = existingSnap.exists ? existingSnap.data() || {} : {};
  const statusMap = { ...(existing.platformPauseStatus || {}) };
  statusMap[platform] = {
    status: String(status || (verifiedPaused ? 'PAUSED_VERIFIED' : 'UNVERIFIED — MAY STILL SPEND')),
    verifiedPaused: verifiedPaused === true,
    note: String(note || '').slice(0, 300),
    checkedAt: new Date(nowMs).toISOString(),
  };
  const verifiedPausedPlatforms = Object.entries(statusMap)
    .filter(([, v]) => v && v.verifiedPaused === true)
    .map(([k]) => k);
  const unverifiedPlatforms = Object.entries(statusMap)
    .filter(([, v]) => !v || v.verifiedPaused !== true)
    .map(([k]) => k);
  await ref.set(
    {
      platformPauseStatus: statusMap,
      verifiedPausedPlatforms,
      unverifiedPlatforms,
      updatedAt: FieldValue.serverTimestamp(),
      updatedAtIso: new Date(nowMs).toISOString(),
    },
    { merge: true }
  );
  return { statusMap, verifiedPausedPlatforms, unverifiedPlatforms };
}

module.exports = {
  SAFETY_HOLD,
  COLLECTION,
  CONTROL_DOC,
  PLATFORMS,
  isGlobalSafetyHoldActive,
  isPlatformStopped,
  buildInitialHoldDoc,
  evaluateHoldRelease,
  getSafetyControl,
  setGlobalSafetyHold,
  setGlobalEmergencyStop,
  recordPlatformPauseVerification,
};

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
// New sequential growth platforms: keep the legacy initial-hold document shape
// for backward compatibility but allow platform-scoped stops/releases for these.
const GROWTH_PLATFORMS = Object.freeze(['bing_ads', 'pinterest_ads']);
const RELEASABLE_PLATFORMS = Object.freeze([...PLATFORMS, ...GROWTH_PLATFORMS]);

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

/**
 * Owner-confirmed manual pause (e.g. paused directly in the provider UI).
 * Tracked separately from independent API verification; automation must never
 * override an owner-paused campaign, even after a safety hold is released.
 */
function isPlatformOwnerPaused(control, platform) {
  if (!control || typeof control !== 'object') return false;
  const key = String(platform || '').toLowerCase();
  if (
    Array.isArray(control.ownerConfirmedPausedPlatforms) &&
    (control.ownerConfirmedPausedPlatforms.includes(key) ||
      control.ownerConfirmedPausedPlatforms.includes(`${key}_ads`))
  ) {
    return true;
  }
  const entry =
    control.platformPauseStatus && typeof control.platformPauseStatus === 'object'
      ? control.platformPauseStatus[key]
      : null;
  return Boolean(
    entry &&
    (entry.ownerConfirmedPaused === true ||
      entry.status === 'OWNER_CONFIRMED_PAUSED' ||
      (entry.status === 'PAUSED_VERIFIED' && entry.ownerConfirmedPaused === true))
  );
}

/**
 * Platform-scoped safety hold. The global hold normally blocks every platform,
 * but an explicit owner-approved release recorded for one platform lets that
 * platform proceed independently while all other platforms remain blocked.
 * Emergency stops, platform stops and owner manual pauses are separate and
 * always win.
 */
function isPlatformSafetyHoldActive(control, platform) {
  if (!isGlobalSafetyHoldActive(control)) return false;
  const key = String(platform || '').toLowerCase();
  const release =
    control && control.platformSafetyReleases && typeof control.platformSafetyReleases === 'object'
      ? control.platformSafetyReleases[key]
      : null;
  return !(release && release.released === true && release.approvedByOwner === true);
}

function listOwnerPausedPlatforms(control) {
  const found = new Set();
  if (!control || typeof control !== 'object') return [];
  if (Array.isArray(control.ownerConfirmedPausedPlatforms)) {
    for (const p of control.ownerConfirmedPausedPlatforms) {
      if (p) found.add(String(p).toLowerCase());
    }
  }
  if (control.platformPauseStatus && typeof control.platformPauseStatus === 'object') {
    for (const [key, entry] of Object.entries(control.platformPauseStatus)) {
      if (
        entry &&
        (entry.ownerConfirmedPaused === true || entry.status === 'OWNER_CONFIRMED_PAUSED')
      ) {
        found.add(String(key).toLowerCase());
      }
    }
  }
  return [...found];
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
  const ownerPausedPlatforms = listOwnerPausedPlatforms(control);
  if (ownerPausedPlatforms.length) {
    missing.push('owner_confirmed_paused_campaign_requires_explicit_owner_resume');
  }
  if (missing.length)
    return { canRelease: false, reason: missing[0], missing, ownerPausedPlatforms };
  return { canRelease: true, reason: 'all_checks_passed', ownerPausedPlatforms };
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

async function setPlatformSafetyRelease({
  db,
  platform,
  released,
  approvedByOwner = false,
  exactExpenditureCad = null,
  nowMs = Date.now(),
} = {}) {
  const { FieldValue } = require('firebase-admin/firestore');
  const key = String(platform || '').toLowerCase();
  if (!RELEASABLE_PLATFORMS.includes(key)) throw new Error('Invalid platform for safety release');
  if (released === true && approvedByOwner !== true) {
    throw new Error('Owner approval is required to release a platform safety hold');
  }
  const ref = db.collection(COLLECTION).doc(CONTROL_DOC);
  const existingSnap = await ref.get();
  const existing = existingSnap.exists ? existingSnap.data() || {} : {};
  const releases = {
    ...(existing.platformSafetyReleases && typeof existing.platformSafetyReleases === 'object'
      ? existing.platformSafetyReleases
      : {}),
  };
  if (released === true) {
    releases[key] = {
      released: true,
      approvedByOwner: true,
      exactExpenditureCad:
        exactExpenditureCad !== null && Number.isFinite(Number(exactExpenditureCad))
          ? Number(exactExpenditureCad)
          : null,
      approvedAt: new Date(nowMs).toISOString(),
      updatedAtIso: new Date(nowMs).toISOString(),
      updatedBy: 'owner',
    };
  } else {
    delete releases[key];
  }
  const patch = {
    platformSafetyReleases: releases,
    updatedAt: FieldValue.serverTimestamp(),
    updatedAtIso: new Date(nowMs).toISOString(),
    updatedBy: 'owner',
  };
  await ref.set(patch, { merge: true });
  return { ...existing, ...patch };
}

async function recordPlatformPauseVerification({
  db,
  platform,
  verifiedPaused,
  status,
  note = '',
  ownerConfirmedPaused = false,
  ownerConfirmedAt = null,
  ownerConfirmedBy = null,
  campaignName = null,
  nowMs = Date.now(),
}) {
  const { FieldValue } = require('firebase-admin/firestore');
  const ref = db.collection(COLLECTION).doc(CONTROL_DOC);
  const existingSnap = await ref.get();
  const existing = existingSnap.exists ? existingSnap.data() || {} : {};
  const statusMap = { ...(existing.platformPauseStatus || {}) };
  const previous = statusMap[platform] || {};
  const ownerConfirmed =
    ownerConfirmedPaused === true ||
    previous.ownerConfirmedPaused === true ||
    previous.status === 'OWNER_CONFIRMED_PAUSED';
  // Owner confirmation stays pending independent API verification until the
  // provider readback proves PAUSED; never overwrite it with generic unverified.
  const finalStatus = verifiedPaused
    ? 'PAUSED_VERIFIED'
    : ownerConfirmed
      ? 'OWNER_CONFIRMED_PAUSED'
      : String(status || 'UNVERIFIED — MAY STILL SPEND');
  statusMap[platform] = {
    status: finalStatus,
    verifiedPaused: verifiedPaused === true,
    ownerConfirmedPaused: ownerConfirmed,
    pendingIndependentVerification: ownerConfirmed && verifiedPaused !== true,
    ownerConfirmedAt: ownerConfirmedAt || previous.ownerConfirmedAt || null,
    ownerConfirmedBy: ownerConfirmedBy || previous.ownerConfirmedBy || null,
    campaignName: campaignName || previous.campaignName || null,
    note: String(
      note ||
        (ownerConfirmed && !verifiedPaused
          ? 'Owner confirmed manual pause; pending independent API verification'
          : '')
    ).slice(0, 300),
    checkedAt: new Date(nowMs).toISOString(),
  };
  const verifiedPausedPlatforms = Object.entries(statusMap)
    .filter(([, v]) => v && v.verifiedPaused === true)
    .map(([k]) => k);
  const unverifiedPlatforms = Object.entries(statusMap)
    .filter(([, v]) => !v || v.verifiedPaused !== true)
    .map(([k]) => k);
  const ownerConfirmedPausedPlatforms = Object.entries(statusMap)
    .filter(([, v]) => v && v.ownerConfirmedPaused === true)
    .map(([k]) => k);
  await ref.set(
    {
      platformPauseStatus: statusMap,
      verifiedPausedPlatforms,
      unverifiedPlatforms,
      ownerConfirmedPausedPlatforms,
      updatedAt: FieldValue.serverTimestamp(),
      updatedAtIso: new Date(nowMs).toISOString(),
    },
    { merge: true }
  );
  return {
    statusMap,
    verifiedPausedPlatforms,
    unverifiedPlatforms,
    ownerConfirmedPausedPlatforms,
  };
}

async function recordOwnerConfirmedPause({
  db,
  platform = 'google_ads',
  campaignName = 'Power Resume Builder',
  confirmedBy = 'owner',
  note = 'Owner manually paused campaign in provider UI; pending independent API verification',
  nowMs = Date.now(),
} = {}) {
  return recordPlatformPauseVerification({
    db,
    platform,
    verifiedPaused: false,
    status: 'OWNER_CONFIRMED_PAUSED',
    ownerConfirmedPaused: true,
    ownerConfirmedAt: new Date(nowMs).toISOString(),
    ownerConfirmedBy: confirmedBy,
    campaignName,
    note,
    nowMs,
  });
}

module.exports = {
  SAFETY_HOLD,
  COLLECTION,
  CONTROL_DOC,
  PLATFORMS,
  GROWTH_PLATFORMS,
  RELEASABLE_PLATFORMS,
  isGlobalSafetyHoldActive,
  isPlatformSafetyHoldActive,
  isPlatformStopped,
  isPlatformOwnerPaused,
  listOwnerPausedPlatforms,
  buildInitialHoldDoc,
  evaluateHoldRelease,
  getSafetyControl,
  setGlobalSafetyHold,
  setGlobalEmergencyStop,
  setPlatformSafetyRelease,
  recordPlatformPauseVerification,
  recordOwnerConfirmedPause,
};

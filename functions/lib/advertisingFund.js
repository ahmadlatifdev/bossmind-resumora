/**
 * Central advertising fund + multi-platform controller.
 * One shared 20% net-revenue allocation across all authorized platforms.
 * Unauthorized / unconfigured platforms stay DISABLED with zero spending.
 * Global SETUP_SAFETY_HOLD and owner emergency stops always block activation.
 */
'use strict';

const { budgetStatus, round2, convertUsdToCad } = require('./adsGuardrail');
const {
  isGlobalSafetyHoldActive,
  isPlatformStopped,
  isPlatformOwnerPaused,
  listOwnerPausedPlatforms,
  getSafetyControl,
  setGlobalSafetyHold,
  evaluateHoldRelease,
  recordPlatformPauseVerification,
} = require('./adSafetyLock');
const { syncGoogleAdsProtection, safeError } = require('./googleAdsController');

const CENTRAL_DOC = 'central_ad_fund';
const COLLECTION = 'ads_guardrails';
const DEFAULT_GOOGLE_CAMPAIGN = 'Power Resume Builder';

const PLATFORM_DEFS = Object.freeze([
  {
    id: 'google_ads',
    name: 'Google Ads (Search + YouTube Ads)',
    priority: 1,
    channel: 'google',
    // Developer token is obsolete (sunset 2026-09-09); OAuth refresh-token
    // credentials only. Customer ID defaults to the authorized account.
    env: ['GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_REFRESH_TOKEN'],
    optionalEnv: ['GOOGLE_ADS_CUSTOMER_ID', 'GOOGLE_ADS_LOGIN_CUSTOMER_ID'],
    currency: 'CAD',
    sharedGroup: 'google',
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

function computeCentralFund({
  guard,
  accounting = {},
  googleLive = null,
  platforms = [],
  safetyControl = null,
  nowMs = Date.now(),
}) {
  const holdActive = isGlobalSafetyHoldActive(safetyControl);
  const globalStop = Boolean(safetyControl && safetyControl.globalEmergencyStop === true);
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
  const monthlySpendUsd = round2(Math.max(0, Number(accounting.monthSpendCad) || 0));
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
  return {
    currency: 'CAD',
    reportingCurrency: 'USD',
    generatedAt: new Date(nowMs).toISOString(),
    confirmedEligibleRevenueUsd: eligibleRevenueUsd,
    totalAdvertisingAllowanceUsd: totalAllowanceUsd,
    totalAdvertisingAllowanceCad:
      (googleLive && googleLive.finance && Number(googleLive.finance.usdCadRate)) > 0
        ? convertUsdToCad(totalAllowanceUsd, googleLive.finance.usdCadRate)
        : null,
    reservePct,
    reservedFundsUsd: reserveUsd,
    outstandingLiabilitiesUsd,
    monthlySpendUsd,
    availableFundsUsd,
    sharedChannelAllocationsUsd: {
      google: Math.max(0, Number(sharedChannels.google) || 0),
      meta: Math.max(0, Number(sharedChannels.meta) || 0),
      linkedin: Math.max(0, Number(sharedChannels.linkedin) || 0),
      tiktok: Math.max(0, Number(sharedChannels.tiktok) || 0),
    },
    googleAuthorizedDailyBudgetCad: holdActive || globalStop ? 0 : googleAuthDailyCad,
    fundingConfirmed:
      eligibleRevenueUsd > 0 ||
      Boolean(
        googleLive && googleLive.finance && Number(googleLive.finance.promoCreditAvailableCad) > 0
      ),
    safetyHoldActive: holdActive,
    safetyHold: holdActive
      ? safetyControl.safetyHold || safetyControl.holdType || 'SETUP_SAFETY_HOLD'
      : null,
    globalEmergencyStop: globalStop,
    ownerPausedPlatforms: listOwnerPausedPlatforms(safetyControl),
    platformCount: platforms.length,
  };
}

function buildPlatformStates({
  guard,
  accounting,
  googleLive,
  platforms,
  safetyControl,
  conversionVerified,
}) {
  const holdActive = isGlobalSafetyHoldActive(safetyControl);
  const channels = guard.channels || {};
  return platforms.map((p) => {
    const platformStopped = isPlatformStopped(safetyControl, p.id);
    const stopped = holdActive || platformStopped;
    const ownerPaused = isPlatformOwnerPaused(safetyControl, p.id);
    const pauseEntry =
      safetyControl && safetyControl.platformPauseStatus
        ? safetyControl.platformPauseStatus[p.id] || null
        : null;
    const pauseVerified = Boolean(pauseEntry && pauseEntry.verifiedPaused === true);
    const ownerConfirmedPaused =
      ownerPaused || Boolean(pauseEntry && pauseEntry.ownerConfirmedPaused === true);
    if (p.id === 'google_ads') {
      const campaignStatus = googleLive && googleLive.campaign ? googleLive.campaign.status : null;
      const liveStatus = campaignStatus || (ownerPaused ? 'OWNER_CONFIRMED_PAUSED' : 'UNKNOWN');
      const connected = googleLive && googleLive.connectionStatus === 'CONNECTED_AND_VERIFIED';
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
        connected: Boolean(connected),
        connectionStatus:
          googleLive && googleLive.connectionStatus
            ? googleLive.connectionStatus
            : p.configured
              ? 'NOT_SYNCHRONIZED'
              : 'NOT_CONFIGURED',
        protectionStatus: protection,
        authorizedDailyBudgetCad: stopped ? 0 : authorizedCad,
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
        autoActivationStatus: stopped
          ? `BLOCKED:${holdActive ? 'SETUP_SAFETY_HOLD' : platformStopped ? 'PLATFORM_STOP' : 'OWNER_CONFIRMED_PAUSED'}`
          : ownerPaused
            ? 'BLOCKED:OWNER_CONFIRMED_PAUSED'
            : connected && conversionVerified && authorizedCad > 0
              ? 'ELIGIBLE_PROTECTED'
              : 'PAUSED_OR_BLOCKED',
        suspensionReason: holdActive
          ? 'SETUP_SAFETY_HOLD'
          : ownerPaused
            ? 'owner_confirmed_paused'
            : googleLive && googleLive.pauseReason
              ? googleLive.pauseReason
              : p.configured
                ? 'protection_not_verified'
                : 'credentials_missing',
        lastSyncAt: googleLive ? googleLive.lastSyncAt || null : null,
        lastSuccessSyncAt: googleLive ? googleLive.lastSuccessSyncAt || null : null,
        conversionVerified: conversionVerified === true,
        warnings: googleLive && Array.isArray(googleLive.warnings) ? googleLive.warnings : [],
      };
    }
    return {
      id: p.id,
      name: p.name,
      priority: p.priority,
      sharedGroup: p.sharedGroup,
      connected: false,
      connectionStatus: p.configured ? 'CONFIGURED_NOT_SYNCED' : 'NOT_CONFIGURED',
      protectionStatus: 'UNVERIFIED',
      authorizedDailyBudgetCad: 0,
      sharedAllocationUsd: Math.max(0, Number(channels[p.channel]) || 0),
      actualSpendTodayCad: null,
      actualSpendMonthCad: null,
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
      autoActivationStatus: 'DISABLED_ZERO_SPENDING',
      suspensionReason: p.configured
        ? 'ad_controller_not_verified'
        : `credentials_missing:${p.missing.join(',')}`,
      lastSyncAt: null,
      lastSuccessSyncAt: null,
      conversionVerified: conversionVerified === true,
      warnings: p.configured ? [] : [`Missing credentials: ${p.missing.join(', ')}`],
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
}) {
  const reasons = [];
  if (isGlobalSafetyHoldActive(safetyControl)) reasons.push('SETUP_SAFETY_HOLD');
  if (safetyControl && safetyControl.globalEmergencyStop === true)
    reasons.push('GLOBAL_EMERGENCY_STOP');
  if (isPlatformStopped(safetyControl, platformState.id)) reasons.push('OWNER_MANUAL_STOP');
  if (
    isPlatformOwnerPaused(safetyControl, platformState.id) ||
    platformState.ownerConfirmedPaused === true
  ) {
    reasons.push('OWNER_CONFIRMED_PAUSED');
  }
  if (!fundingConfirmed || fund.confirmedEligibleRevenueUsd <= 0)
    reasons.push('FUNDING_UNCONFIRMED');
  if (!platformState.connected || !apiVerified) reasons.push('PROTECTION_DISCONNECTED');
  if (!conversionVerified) reasons.push('CONVERSION_TRACKING_NOT_VERIFIED');
  if (!campaignApproved) reasons.push('CAMPAIGN_NOT_APPROVED');
  if (!minBudgetSatisfied) reasons.push('MIN_BUDGET_NOT_SATISFIED');
  if (
    Number(platformState.authorizedDailyBudgetCad) <= 0 &&
    Number(fund.googleAuthorizedDailyBudgetCad) <= 0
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

async function syncCentralAdvertisingFund({
  db,
  env = process.env,
  nowMs = Date.now(),
  trigger = 'manual',
  notify,
} = {}) {
  if (!db) throw new Error('Firestore db required');
  const { FieldValue } = require('firebase-admin/firestore');
  const { logAudit } = require('./auditLog');
  const asOf = new Date(nowMs).toISOString().slice(0, 10);
  const collection = db.collection(COLLECTION);

  // Run Google Ads protection controller (fail-closed, respects safety hold).
  let googleSync = null;
  try {
    googleSync = await syncGoogleAdsProtection({ db, env, nowMs, notify });
  } catch (err) {
    googleSync = { ok: false, error: safeError(err) };
  }

  const [settingsSnap, daysSnap, accountingSnap, safetyControl, googleLiveSnap] = await Promise.all(
    [
      collection.doc('settings').get(),
      collection.where('date', '<=', asOf).orderBy('date', 'desc').limit(31).get(),
      collection.doc('google_ads_accounting').get(),
      getSafetyControl(db),
      collection.doc('google_ads_live_state').get(),
    ]
  );
  const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
  const days = daysSnap.docs.map((d) => d.data());
  const accounting = accountingSnap.exists ? accountingSnap.data() || {} : {};
  const googleLive = googleLiveSnap.exists ? googleLiveSnap.data() || null : null;
  const guard = budgetStatus(settings, days, asOf);
  const platforms = discoverPlatforms(env);
  const conversionVerified = conversionTrackingVerified(env, accounting);
  const fund = computeCentralFund({
    guard,
    accounting,
    googleLive,
    platforms,
    safetyControl,
    nowMs,
  });
  const platformStates = buildPlatformStates({
    guard,
    accounting,
    googleLive,
    platforms,
    safetyControl,
    conversionVerified,
  });
  const activationDecisions = Object.fromEntries(
    platformStates.map((p) => [
      p.id,
      evaluateAutomaticActivation({
        platformState: p,
        fund,
        safetyControl,
        conversionVerified,
        campaignApproved: p.id === 'google_ads' ? true : false,
        fundingConfirmed: fund.fundingConfirmed,
        apiVerified: p.connected,
        minBudgetSatisfied: p.id === 'google_ads' ? Number(p.authorizedDailyBudgetCad) >= 1 : false,
      }),
    ])
  );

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
    updatedAt: FieldValue.serverTimestamp(),
    updatedAtIso: new Date(nowMs).toISOString(),
  };
  await collection.doc(CENTRAL_DOC).set(doc, { merge: true });
  await logAudit(db, {
    actorLevel: 'system',
    endpoint: 'advertisingFund',
    action: 'sync',
    targetId: 'central',
    summary: `trigger=${trigger} eligibleRevenueUsd=$${fund.confirmedEligibleRevenueUsd} total20=$${fund.totalAdvertisingAllowanceUsd} available=$${fund.availableFundsUsd} hold=${fund.safetyHoldActive ? fund.safetyHold : 'off'} platforms=${platformStates.map((p) => `${p.id}:${p.connectionStatus}/${p.deliveryStatus}`).join(' ')}`,
    success: true,
  });
  return {
    ok: true,
    fund,
    platforms: platformStates,
    activationDecisions,
    safetyHold: doc.safetyHold,
    holdReleaseEvaluation: releaseEval,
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
  computeCentralFund,
  buildPlatformStates,
  evaluateAutomaticActivation,
  watchdogEvaluate,
  syncCentralAdvertisingFund,
  runAdvertisingWatchdog,
  verifyAndRecordGooglePause,
};

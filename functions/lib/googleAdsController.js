/**
 * Live Google Ads protection controller.
 * Connects the shared net20 financial guardrail + CAD Google Ads finance engine
 * to the single Smart campaign ("Power Resume Builder") through Google Ads REST
 * API operations, with fail-closed protection, read-back verification,
 * idempotent Firestore locking, audit logging and failure notifications.
 *
 * No secrets are logged or returned. When credentials are absent the controller
 * records NOT_CONFIGURED / UNVERIFIED and never fabricates live status.
 */
'use strict';

const {
  computeGoogleAdsFinance,
  budgetStatus,
  round2,
  convertUsdToCad,
} = require('./adsGuardrail');
const googleAdsClient = require('./googleAdsClient');
const { isGlobalSafetyHoldActive, isPlatformOwnerPaused, SAFETY_HOLD } = require('./adSafetyLock');

const APPROVED_MAX_DAILY_BUDGET_CAD = 2;
const DEFAULT_MAX_REPORTING_LAG_HOURS = 72;
const LOCK_TTL_MS = 5 * 60 * 1000;
const ALERT_THROTTLE_MS = 60 * 60 * 1000;
const TARGET_CAMPAIGN_NAME = 'Power Resume Builder';
const RECORDED_PERSONAL_PAYMENT_CAD = 30;

function safeError(err) {
  const msg = err && err.message ? String(err.message) : String(err || 'unknown');
  return msg
    .replace(
      /(refresh_token|client_secret|developer[-_ ]?token|access_token|authorization)\s*[=:]\s*\S+/gi,
      '$1=***'
    )
    .slice(0, 300);
}

function isLockActive(lock, nowMs = Date.now()) {
  if (!lock || !lock.lockUntil) return false;
  const until = Date.parse(String(lock.lockUntil));
  return Number.isFinite(until) && until > nowMs;
}

/**
 * Assess live API/spend health. Missing/stale data is NEVER treated as zero spend.
 */
function assessLiveHealth(
  live,
  { nowMs = Date.now(), maxReportingLagHours = DEFAULT_MAX_REPORTING_LAG_HOURS } = {}
) {
  const errors = [];
  const warnings = [];
  if (!live || live.connected !== true) {
    errors.push((live && live.error) || 'google_ads_api_unavailable');
    return {
      valid: false,
      connected: false,
      canControl: false,
      errors,
      warnings,
      spendReliable: false,
    };
  }
  if (!live.account) errors.push('account_info_missing');
  else if (String(live.account.currencyCode || '').toUpperCase() !== 'CAD') {
    errors.push('account_currency_not_CAD');
  }
  if (live.account && live.account.timeZone && live.account.timeZone !== 'America/Toronto') {
    warnings.push(`account_timezone_${live.account.timeZone}`);
  }
  if (!live.campaignFound || !live.campaign) errors.push('campaign_not_found');
  const spend = live.spend;
  let spendReliable = false;
  if (!spend || !spend.latestReportDate) {
    errors.push('missing_spend_report');
  } else if (!Number.isFinite(spend.staleHours) || spend.staleHours > maxReportingLagHours) {
    errors.push('stale_spend_report');
  } else {
    spendReliable = true;
    if (!spend.todayReported) warnings.push('today_spend_reporting_delayed');
  }
  const canControl = Boolean(live.connected && live.account && live.campaignFound && live.campaign);
  return {
    valid: errors.length === 0,
    connected: true,
    canControl,
    errors,
    warnings,
    spendReliable,
  };
}

/**
 * Pure decision engine.
 * @param {object} input
 */
function decideGoogleAdsControl({
  finance,
  live,
  accounting = {},
  ownerManualPause = false,
  globalSafetyHold = false,
  safetyHoldType = SAFETY_HOLD,
  approvedMaxDailyBudgetCad = APPROVED_MAX_DAILY_BUDGET_CAD,
  maxReportingLagHours = DEFAULT_MAX_REPORTING_LAG_HOURS,
  nowMs = Date.now(),
}) {
  const health = assessLiveHealth(live, { nowMs, maxReportingLagHours });
  const liveCampaign = live && live.campaign ? live.campaign : null;
  const liveBudgetCad = liveCampaign ? Number(liveCampaign.budgetAmountCad) || 0 : 0;
  const liveStatus = liveCampaign ? String(liveCampaign.status || 'UNKNOWN') : 'UNKNOWN';
  const capCad = Math.min(
    APPROVED_MAX_DAILY_BUDGET_CAD,
    Math.max(0, Number(approvedMaxDailyBudgetCad) || APPROVED_MAX_DAILY_BUDGET_CAD)
  );
  const warnings = [...health.warnings];
  const errors = [...health.errors];
  if (Number(approvedMaxDailyBudgetCad) > APPROVED_MAX_DAILY_BUDGET_CAD) {
    warnings.push('requested_cap_above_approved_CA$2_capped');
  }
  if (liveCampaign && liveBudgetCad > capCad + 0.01) {
    warnings.push('live_budget_above_approved_cap');
  }
  const promo = finance && finance.promoCredit ? finance.promoCredit : { status: 'unverified' };
  if (promo.counted !== true)
    warnings.push(`promo_credit_${promo.status || 'unverified'}_not_counted`);
  if (accounting && accounting.personalPaymentCad !== undefined) {
    // Recorded personal payment is informational only, never revenue/funding.
  }

  const failClosed = !health.valid;
  const pausedByFinance = !finance || finance.paused === true;
  const paused = Boolean(ownerManualPause || globalSafetyHold || failClosed || pausedByFinance);
  const effectiveAllowanceCad = paused
    ? 0
    : round2(Math.min(capCad, Number(finance.effectiveDailyBudgetCad) || 0));
  const desiredCampaignStatus = paused
    ? 'PAUSED'
    : effectiveAllowanceCad > 0
      ? 'ENABLED'
      : 'PAUSED';
  const desiredDailyBudgetCad = desiredCampaignStatus === 'ENABLED' ? effectiveAllowanceCad : 0;

  let pauseReason = null;
  if (ownerManualPause) pauseReason = 'owner_manual_pause';
  else if (globalSafetyHold) pauseReason = safetyHoldType || SAFETY_HOLD;
  else if (failClosed) pauseReason = health.errors[0] || 'protection_unverified';
  else if (pausedByFinance) pauseReason = finance.pauseReason || 'insufficient_funding';

  const actions = [];
  const canControl = health.canControl;
  if (canControl && liveCampaign) {
    if (desiredCampaignStatus === 'PAUSED') {
      if (liveStatus !== 'PAUSED') {
        actions.push({
          type: 'set_status',
          status: 'PAUSED',
          reason: pauseReason || 'protection_pause',
        });
      }
      // Reduce unauthorized/over-cap budget even while paused (status action first).
      if (liveBudgetCad > capCad + 0.01) {
        actions.push({
          type: 'set_budget',
          amountCad: capCad,
          reason: 'reduce_budget_to_approved_cap',
          budgetIncrease: false,
        });
      }
    } else {
      // Budget first, then enable; never increase above approved CA$2 cap.
      if (Math.abs(liveBudgetCad - effectiveAllowanceCad) > 0.01) {
        actions.push({
          type: 'set_budget',
          amountCad: effectiveAllowanceCad,
          reason:
            liveBudgetCad > effectiveAllowanceCad
              ? 'reduce_budget_to_funding_allowance'
              : 'increase_budget_within_approved_cap',
          budgetIncrease: liveBudgetCad < effectiveAllowanceCad,
        });
      }
      if (liveStatus !== 'ENABLED') {
        actions.push({
          type: 'set_status',
          status: 'ENABLED',
          reason: 'funding_sufficient_protection_checks_pass',
        });
      }
    }
    if (actions.some((a) => a.type === 'set_budget' && a.amountCad > capCad + 0.01)) {
      // Defensive: never emit an action above approved cap.
      for (const a of actions) {
        if (a.type === 'set_budget') a.amountCad = Math.min(a.amountCad, capCad);
      }
    }
  }

  let protectionStatus = 'UNVERIFIED';
  if (!health.connected) protectionStatus = 'UNVERIFIED';
  else if (ownerManualPause) protectionStatus = 'OWNER_PAUSED';
  else if (globalSafetyHold) protectionStatus = 'SAFETY_HOLD';
  else if (failClosed) protectionStatus = 'FAIL_CLOSED';
  else if (paused) protectionStatus = 'PAUSED_BY_PROTECTION';
  else if (desiredCampaignStatus === 'ENABLED') protectionStatus = 'ACTIVE_PROTECTED';
  else protectionStatus = 'PAUSED_BY_PROTECTION';

  return {
    canControl,
    connectionVerified: health.connected && health.valid,
    protectionStatus,
    paused,
    pauseReason,
    failClosed,
    ownerManualPause: ownerManualPause === true,
    globalSafetyHold: globalSafetyHold === true,
    approvedMaxDailyBudgetCad: capCad,
    effectiveAllowanceCad,
    desiredCampaignStatus,
    desiredDailyBudgetCad,
    liveStatus,
    liveBudgetCad,
    actions,
    warnings,
    errors,
    spendReliable: health.spendReliable,
    health,
  };
}

/**
 * Compute the live finance snapshot using live API spend when reliable, shared
 * guardrail googleEffective cap, verified promo credit only, reserves & liabilities.
 */
function computeLiveFinance({
  netUsd = 0,
  usdCadRate = 0,
  sharedGoogleEffectiveUsd,
  accounting = {},
  liveSpend = null,
  liveConnected = false,
  dayKey = new Date().toISOString().slice(0, 10),
  ownerManualPause = false,
  nowMs = Date.now(),
}) {
  const dailyAverageBudgetCad =
    accounting.dailyAverageBudgetCad !== undefined
      ? Math.max(0, Number(accounting.dailyAverageBudgetCad) || 0)
      : APPROVED_MAX_DAILY_BUDGET_CAD;
  const accountingLiabilities = Math.max(0, Number(accounting.outstandingLiabilitiesCad) || 0);
  const useLiveSpend = Boolean(liveConnected && liveSpend && liveSpend.latestReportDate);
  let unreportedReserveCad = 0;
  if (
    useLiveSpend &&
    liveSpend.todayReported !== true &&
    Number.isFinite(liveSpend.staleHours) &&
    liveSpend.staleHours <= DEFAULT_MAX_REPORTING_LAG_HOURS
  ) {
    unreportedReserveCad = dailyAverageBudgetCad;
  }
  const monthSpendCad = useLiveSpend
    ? Number(liveSpend.monthCad) || 0
    : Math.max(0, Number(accounting.monthSpendCad) || 0);
  const todaySpendCad = useLiveSpend
    ? liveSpend.todayReported
      ? Number(liveSpend.todayCad) || 0
      : 0
    : accounting.spendDayKey === dayKey
      ? Math.max(0, Number(accounting.todaySpendCad) || 0)
      : 0;
  const finance = computeGoogleAdsFinance({
    netUsd,
    usdCadRate,
    promoCredit: accounting.promoCredit || null,
    monthSpendCad,
    todaySpendCad,
    outstandingLiabilitiesCad: accountingLiabilities + unreportedReserveCad,
    sharedGoogleEffectiveUsd,
    dayKey,
    explicitPause: ownerManualPause === true || accounting.paused === true,
    settings: {
      minCampaignDailyBudgetCad: accounting.minCampaignDailyBudgetCad,
      dailyAverageBudgetCad,
    },
    nowMs,
  });
  return {
    finance,
    dayKey,
    spendSource: useLiveSpend ? 'google_ads_api' : 'unavailable',
    spendReliable: useLiveSpend,
    spendTimeZone: liveSpend && liveSpend.timeZone ? liveSpend.timeZone : null,
    unreportedReserveCad,
    accountingLiabilitiesCad: accountingLiabilities,
    actualSpendTodayCad: useLiveSpend
      ? liveSpend.todayReported
        ? liveSpend.todayCad
        : null
      : null,
    actualSpendMonthCad: useLiveSpend ? liveSpend.monthCad : null,
  };
}

/**
 * Execute a control plan via injected Google Ads client methods and verify with
 * independent read-back. Returns errors instead of throwing on API failures.
 */
async function executeControlPlan({
  decision,
  liveCampaign,
  config,
  client = googleAdsClient,
  fetchImpl = fetch,
  nowMs = Date.now(),
  campaignName = TARGET_CAMPAIGN_NAME,
}) {
  const executed = [];
  const errors = [];
  if (!decision.canControl || !liveCampaign || !liveCampaign.resourceName) {
    return { executed, errors, readback: null, readbackVerified: false, skipped: true };
  }
  if (decision.failClosed || decision.desiredCampaignStatus === 'PAUSED') {
    // Do not apply budget changes unless explicitly planned; status pause is first.
  }
  for (const action of decision.actions) {
    try {
      if (action.type === 'set_status') {
        await client.mutateCampaignStatus(config, liveCampaign.resourceName, action.status, {
          fetchImpl,
          nowMs,
        });
        executed.push({ ...action, ok: true, at: new Date(nowMs).toISOString() });
      } else if (action.type === 'set_budget') {
        if (!liveCampaign.budgetResourceName) throw new Error('campaign_budget_resource_missing');
        if (action.amountCad > APPROVED_MAX_DAILY_BUDGET_CAD + 0.01) {
          throw new Error('budget_increase_above_approved_cap_blocked');
        }
        await client.mutateCampaignBudget(
          config,
          liveCampaign.budgetResourceName,
          action.amountCad,
          { fetchImpl, nowMs }
        );
        executed.push({ ...action, ok: true, at: new Date(nowMs).toISOString() });
      }
    } catch (err) {
      const msg = safeError(err);
      errors.push(`${action.type}:${msg}`);
      executed.push({ ...action, ok: false, error: msg, at: new Date(nowMs).toISOString() });
      break; // fail-closed: stop subsequent actions (e.g. never enable after failed budget update)
    }
  }
  let readback = null;
  let readbackVerified = false;
  try {
    const state = await client.readCampaignState(config, { campaignName }, fetchImpl, nowMs);
    readback = state && state.campaign ? state.campaign : null;
  } catch (err) {
    errors.push(`readback:${safeError(err)}`);
  }
  if (readback && errors.length === 0) {
    const statusOk = String(readback.status || '') === decision.desiredCampaignStatus;
    const budgetOk =
      decision.desiredCampaignStatus === 'ENABLED'
        ? Math.abs(Number(readback.budgetAmountCad) - decision.desiredDailyBudgetCad) <= 0.01
        : Number(readback.budgetAmountCad) <= APPROVED_MAX_DAILY_BUDGET_CAD + 0.01;
    readbackVerified = statusOk && budgetOk;
    if (!readbackVerified) {
      errors.push(
        `readback_mismatch:status=${readback.status},budget=${readback.budgetAmountCad},desired=${decision.desiredCampaignStatus}/${decision.desiredDailyBudgetCad}`
      );
    }
  }
  return { executed, errors, readback, readbackVerified, skipped: false };
}

function buildLiveState({
  config,
  live,
  financeSnapshot,
  decision,
  execution,
  accounting = {},
  ownerManualPause = false,
  ownerConfirmedPaused = false,
  nowMs = Date.now(),
  previousState = null,
  runId = '',
}) {
  const connected = Boolean(live && live.connected);
  const readbackVerified = execution ? execution.readbackVerified === true : false;
  const executionFailed = Boolean(execution && execution.errors && execution.errors.length);
  const connectionVerified = Boolean(
    config.configured && connected && decision.health.valid && readbackVerified && !executionFailed
  );
  let connectionStatus = 'NOT_CONFIGURED';
  if (config.configured) {
    if (!connected) connectionStatus = 'DISCONNECTED';
    else if (connectionVerified) connectionStatus = 'CONNECTED_AND_VERIFIED';
    else connectionStatus = 'CONNECTED_UNVERIFIED';
  }
  const finalCampaign =
    execution && execution.readback ? execution.readback : live && live.campaign;
  const ownerPauseReadbackVerified = Boolean(
    ownerManualPause === true &&
    readbackVerified &&
    finalCampaign &&
    String(finalCampaign.status || '') === 'PAUSED'
  );
  const finance = financeSnapshot && financeSnapshot.finance ? financeSnapshot.finance : {};
  const previousSuccess =
    previousState && previousState.lastSuccessSyncAt ? previousState.lastSuccessSyncAt : null;
  return {
    accountId: config.customerId || googleAdsClient.TARGET_CUSTOMER_ID,
    campaignName: TARGET_CAMPAIGN_NAME,
    connectionStatus,
    connectionVerified,
    protectionStatus: decision.protectionStatus,
    protectionPaused: decision.paused,
    pauseReason: decision.pauseReason,
    warnings: [
      ...new Set([...(decision.warnings || []), ...(execution ? execution.errors || [] : [])]),
    ],
    errors: [
      ...new Set([...(decision.errors || []), ...(execution ? execution.errors || [] : [])]),
    ],
    ownerManualPause: ownerManualPause === true,
    ownerConfirmedPaused: ownerConfirmedPaused === true || ownerManualPause === true,
    ownerPauseVerification: ownerManualPause
      ? {
          status: ownerPauseReadbackVerified ? 'PAUSED_VERIFIED' : 'OWNER_CONFIRMED_PAUSED',
          pendingIndependentVerification: !ownerPauseReadbackVerified,
          note: 'Automation never auto-resumes an owner-paused campaign.',
        }
      : null,
    globalSafetyHold: decision.globalSafetyHold === true,
    readbackVerified,
    lastSyncAt: new Date(nowMs).toISOString(),
    lastSuccessSyncAt: connectionVerified ? new Date(nowMs).toISOString() : previousSuccess,
    syncRunId: runId || null,
    campaign: finalCampaign
      ? {
          id: finalCampaign.id || null,
          name: finalCampaign.name || TARGET_CAMPAIGN_NAME,
          status: finalCampaign.status || 'UNKNOWN',
          advertisingChannelType: finalCampaign.advertisingChannelType || '',
          budgetAmountCad: Number(finalCampaign.budgetAmountCad) || 0,
          currencyCode: finalCampaign.currencyCode || 'CAD',
          resourceName: finalCampaign.resourceName || null,
          budgetResourceName: finalCampaign.budgetResourceName || null,
        }
      : null,
    account: live && live.account ? live.account : null,
    conversionActions: live && Array.isArray(live.conversionActions) ? live.conversionActions : [],
    conversionActionsError:
      live && live.conversionActionsError ? live.conversionActionsError : null,
    billingInfo: live && live.billingInfo ? live.billingInfo : null,
    liveSpend:
      live && live.spend
        ? {
            timeZone: live.spend.timeZone || (live.account && live.account.timeZone) || null,
            todayKey: live.spend.todayKey || null,
            todayReported: live.spend.todayReported === true,
            todayCad: live.spend.todayCad,
            monthCad: live.spend.monthCad,
            last7Cad: live.spend.last7Cad,
            latestReportDate: live.spend.latestReportDate,
            staleHours: live.spend.staleHours,
            dataComplete: live.spend.dataComplete === true,
          }
        : null,
    finance: {
      currency: 'CAD',
      spendDayKey: financeSnapshot ? financeSnapshot.dayKey : null,
      spendTimeZone: financeSnapshot ? financeSnapshot.spendTimeZone : null,
      usdCadRate: finance.usdCadRate ?? null,
      realizedRevenueMonthUsd: finance.eligibleNetUsd ?? 0,
      totalAdvertisingAllocationPct: finance.revenueAllocationPct ?? 0.2,
      sharedGoogleEffectiveUsd: finance.sharedGoogleEffectiveUsd ?? null,
      sharedGoogleEffectiveCad: finance.sharedGoogleEffectiveCad ?? null,
      revenueFundingCad: finance.revenueFundingCad ?? 0,
      rawRevenueFundingCad: finance.rawRevenueFundingCad ?? 0,
      promoCreditAvailableCad: finance.promoCreditAvailableCad ?? 0,
      promoCreditStatus: finance.promoCredit ? finance.promoCredit.status : 'unverified',
      promoCreditExpiresAt: finance.promoCredit ? finance.promoCredit.expiresAt : null,
      reserveCad: finance.reserveCad ?? 0,
      reservePct: finance.reservePct ?? 0,
      outstandingLiabilitiesCad: finance.outstandingLiabilitiesCad ?? 0,
      unreportedReserveCad: financeSnapshot ? financeSnapshot.unreportedReserveCad : 0,
      availableAdvertisingFundsCad: finance.availableFundingCad ?? 0,
      dailyAverageBudgetCad: finance.dailyAverageBudgetCad ?? APPROVED_MAX_DAILY_BUDGET_CAD,
      monthlyCeilingCad: finance.monthlyCeilingCad ?? 61,
      monthlyRemainingCad: finance.monthlyRemainingCad ?? 0,
      effectiveDailyBudgetCad: finance.effectiveDailyBudgetCad ?? 0,
      googleAuthorizedDailyBudgetCad: decision.effectiveAllowanceCad,
      actualSpendTodayCad: financeSnapshot ? financeSnapshot.actualSpendTodayCad : null,
      actualSpendMonthCad: financeSnapshot ? financeSnapshot.actualSpendMonthCad : null,
      spendSource: financeSnapshot ? financeSnapshot.spendSource : 'unavailable',
      spendReliable: financeSnapshot ? financeSnapshot.spendReliable : false,
      personalPaymentRecordedCad: RECORDED_PERSONAL_PAYMENT_CAD,
      personalPaymentIsBusinessRevenue: false,
      personalPaymentVerified: false,
      ownerFundedMode: false,
    },
    lastAction:
      execution && execution.executed && execution.executed.length ? execution.executed : null,
    lastError:
      execution && execution.errors && execution.errors.length
        ? execution.errors[0]
        : live && live.error
          ? live.error
          : null,
  };
}

async function defaultNotify({ subject, text }) {
  try {
    const { sendEmail } = require('./emailTemplates');
    await sendEmail({
      to: 'bossmind369@gmail.com',
      subject,
      text,
      html: `<pre>${String(text).replace(/</g, '&lt;')}</pre>`,
    });
  } catch (err) {
    console.error('[googleAdsProtection] notify failed', safeError(err));
  }
}

/**
 * Production scheduled/admin sync. Requires Firestore + optional credentials.
 * Uses atomic transaction lock, idempotent readback, audit log and alerts.
 */
async function syncGoogleAdsProtection(deps = {}) {
  const nowMs = deps.nowMs || Date.now();
  const {
    db,
    env = process.env,
    client = googleAdsClient,
    fetchImpl = fetch,
    notify = defaultNotify,
    fxProvider,
    campaignName = TARGET_CAMPAIGN_NAME,
    runId = `ga_${nowMs}_${Math.random().toString(36).slice(2, 8)}`,
  } = deps;
  if (!db) throw new Error('Firestore db required');
  const { FieldValue } = require('firebase-admin/firestore');
  const { logAudit } = require('./auditLog');
  const { getFxRates } = require('./financeLedger');

  const lockRef = db.collection('ads_guardrails').doc('google_ads_controller_lock');
  const acquired = await db.runTransaction(async (tx) => {
    const snap = await tx.get(lockRef);
    const lock = snap.exists ? snap.data() || {} : {};
    if (isLockActive(lock, nowMs)) return false;
    tx.set(
      lockRef,
      {
        runId,
        lockUntil: new Date(nowMs + LOCK_TTL_MS).toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    return true;
  });
  if (!acquired) {
    return { ok: true, skipped: 'concurrent_run_lock_active', runId };
  }

  const config = deps.config || googleAdsClient.getGoogleAdsConfig(env);
  const asOf = new Date(nowMs).toISOString().slice(0, 10);
  const collection = db.collection('ads_guardrails');
  const stateRef = collection.doc('google_ads_live_state');
  try {
    const [settingsSnap, daysSnap, accountingSnap, controlSnap, safetySnap, prevSnap] =
      await Promise.all([
        collection.doc('settings').get(),
        collection.where('date', '<=', asOf).orderBy('date', 'desc').limit(31).get(),
        collection.doc('google_ads_accounting').get(),
        collection.doc('google_ads_control').get(),
        collection.doc('global_safety_control').get(),
        stateRef.get(),
      ]);
    const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
    const days = daysSnap.docs.map((d) => d.data());
    const accounting = accountingSnap.exists ? accountingSnap.data() || {} : {};
    const control = controlSnap.exists ? controlSnap.data() || {} : {};
    const safetyControl = safetySnap.exists ? safetySnap.data() || {} : {};
    const previousState = prevSnap.exists ? prevSnap.data() || {} : null;
    const ownerConfirmedPaused = isPlatformOwnerPaused(safetyControl, 'google_ads');
    // Owner-confirmed manual pause (from provider UI or owner control) is
    // persistent and can never be auto-resumed by the controller.
    const ownerManualPause = control.ownerManualPause === true || ownerConfirmedPaused;
    const globalSafetyHold = isGlobalSafetyHoldActive(safetyControl);
    const safetyHoldType = String(
      safetyControl.safetyHold || safetyControl.holdType || SAFETY_HOLD
    );
    const guard = budgetStatus(settings, days, asOf);
    let usdCadRate = 0;
    try {
      const rates = await (fxProvider ? fxProvider() : getFxRates());
      usdCadRate = Number(rates && rates.CAD) || 0;
    } catch {
      usdCadRate = 0;
    }

    let live = { connected: false, error: 'google_ads_credentials_missing' };
    if (config.configured) {
      try {
        const account = await client.readAccountInfo(config, fetchImpl, nowMs);
        const timeZone = account.timeZone || 'America/Toronto';
        const campaignState = await client.readCampaignState(
          config,
          { campaignName },
          fetchImpl,
          nowMs
        );
        const spend = await client.readCampaignSpend(
          config,
          { campaignName, nowMs, timeZone },
          fetchImpl
        );
        let conversionActions = [];
        let conversionActionsError = null;
        if (typeof client.readConversionActions === 'function') {
          try {
            conversionActions = await client.readConversionActions(config, { fetchImpl, nowMs });
          } catch (err) {
            conversionActionsError = safeError(err);
          }
        }
        let billingInfo = null;
        if (typeof client.readBillingInfo === 'function') {
          try {
            billingInfo = await client.readBillingInfo(config, { fetchImpl, nowMs });
          } catch (err) {
            billingInfo = { accessible: false, errors: [safeError(err)] };
          }
        }
        live = {
          connected: true,
          account,
          timeZone,
          campaignFound: campaignState && campaignState.found === true,
          campaign: campaignState && campaignState.campaign ? campaignState.campaign : null,
          matches: campaignState ? campaignState.matches : 0,
          spend,
          conversionActions,
          conversionActionsError,
          billingInfo,
        };
      } catch (err) {
        live = { connected: false, error: safeError(err) };
      }
    }

    const tzDateKeyFn =
      typeof client.dateKeyInTimeZone === 'function'
        ? client.dateKeyInTimeZone
        : googleAdsClient.dateKeyInTimeZone;
    const spendDayKey =
      live.account && live.account.timeZone
        ? tzDateKeyFn(nowMs, live.account.timeZone)
        : live.spend && live.spend.todayKey
          ? live.spend.todayKey
          : asOf;

    const financeSnapshot = computeLiveFinance({
      netUsd: Number(guard.monthlyNetUsd) || 0,
      usdCadRate,
      sharedGoogleEffectiveUsd: Number(guard.googleEffective) || 0,
      accounting,
      liveSpend: live.spend || null,
      liveConnected: live.connected === true,
      dayKey: spendDayKey,
      ownerManualPause: ownerManualPause || globalSafetyHold,
      nowMs,
    });

    let decision = decideGoogleAdsControl({
      finance: financeSnapshot.finance,
      live,
      accounting,
      ownerManualPause,
      globalSafetyHold,
      safetyHoldType,
      approvedMaxDailyBudgetCad: APPROVED_MAX_DAILY_BUDGET_CAD,
      nowMs,
    });

    let execution = {
      executed: [],
      errors: [],
      readback: live.campaign || null,
      readbackVerified: false,
      skipped: true,
    };
    if (decision.canControl && live.campaign) {
      execution = await executeControlPlan({
        decision,
        liveCampaign: live.campaign,
        config,
        client,
        fetchImpl,
        nowMs,
        campaignName,
      });
      // If enabling/readback failed, fail closed and attempt pause where authorized.
      if (!execution.readbackVerified && execution.errors.length && execution.readback) {
        if (String(execution.readback.status || '') !== 'PAUSED') {
          try {
            await client.mutateCampaignStatus(config, execution.readback.resourceName, 'PAUSED', {
              fetchImpl,
              nowMs,
            });
            execution.errors.push('emergency_pause_attempted_after_readback_failure');
          } catch (err) {
            execution.errors.push(`emergency_pause_failed:${safeError(err)}`);
          }
        }
        decision = {
          ...decision,
          protectionStatus: 'FAIL_CLOSED',
          paused: true,
          pauseReason: execution.errors[0] || 'readback_verification_failed',
          effectiveAllowanceCad: 0,
          desiredCampaignStatus: 'PAUSED',
          desiredDailyBudgetCad: 0,
          warnings: [...decision.warnings, ...execution.errors],
        };
      }
    }

    const state = buildLiveState({
      config,
      live,
      financeSnapshot,
      decision,
      execution,
      accounting,
      ownerManualPause,
      ownerConfirmedPaused,
      nowMs,
      previousState,
      runId,
    });
    await stateRef.set({ ...state, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

    const hadFailure =
      ['FAIL_CLOSED', 'UNVERIFIED', 'DISCONNECTED', 'NOT_CONFIGURED'].includes(
        state.connectionStatus
      ) ||
      decision.protectionStatus === 'FAIL_CLOSED' ||
      execution.errors.length > 0;
    const actionsTaken = execution.executed && execution.executed.length > 0;
    if (
      actionsTaken ||
      hadFailure ||
      state.protectionStatus !== (previousState && previousState.protectionStatus)
    ) {
      await logAudit(db, {
        actorLevel: 'system',
        endpoint: 'googleAdsProtection',
        action: actionsTaken ? 'control' : 'sync',
        targetId: state.campaign ? state.campaign.id : config.customerId,
        summary: `status=${state.connectionStatus} protection=${state.protectionStatus} paused=${decision.paused} reason=${decision.pauseReason || 'none'} allowance=CA$${decision.effectiveAllowanceCad} actions=${(execution.executed || []).map((a) => `${a.type}:${a.status || a.amountCad}:${a.ok}`).join(',') || 'none'}`,
        success: !hadFailure,
        errorCode: hadFailure ? 'PROTECTION_ALERT' : '',
      });
    }
    if (hadFailure) {
      const lastAlertMs =
        previousState && previousState.lastAlertAt ? Date.parse(previousState.lastAlertAt) : 0;
      if (!Number.isFinite(lastAlertMs) || nowMs - lastAlertMs > ALERT_THROTTLE_MS) {
        try {
          await notify({
            subject: `Resumora Google Ads protection alert: ${state.protectionStatus}`,
            text: `Connection: ${state.connectionStatus}\nProtection: ${state.protectionStatus}\nPause reason: ${state.pauseReason || 'none'}\nErrors: ${(state.errors || []).join('; ') || 'none'}\nWarnings: ${(state.warnings || []).join('; ') || 'none'}`,
          });
          await stateRef.set({ lastAlertAt: new Date(nowMs).toISOString() }, { merge: true });
        } catch {
          /* notification failure does not alter control state */
        }
      }
    }
    return { ok: true, state, decision, execution, finance: financeSnapshot, runId };
  } finally {
    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(lockRef);
        const lock = snap.exists ? snap.data() || {} : {};
        if (lock.runId === runId) {
          tx.set(
            lockRef,
            { lockUntil: null, updatedAt: FieldValue.serverTimestamp() },
            { merge: true }
          );
        }
      });
    } catch {
      /* lock expires automatically after TTL */
    }
  }
}

async function setOwnerManualPause({ db, paused, reason = '', nowMs = Date.now() }) {
  const { FieldValue } = require('firebase-admin/firestore');
  const ref = db.collection('ads_guardrails').doc('google_ads_control');
  const patch = {
    ownerManualPause: Boolean(paused),
    ownerManualPauseReason: String(reason || '').slice(0, 200),
    ownerManualPauseUpdatedAt: new Date(nowMs).toISOString(),
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: 'owner',
  };
  await ref.set(patch, { merge: true });
  return {
    ownerManualPause: Boolean(paused),
    ownerManualPauseReason: patch.ownerManualPauseReason,
  };
}

module.exports = {
  APPROVED_MAX_DAILY_BUDGET_CAD,
  DEFAULT_MAX_REPORTING_LAG_HOURS,
  TARGET_CAMPAIGN_NAME,
  RECORDED_PERSONAL_PAYMENT_CAD,
  safeError,
  isLockActive,
  assessLiveHealth,
  decideGoogleAdsControl,
  computeLiveFinance,
  executeControlPlan,
  buildLiveState,
  syncGoogleAdsProtection,
  setOwnerManualPause,
};

/**
 * Meta Ads controller: fail-closed readback control for the single approved
 * Resumora_Launch_Meta_Conversions campaign. Never auto-resumes owner-paused
 * campaigns; never activates while SETUP_SAFETY_HOLD, unverified protection,
 * unconfirmed/insufficient funding or a performance kill rule is active.
 */
'use strict';

const metaAdsClient = require('./metaAdsClient');
const { isPlatformOwnerPaused, isPlatformStopped } = require('./adSafetyLock');

const DEFAULT_META_CAMPAIGN = 'Resumora_Launch_Meta_Conversions';
const MAX_REPORTING_LAG_HOURS = 72;

function safeError(err) {
  return metaAdsClient.safeMessage(err);
}

function decideMetaAdsControl({
  live,
  operationDecision,
  liveStatusOverride = null,
  budgetTarget = null,
  nowMs = Date.now(),
} = {}) {
  const errors = [];
  const warnings = [];
  const connected = Boolean(live && live.connected);
  const account = live && live.account ? live.account : null;
  const campaign = live && live.campaign ? live.campaign : null;
  const currency = String((account && account.currency) || '').toUpperCase();
  const currencySupported = currency === 'CAD' || currency === 'USD';
  if (!connected) {
    errors.push((live && live.error) || 'meta_ads_api_unavailable');
  } else {
    if (!account) errors.push('meta_account_missing');
    else if (!currencySupported) errors.push('meta_account_currency_unsupported');
    if (!live.campaignFound || !campaign) errors.push('meta_campaign_not_found');
    const spend = live.spend;
    if (!spend || !spend.latestReportDate) errors.push('meta_spend_report_missing');
    else if (!Number.isFinite(spend.staleHours) || spend.staleHours > MAX_REPORTING_LAG_HOURS) {
      errors.push('meta_spend_report_stale');
    } else if (spend.todayReported !== true) {
      warnings.push('meta_today_spend_reporting_delayed');
    }
  }
  const canControl = Boolean(connected && account && live.campaignFound && campaign);
  const failClosed = errors.length > 0;
  const desiredStatus = failClosed
    ? 'PAUSED'
    : operationDecision && operationDecision.desiredStatus === 'ACTIVE'
      ? 'ACTIVE'
      : 'PAUSED';
  const liveStatus = campaign ? String(campaign.status || 'UNKNOWN').toUpperCase() : 'UNKNOWN';
  const actions = [];
  if (canControl && campaign) {
    if (desiredStatus === 'PAUSED') {
      if (liveStatus !== 'PAUSED') {
        actions.push({
          type: 'set_status',
          status: 'PAUSED',
          reason:
            (operationDecision && operationDecision.reasons && operationDecision.reasons[0]) ||
            errors[0] ||
            'protection_pause',
        });
      }
    } else {
      if (budgetTarget && Number(budgetTarget.amount) > 0) {
        const isLifetime = budgetTarget.type === 'lifetime';
        const current = isLifetime
          ? Number(campaign.lifetimeBudget) || 0
          : Number(campaign.dailyBudget) || 0;
        if (Math.abs(current - Number(budgetTarget.amount)) > 0.009) {
          actions.push({
            type: 'set_budget',
            budgetType: isLifetime ? 'lifetime' : 'daily',
            amount: Number(budgetTarget.amount),
            currency: budgetTarget.currency || currency || 'CAD',
            endTime: budgetTarget.endTime || campaign.stopTime || null,
            reason: 'set_budget_within_approved_funding_source',
            budgetIncrease: current < Number(budgetTarget.amount),
          });
        }
      }
      if (liveStatus !== 'ACTIVE') {
        actions.push({
          type: 'set_status',
          status: 'ACTIVE',
          reason: (operationDecision && operationDecision.fundingSource) || 'approved_funding',
        });
      }
    }
  }
  let protectionStatus = 'UNVERIFIED';
  if (connected) {
    if (failClosed) protectionStatus = 'FAIL_CLOSED';
    else if (desiredStatus === 'ACTIVE') protectionStatus = 'ACTIVE_PROTECTED';
    else if (operationDecision && operationDecision.ownerManualStop)
      protectionStatus = 'OWNER_PAUSED';
    else protectionStatus = 'PAUSED_BY_PROTECTION';
  }
  return {
    canControl,
    connectionVerified: connected && !failClosed,
    protectionStatus,
    paused: desiredStatus !== 'ACTIVE',
    desiredStatus,
    desiredBudget: desiredStatus === 'ACTIVE' && budgetTarget ? budgetTarget : null,
    liveStatus,
    actions,
    failClosed,
    errors,
    warnings,
    pauseReason:
      desiredStatus === 'PAUSED'
        ? (operationDecision && operationDecision.reasons && operationDecision.reasons[0]) ||
          errors[0] ||
          null
        : null,
    fundingSource: operationDecision ? operationDecision.fundingSource : 'NONE',
  };
}

async function executeMetaControlPlan({
  live,
  decision,
  config,
  client = metaAdsClient,
  fetchImpl = fetch,
  campaignName = DEFAULT_META_CAMPAIGN,
  nowMs = Date.now(),
}) {
  const executed = [];
  const errors = [];
  if (!decision.canControl || !live || !live.campaign || !live.campaign.id) {
    return { executed, errors, readback: null, readbackVerified: false, skipped: true };
  }
  for (const action of decision.actions) {
    try {
      if (action.type === 'set_status') {
        await client.mutateCampaignStatus(config, live.campaign.id, action.status, {
          fetchImpl,
          nowMs,
        });
        executed.push({ ...action, ok: true, at: new Date(nowMs).toISOString() });
      } else if (action.type === 'set_budget') {
        const body =
          action.budgetType === 'lifetime'
            ? { lifetimeBudget: action.amount, endTime: action.endTime || undefined }
            : { dailyBudget: action.amount };
        await client.mutateCampaignBudget(config, live.campaign.id, body, {
          fetchImpl,
          nowMs,
        });
        executed.push({ ...action, ok: true, at: new Date(nowMs).toISOString() });
      }
    } catch (err) {
      const msg = safeError(err);
      errors.push(`${action.type}:${msg}`);
      executed.push({ ...action, ok: false, error: msg, at: new Date(nowMs).toISOString() });
      break;
    }
  }
  let readback = null;
  let readbackVerified = false;
  try {
    const state = await client.readCampaignState(config, { campaignName }, fetchImpl);
    readback = state && state.campaign ? state.campaign : null;
  } catch (err) {
    errors.push(`readback:${safeError(err)}`);
  }
  if (readback && errors.length === 0) {
    const statusOk = String(readback.status || '').toUpperCase() === decision.desiredStatus;
    let budgetOk = true;
    if (decision.desiredStatus === 'ACTIVE' && decision.desiredBudget) {
      const target = Number(decision.desiredBudget.amount);
      const actual =
        decision.desiredBudget.type === 'lifetime'
          ? Number(readback.lifetimeBudget) || 0
          : Number(readback.dailyBudget) || 0;
      budgetOk = Math.abs(actual - target) <= 0.009;
    }
    readbackVerified = statusOk && budgetOk;
    if (!readbackVerified) {
      errors.push(`readback_mismatch:status=${readback.status},desired=${decision.desiredStatus}`);
    }
  }
  return { executed, errors, readback, readbackVerified, skipped: false };
}

function buildMetaLiveState({
  config,
  live,
  decision,
  execution,
  ownerConfirmedPaused = false,
  lastAction = null,
  nowMs = Date.now(),
  previousState = null,
}) {
  const connected = Boolean(live && live.connected);
  const readbackVerified = execution ? execution.readbackVerified === true : false;
  const executionFailed = Boolean(execution && execution.errors && execution.errors.length);
  const connectionVerified = Boolean(config.configured && connected && !decision.failClosed);
  let connectionStatus = 'NOT_CONFIGURED';
  if (config.configured) {
    if (!connected) connectionStatus = 'DISCONNECTED';
    else if (connectionVerified && readbackVerified && !executionFailed) {
      connectionStatus = 'CONNECTED_AND_VERIFIED';
    } else connectionStatus = 'CONNECTED_UNVERIFIED';
  }
  const finalCampaign =
    execution && execution.readback ? execution.readback : live && live.campaign;
  return {
    platform: 'meta_ads',
    adAccountId: config.adAccountId || null,
    campaignName: DEFAULT_META_CAMPAIGN,
    connectionStatus,
    connectionVerified: connectionStatus === 'CONNECTED_AND_VERIFIED',
    protectionStatus: decision.protectionStatus,
    protectionPaused: decision.paused,
    pauseReason: decision.pauseReason,
    ownerManualPause: ownerConfirmedPaused === true,
    ownerConfirmedPaused: ownerConfirmedPaused === true,
    fundingSource: decision.fundingSource,
    readbackVerified,
    lastSyncAt: new Date(nowMs).toISOString(),
    lastSuccessSyncAt:
      connectionStatus === 'CONNECTED_AND_VERIFIED'
        ? new Date(nowMs).toISOString()
        : previousState && previousState.lastSuccessSyncAt
          ? previousState.lastSuccessSyncAt
          : null,
    account: live && live.account ? live.account : null,
    campaign: finalCampaign
      ? {
          id: finalCampaign.id || null,
          name: finalCampaign.name || DEFAULT_META_CAMPAIGN,
          status: finalCampaign.status || 'UNKNOWN',
          effectiveStatus: finalCampaign.effectiveStatus || null,
          objective: finalCampaign.objective || '',
          dailyBudget: finalCampaign.dailyBudget ?? null,
          lifetimeBudget: finalCampaign.lifetimeBudget ?? null,
          budgetRemaining: finalCampaign.budgetRemaining ?? null,
          currency: (live && live.account && live.account.currency) || null,
        }
      : null,
    spend: live && live.spend ? live.spend : null,
    currency: (live && live.account && live.account.currency) || null,
    actions: execution && execution.executed ? execution.executed : [],
    errors: [
      ...new Set([...(decision.errors || []), ...(execution ? execution.errors || [] : [])]),
    ],
    warnings: [...new Set([...(decision.warnings || []), ...(lastAction ? [] : [])])],
    lastError:
      execution && execution.errors && execution.errors.length
        ? execution.errors[0]
        : live && live.error
          ? live.error
          : null,
  };
}

async function applyMetaAdsControl({
  db,
  live,
  operationDecision,
  env = process.env,
  config: providedConfig = null,
  client = metaAdsClient,
  fetchImpl = fetch,
  nowMs = Date.now(),
  budgetTarget = null,
  safetyControl = null,
  previousState = null,
  persist = true,
} = {}) {
  const config = providedConfig || metaAdsClient.getMetaAdsConfig(env);
  const ownerPaused =
    isPlatformOwnerPaused(safetyControl, 'meta_ads') ||
    isPlatformStopped(safetyControl, 'meta_ads');
  if (!config.configured) {
    const decision = {
      canControl: false,
      connectionVerified: false,
      protectionStatus: 'UNVERIFIED',
      paused: true,
      desiredStatus: 'PAUSED',
      desiredBudget: null,
      liveStatus: 'UNKNOWN',
      actions: [],
      failClosed: true,
      errors: ['meta_ads_credentials_missing'],
      warnings: [],
      pauseReason:
        operationDecision && operationDecision.reasons && operationDecision.reasons[0]
          ? operationDecision.reasons[0]
          : ownerPaused
            ? 'owner_manual_stop'
            : 'SETUP_SAFETY_HOLD',
      fundingSource: operationDecision ? operationDecision.fundingSource : 'NONE',
    };
    const state = buildMetaLiveState({
      config,
      live: null,
      decision,
      execution: {
        executed: [],
        errors: [],
        readback: null,
        readbackVerified: false,
        skipped: true,
      },
      ownerConfirmedPaused: ownerPaused,
      nowMs,
      previousState,
    });
    if (persist && db) {
      const { FieldValue } = require('firebase-admin/firestore');
      await db
        .collection('ads_guardrails')
        .doc('meta_ads_live_state')
        .set({ ...state, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    return { ok: true, state, decision, execution: null };
  }
  const decision = decideMetaAdsControl({
    live,
    operationDecision,
    budgetTarget,
    nowMs,
  });
  const execution = await executeMetaControlPlan({
    live,
    decision,
    config,
    client,
    fetchImpl,
    nowMs,
  });
  const state = buildMetaLiveState({
    config,
    live,
    decision,
    execution,
    ownerConfirmedPaused: ownerPaused,
    nowMs,
    previousState,
  });
  if (persist && db) {
    const { FieldValue } = require('firebase-admin/firestore');
    await db
      .collection('ads_guardrails')
      .doc('meta_ads_live_state')
      .set({ ...state, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  return { ok: true, state, decision, execution };
}

module.exports = {
  DEFAULT_META_CAMPAIGN,
  MAX_REPORTING_LAG_HOURS,
  safeError,
  decideMetaAdsControl,
  executeMetaControlPlan,
  buildMetaLiveState,
  applyMetaAdsControl,
};

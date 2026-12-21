#!/usr/bin/env node
/**
 * Google Ads CAD funding preview/accounting helper (offline-safe; never touches
 * Google Ads). Reads complete paginated Stripe month net revenue, shared guardrail
 * snapshot allocation (googleEffective) as the upper limit, live FX, accounting,
 * computes CA$2/day + CA$61/month controls and optionally writes an idempotent
 * allocation document in ads_guardrails/google_ads_allocation_{date} + audit.
 *
 * Fixed:
 *  - Stripe pagination uses starting_after cursor + duplicate transaction guard.
 *  - Firestore paths are valid alternating collection/document paths.
 *  - Shared googleEffective caps Google revenue funding (no independent 20%).
 *  - Missing shared snapshot is treated as zero allowance (fail-closed), not full funding.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeGoogleAdsFinance } = require('../functions/lib/adsGuardrail.js');
const { fetchEligibleMonthNetUsd } = require('../functions/lib/stripeRevenue.js');

const PROJECT = 'resumora-live';
const APPLY = process.argv.includes('--apply');

function flag(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : '';
}
function gcloudToken() {
  return readFileSync(join(process.env.TEMP || '/tmp', 'gtok.txt'), 'utf8').trim();
}
function parseValue(v) {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('mapValue' in v) {
    const out = {};
    for (const [k, val] of Object.entries(v.mapValue.fields || {})) out[k] = parseValue(val);
    return out;
  }
  return undefined;
}
function encode(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return { doubleValue: v };
  if (typeof v === 'object') {
    const fields = {};
    for (const [k, val] of Object.entries(v)) {
      const enc = encode(val);
      if (enc) fields[k] = enc;
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}
async function fsGet(docPath, token) {
  if (!docPath || docPath.includes('//')) return null;
  try {
    const r = await fetch(
      `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/${docPath}`,
      { headers: { Authorization: 'Bearer ' + token } }
    );
    if (!r.ok) return null;
    const j = await r.json();
    const out = {};
    for (const [k, v] of Object.entries(j.fields || {})) out[k] = parseValue(v);
    return out;
  } catch {
    return null;
  }
}
async function fsPatch(docPath, doc, token) {
  if (!docPath || docPath.includes('//')) throw new Error('Invalid Firestore document path');
  const fields = {};
  for (const [k, v] of Object.entries(doc)) {
    const enc = encode(v);
    if (enc) fields[k] = enc;
  }
  const r = await fetch(
    `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/${docPath}`,
    {
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    }
  );
  return r.ok;
}

let stripeKeyCache = null;
async function stripeKey(token) {
  if (stripeKeyCache) return stripeKeyCache;
  const r = await fetch(
    `https://secretmanager.googleapis.com/v1/projects/${PROJECT}/secrets/STRIPE_SECRET_KEY/versions/latest:access`,
    { headers: { Authorization: 'Bearer ' + token } }
  );
  const j = await r.json();
  if (!j || !j.payload || !j.payload.data) throw new Error('Stripe secret unavailable');
  stripeKeyCache = Buffer.from(j.payload.data, 'base64').toString('utf8').trim();
  return stripeKeyCache;
}

async function fetchRate() {
  try {
    const r = await fetch('https://api.frankfurter.app/latest?from=USD&to=CAD', {
      signal: AbortSignal.timeout(8000),
    });
    if (r.ok) {
      const j = await r.json();
      const rate = Number(j && j.rates && j.rates.CAD);
      if (Number.isFinite(rate) && rate > 0) return rate;
    }
  } catch {
    /* ignore */
  }
  return 0;
}

async function main() {
  const token = gcloudToken();
  if (!token) throw new Error('Missing gcloud access token cache (gtok.txt)');
  const today = new Date().toISOString().slice(0, 10);
  const day = flag('date') || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Invalid --date');
  const monthKey = day.slice(0, 7);
  const endSec =
    day === today
      ? Math.floor(Date.now() / 1000)
      : Math.floor(Date.parse(day + 'T23:59:59Z') / 1000);

  const [sharedSnapshot, accounting, liveState, safetyControl] = await Promise.all([
    fsGet(`ads_guardrails/${day}`, token),
    fsGet('ads_guardrails/google_ads_accounting', token),
    fsGet('ads_guardrails/google_ads_live_state', token),
    fsGet('ads_guardrails/global_safety_control', token),
  ]);
  const acc = accounting || {};
  const live = liveState || null;
  const safetyHold = Boolean(
    safetyControl &&
      (safetyControl.active === true ||
        safetyControl.safetyHold === 'SETUP_SAFETY_HOLD' ||
        safetyControl.globalEmergencyStop === true)
  );
  const net = await fetchEligibleMonthNetUsd({
    stripeKey: await stripeKey(token),
    monthKey,
    endSec,
  });
  const netUsd = flag('net-usd') !== '' ? Number(flag('net-usd')) : net.netUsd;
  const fxFlag = Number(flag('fx-rate'));
  const rate = fxFlag > 0 ? fxFlag : (await fetchRate()) || 0;

  // Shared guardrail googleEffective upper limit; missing snapshot = zero (fail-closed).
  const sharedGoogleEffectiveUsd =
    sharedSnapshot && Number.isFinite(Number(sharedSnapshot.googleEffective))
      ? Number(sharedSnapshot.googleEffective)
      : 0;
  const sharedSnapshotAvailable = Boolean(sharedSnapshot);

  const liveSpend =
    live && live.liveSpend && live.liveSpend.latestReportDate
      ? {
          todayReported: live.liveSpend.todayReported === true,
          todayCad: live.liveSpend.todayCad,
          monthCad: live.liveSpend.monthCad,
          latestReportDate: live.liveSpend.latestReportDate,
          staleHours: live.liveSpend.staleHours,
          dataComplete: live.liveSpend.dataComplete === true,
        }
      : null;
  const unreportedReserve =
    liveSpend && liveSpend.todayReported !== true && liveSpend.staleHours <= 72
      ? 2
      : 0;
  const useLiveSpend = Boolean(liveSpend);
  const finance = computeGoogleAdsFinance({
    netUsd,
    usdCadRate: rate,
    promoCredit: acc.promoCredit || null,
    monthSpendCad: useLiveSpend ? liveSpend.monthCad : Number(flag('month-spend-cad')) || acc.monthSpendCad || 0,
    todaySpendCad: useLiveSpend
      ? liveSpend.todayReported
        ? liveSpend.todayCad
        : 0
      : Number(flag('today-spend-cad')) || (acc.spendDayKey === day ? acc.todaySpendCad || 0 : 0),
    outstandingLiabilitiesCad:
      (Number(flag('liabilities-cad')) || Number(acc.outstandingLiabilitiesCad) || 0) +
      unreportedReserve,
    sharedGoogleEffectiveUsd,
    dayKey: day,
    explicitPause:
      safetyHold || acc.paused === true || (live && live.ownerManualPause === true),
    settings: {
      minCampaignDailyBudgetCad:
        flag('min-campaign-budget-cad') !== ''
          ? Number(flag('min-campaign-budget-cad'))
          : acc.minCampaignDailyBudgetCad,
    },
  });
  console.log(
    JSON.stringify(
      {
        ...finance,
        sharedSnapshotAvailable,
        safetyHoldActive: safetyHold,
        stripePagination: {
          complete: net.complete,
          pages: net.pages,
          transactionCount: net.transactionCount,
        },
        unreportedReserveCad: unreportedReserve,
        dryRun: !APPLY,
        note: 'Google Ads CAD preview only; live control is performed by googleAdsProtectionCron/controller with Google Ads API credentials.',
      },
      null,
      2
    )
  );
  if (!APPLY) return;

  const allocationDocPath = `ads_guardrails/google_ads_allocation_${day}`;
  const existing = await fsGet(allocationDocPath, token);
  if (existing && existing.allocationId === finance.allocationId) {
    console.log('Existing allocation found for this UTC day — idempotent update (no duplicate).');
  }
  const allocation = {
    allocationId: finance.allocationId,
    dayKey: day,
    currency: 'CAD',
    sharedGoogleEffectiveUsd,
    dailyBudgetCad: finance.effectiveDailyBudgetCad,
    monthlyCeilingCad: finance.monthlyCeilingCad,
    monthlyRemainingCad: finance.monthlyRemainingCad,
    paused: finance.paused,
    pauseReason: finance.pauseReason || '',
    languageRotationMode: finance.languageRotation.mode,
    activeLanguages: finance.languageRotation.activeLanguages.join(','),
    budgetEN: finance.campaignControls.dailyBudgetByLanguage.EN || 0,
    budgetFR: finance.campaignControls.dailyBudgetByLanguage.FR || 0,
    budgetES: finance.campaignControls.dailyBudgetByLanguage.ES || 0,
    revenueFundingCad: finance.revenueFundingCad,
    promoCreditAvailableCad: finance.promoCreditAvailableCad,
    totalFundingCad: finance.totalFundingCad,
    reserveCad: finance.reserveCad,
    outstandingLiabilitiesCad: finance.outstandingLiabilitiesCad,
    availableFundingCad: finance.availableFundingCad,
    computedAt: new Date().toISOString(),
    source: 'google-ads-finance',
  };
  const allocOk = await fsPatch(allocationDocPath, allocation, token);
  const auditOk = await fsPatch(
    `admin_audit/google_ads_guardrail_${day}`,
    {
      actorLevel: 'system',
      endpoint: 'google-ads-finance',
      action: 'apply',
      targetId: finance.allocationId,
      summary: `day=${day} currency=CAD sharedGoogleEffectiveUsd=${sharedGoogleEffectiveUsd} revenueFunding=${finance.revenueFundingCad} promoCredit=${finance.promoCreditAvailableCad} dailyBudget=${finance.effectiveDailyBudgetCad} paused=${finance.paused} reason=${finance.pauseReason || 'active'}`,
      success: Boolean(allocOk),
      createdAt: new Date().toISOString(),
    },
    token
  );
  console.log(`Allocation=${allocOk ? 'OK' : 'FAIL'} Audit=${auditOk ? 'OK' : 'FAIL'} (no ad platform changed)`);
}

main().catch((e) => {
  console.error('ERROR: ' + (e && e.message ? e.message : e));
  process.exit(1);
});

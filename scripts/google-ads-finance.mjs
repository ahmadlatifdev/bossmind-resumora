#!/usr/bin/env node
/**
 * Google Ads CAD funding controls (offline-safe; never touches Google Ads).
 *
 * Reads Stripe month-to-date USD net revenue + live USD/CAD rate + Firestore
 * ads_guardrails/google_ads_accounting, computes CA$2/day combined + CA$61/month
 * combined caps, reserves, liabilities, verified promo credit, pause/resume and
 * EN/FR/ES language rotation, then optionally persists a deterministic daily
 * allocation document (duplicate-allocation prevention) + admin_audit entry.
 *
 * Usage:
 *   node scripts/google-ads-finance.mjs                 # dry-run
 *   node scripts/google-ads-finance.mjs --date 2026-12-21
 *   node scripts/google-ads-finance.mjs --apply         # persist allocation + audit
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeGoogleAdsFinance, computeNetEarnings } = require('../functions/lib/adsGuardrail.js');

const PROJECT = 'resumora-live';
const APPLY = process.argv.includes('--apply');

function flag(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : '';
}
function utcDay(date) {
  return date.toISOString().slice(0, 10);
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

async function monthNetUsd(monthKey, endSec, token) {
  const key = await stripeKey(token);
  const monthGte = Math.floor(
    Date.UTC(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)) - 1, 1) / 1000
  );
  let gte = monthGte;
  let net = 0;
  let pages = 0;
  while (gte <= endSec && pages < 20) {
    const params = new URLSearchParams({
      'created[gte]': String(gte),
      'created[lte]': String(endSec),
      limit: '100',
    });
    const r = await fetch('https://api.stripe.com/v1/balance_transactions?' + params, {
      headers: { Authorization: 'Bearer ' + key, 'Stripe-Version': '2024-11-20.acacia' },
    });
    if (!r.ok) throw new Error(`Stripe balance transactions unavailable (${r.status})`);
    const j = await r.json();
    const txs = j.data || [];
    if (!txs.length) break;
    const totals = { grossUsd: 0, feesUsd: 0, refundsUsd: 0, disputesUsd: 0, taxUsd: 0 };
    for (const tx of txs) {
      const amt = (Number(tx.amount) || 0) / 100;
      const fee = (Number(tx.fee) || 0) / 100;
      if (tx.type === 'charge' || tx.type === 'payment') {
        totals.grossUsd += amt;
        totals.feesUsd += fee;
      } else if (['refund', 'payment_refund', 'payment_reversal'].includes(tx.type)) {
        totals.refundsUsd += Math.abs(amt);
      } else if (tx.type === 'dispute' || (tx.type === 'adjustment' && amt < 0)) {
        totals.disputesUsd += Math.abs(amt);
      }
    }
    net += computeNetEarnings(totals).netUsd;
    pages += 1;
    if (!j.has_more || txs.length === 0) break;
    const last = txs[txs.length - 1];
    gte = Number(last.created) + 1;
  }
  return Math.max(0, Math.round(net * 100) / 100);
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
  const today = utcDay(new Date());
  const day = flag('date') || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Invalid --date');
  const monthKey = day.slice(0, 7);
  const endSec =
    day === today
      ? Math.floor(Date.now() / 1000)
      : Math.floor(Date.parse(day + 'T23:59:59Z') / 1000);

  const [settings, accounting] = await Promise.all([
    fsGet('ads_guardrails/settings', token),
    fsGet('ads_guardrails/google_ads_accounting', token),
  ]);
  const settingsObj = settings || {};
  const acc = accounting || {};
  const netUsd = flag('net-usd') !== '' ? Number(flag('net-usd')) : await monthNetUsd(monthKey, endSec, token);
  const fxFlag = Number(flag('fx-rate'));
  const rate = fxFlag > 0 ? fxFlag : (await fetchRate()) || Number(settingsObj.usdCadRate) || 0;
  const numFlag = (name, fallback) =>
    flag(name) !== '' ? Number(flag(name)) : fallback;
  const finance = computeGoogleAdsFinance({
    netUsd,
    usdCadRate: rate,
    promoCredit: acc.promoCredit || null,
    monthSpendCad: numFlag('month-spend-cad', acc.monthSpendCad || 0),
    todaySpendCad: numFlag('today-spend-cad', acc.spendDayKey === day ? acc.todaySpendCad || 0 : 0),
    outstandingLiabilitiesCad: numFlag('liabilities-cad', acc.outstandingLiabilitiesCad || 0),
    dayKey: day,
    explicitPause: acc.paused === true,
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
        dryRun: !APPLY,
        excludedOffers: { note: 'Unverified/pending Google CA$500 offer is not counted' },
      },
      null,
      2
    )
  );

  if (!APPLY) return;
  const existing = await fsGet(`ads_guardrails/google_ads_allocations/${day}`, token);
  if (existing && existing.allocationId === finance.allocationId) {
    console.log('Existing allocation found for this UTC day — idempotent update (no duplicate).');
  }
  const allocation = {
    allocationId: finance.allocationId,
    dayKey: day,
    currency: 'CAD',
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
  const allocOk = await fsPatch(`ads_guardrails/google_ads_allocations/${day}`, allocation, token);
  const auditOk = await fsPatch(
    `admin_audit/google_ads_guardrail_${day}`,
    {
      actorLevel: 'system',
      endpoint: 'google-ads-finance',
      action: 'apply',
      targetId: finance.allocationId,
      summary: `day=${day} currency=CAD revenueFunding=${finance.revenueFundingCad} promoCredit=${finance.promoCreditAvailableCad} dailyBudget=${finance.effectiveDailyBudgetCad} paused=${finance.paused} reason=${finance.pauseReason || 'active'}`,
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

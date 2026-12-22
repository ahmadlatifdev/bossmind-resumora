/**
 * Verified advertising performance and profitability.
 * Uses only confirmed Stripe purchase events (deduplicated by session) and
 * verified ad spend. Impressions/clicks/engagement never trigger spend increases.
 * Applies existing approved kill rules to recommend automatic suspension.
 */
'use strict';

const { CHANNELS, computeKillRules, round2, convertUsdToCad } = require('./adsGuardrail');

// Growth platforms tracked alongside the legacy channels. Existing totals and
// kill-rule behavior remain unchanged; these simply gain first-class metrics.
const EXTRA_CHANNELS = Object.freeze(['bing', 'pinterest']);
const PERFORMANCE_CHANNELS = Object.freeze([...CHANNELS, ...EXTRA_CHANNELS]);

const CONFIRMED_PAYMENT_STATUSES = new Set([
  'paid',
  'no_payment_required',
  'complete',
  'succeeded',
]);

function timestampMs(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const n = Number(value);
    if (Number.isFinite(n) && value.length > 8) return n;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value.toDate === 'function') {
    const d = value.toDate();
    return d instanceof Date && Number.isFinite(d.getTime()) ? d.getTime() : null;
  }
  if (typeof value._seconds === 'number') return value._seconds * 1000;
  return null;
}

function isConfirmedPurchase(doc) {
  if (!doc || typeof doc !== 'object') return false;
  const status = String(doc.paymentStatus || doc.payment_status || '').toLowerCase();
  if (CONFIRMED_PAYMENT_STATUSES.has(status)) return true;
  return false;
}

function normalizePurchaseDocs(
  purchaseDocs = [],
  { periodStartMs = null, periodEndMs = null } = {}
) {
  const seen = new Set();
  const accepted = [];
  let duplicates = 0;
  let unconfirmed = 0;
  let outOfPeriod = 0;
  for (const raw of Array.isArray(purchaseDocs) ? purchaseDocs : []) {
    const doc = raw && raw.data && typeof raw.data === 'function' ? raw.data() : raw;
    if (!doc || typeof doc !== 'object') continue;
    if (!isConfirmedPurchase(doc)) {
      unconfirmed += 1;
      continue;
    }
    const at = timestampMs(doc.recordedAt ?? doc.createdAt ?? doc.paidAt ?? doc.timestamp);
    if (periodStartMs !== null && at !== null && at < periodStartMs) {
      outOfPeriod += 1;
      continue;
    }
    if (periodEndMs !== null && at !== null && at > periodEndMs) {
      outOfPeriod += 1;
      continue;
    }
    const key = String(
      doc.sessionId || doc.session_id || doc.transactionId || doc.transaction_id || doc.id || ''
    ).trim();
    if (!key) {
      unconfirmed += 1;
      continue;
    }
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    const gross = Math.max(0, Number(doc.grossUsd ?? doc.gross_usd ?? 0) || 0);
    const netRaw = doc.netUsd ?? doc.net_usd;
    const net = Number.isFinite(Number(netRaw)) ? Number(netRaw) : gross;
    const currency = String(doc.currency || 'usd').toLowerCase();
    accepted.push({
      key,
      channel: String(doc.channel || 'direct').toLowerCase(),
      grossUsd: round2(gross),
      netUsd: round2(net),
      netBasis: Number.isFinite(Number(netRaw)) ? 'recorded_net' : 'gross_fallback',
      currency,
      at,
    });
  }
  return { accepted, duplicates, unconfirmed, outOfPeriod };
}

function normalizeSpendByPlatform(spendByPlatform = {}) {
  const out = {};
  for (const channel of PERFORMANCE_CHANNELS) {
    const raw = spendByPlatform[channel];
    const value =
      raw && typeof raw === 'object'
        ? (raw.spendUsd ?? raw.spend_usd ?? raw.spend ?? 0)
        : (raw ?? 0);
    out[channel] = Math.max(0, round2(Number(value) || 0));
  }
  return out;
}

function computeAdvertisingPerformance({
  purchaseDocs = [],
  spendByPlatform = {},
  spendTodayByPlatform = {},
  fxUsdCad = 0,
  periodStartMs = null,
  periodEndMs = null,
  plan = 'pro',
} = {}) {
  const { accepted, duplicates, unconfirmed, outOfPeriod } = normalizePurchaseDocs(purchaseDocs, {
    periodStartMs,
    periodEndMs,
  });
  const spend = normalizeSpendByPlatform(spendByPlatform);
  const spendToday = normalizeSpendByPlatform(spendTodayByPlatform);
  const rate = Number(fxUsdCad);
  const fxOk = Number.isFinite(rate) && rate > 0;
  const toCad = (usd) => (fxOk ? convertUsdToCad(usd, rate) : null);

  const byPlatform = {};
  for (const channel of PERFORMANCE_CHANNELS) {
    const rows = accepted.filter((p) => p.channel === channel);
    const purchases = rows.length;
    const grossRevenueUsd = round2(rows.reduce((sum, p) => sum + p.grossUsd, 0));
    const netRevenueUsd = round2(rows.reduce((sum, p) => sum + p.netUsd, 0));
    const adSpendUsd = spend[channel];
    const adSpendTodayUsd = spendToday[channel];
    const cpaUsd = purchases > 0 && adSpendUsd > 0 ? round2(adSpendUsd / purchases) : null;
    const roas = adSpendUsd > 0 ? round2(netRevenueUsd / adSpendUsd) : null;
    const netProfitAfterAdsUsd = round2(netRevenueUsd - adSpendUsd);
    const profitability =
      adSpendUsd <= 0
        ? purchases > 0
          ? 'REVENUE_NO_AD_SPEND'
          : 'NO_SPEND'
        : netProfitAfterAdsUsd > 0
          ? 'PROFITABLE'
          : 'UNPROFITABLE';
    const kill = computeKillRules({
      spendUsd: adSpendUsd,
      purchases,
      cpaUsd,
      roas,
      plan,
    });
    byPlatform[channel] = {
      spendingUsd: adSpendUsd,
      spendingCad: toCad(adSpendUsd),
      spendingTodayUsd: adSpendTodayUsd,
      spendingTodayCad: toCad(adSpendTodayUsd),
      purchases,
      confirmedRevenueUsd: grossRevenueUsd,
      confirmedRevenueCad: toCad(grossRevenueUsd),
      netRevenueBeforeAdsUsd: netRevenueUsd,
      netRevenueBeforeAdsCad: toCad(netRevenueUsd),
      netRevenueBasis: rows.length
        ? rows.some((p) => p.netBasis === 'gross_fallback')
          ? 'gross_fallback'
          : 'recorded_net'
        : null,
      cpaUsd,
      cpaCad: cpaUsd === null ? null : toCad(cpaUsd),
      roas,
      netProfitAfterAdsUsd,
      netProfitAfterAdsCad: toCad(netProfitAfterAdsUsd),
      advertisingProfitability: profitability,
      pauseRecommended: kill.pause,
      killReasons: kill.reasons,
      impressionsClicksEngagementBasis: false,
      spendIncreaseFromEngagementAllowed: false,
    };
  }

  const totals = {
    spendingUsd: round2(Object.values(byPlatform).reduce((s, p) => s + p.spendingUsd, 0)),
    spendingTodayUsd: round2(Object.values(byPlatform).reduce((s, p) => s + p.spendingTodayUsd, 0)),
    purchases: Object.values(byPlatform).reduce((s, p) => s + p.purchases, 0),
    confirmedRevenueUsd: round2(
      Object.values(byPlatform).reduce((s, p) => s + p.confirmedRevenueUsd, 0)
    ),
    netRevenueBeforeAdsUsd: round2(
      Object.values(byPlatform).reduce((s, p) => s + p.netRevenueBeforeAdsUsd, 0)
    ),
  };
  totals.spendingCad = toCad(totals.spendingUsd);
  totals.spendingTodayCad = toCad(totals.spendingTodayUsd);
  totals.confirmedRevenueCad = toCad(totals.confirmedRevenueUsd);
  totals.netRevenueBeforeAdsCad = toCad(totals.netRevenueBeforeAdsUsd);
  totals.netProfitAfterAdsUsd = round2(totals.netRevenueBeforeAdsUsd - totals.spendingUsd);
  totals.netProfitAfterAdsCad = toCad(totals.netProfitAfterAdsUsd);
  totals.cpaUsd =
    totals.purchases > 0 && totals.spendingUsd > 0
      ? round2(totals.spendingUsd / totals.purchases)
      : null;
  totals.cpaCad = totals.cpaUsd === null ? null : toCad(totals.cpaUsd);
  totals.roas =
    totals.spendingUsd > 0 ? round2(totals.netRevenueBeforeAdsUsd / totals.spendingUsd) : null;

  return {
    currency: 'USD',
    reportingCurrency: 'CAD',
    fxUsdCad: fxOk ? rate : null,
    byPlatform,
    totals,
    dedupe: { duplicates, unconfirmedExcluded: unconfirmed, outOfPeriodExcluded: outOfPeriod },
    rules: {
      onlyConfirmedStripePurchases: true,
      duplicateTransactionsPrevented: true,
      impressionsClicksEngagementDoNotIncreaseSpend: true,
      spendIncreaseFromEngagementAllowed: false,
    },
  };
}

module.exports = {
  CONFIRMED_PAYMENT_STATUSES,
  timestampMs,
  isConfirmedPurchase,
  normalizePurchaseDocs,
  normalizeSpendByPlatform,
  computeAdvertisingPerformance,
};

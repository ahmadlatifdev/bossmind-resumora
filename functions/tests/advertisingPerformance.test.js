'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  computeAdvertisingPerformance,
  isConfirmedPurchase,
  normalizePurchaseDocs,
} = require('../lib/advertisingPerformance');

test('only confirmed paid purchases count; duplicates, pending, refunded and disputed excluded', () => {
  const docs = [
    {
      sessionId: 'cs_1',
      channel: 'meta',
      grossUsd: 39.2,
      netUsd: 36.5,
      currency: 'usd',
      paymentStatus: 'paid',
    },
    {
      sessionId: 'cs_1',
      channel: 'meta',
      grossUsd: 39.2,
      netUsd: 36.5,
      currency: 'usd',
      paymentStatus: 'paid',
    },
    {
      sessionId: 'cs_2',
      channel: 'meta',
      grossUsd: 23.2,
      currency: 'usd',
      paymentStatus: 'pending',
    },
    {
      sessionId: 'cs_3',
      channel: 'meta',
      grossUsd: 39.2,
      currency: 'usd',
      paymentStatus: 'refunded',
    },
    {
      sessionId: 'cs_4',
      channel: 'meta',
      grossUsd: 39.2,
      currency: 'usd',
      paymentStatus: 'disputed',
    },
    {
      sessionId: 'cs_5',
      channel: 'google',
      grossUsd: 23.2,
      netUsd: 21.5,
      currency: 'usd',
      paymentStatus: 'paid',
    },
  ];
  assert.equal(isConfirmedPurchase(docs[0]), true);
  assert.equal(isConfirmedPurchase(docs[2]), false);
  const normalized = normalizePurchaseDocs(docs);
  assert.equal(normalized.accepted.length, 2);
  assert.equal(normalized.duplicates, 1);
  assert.equal(normalized.unconfirmed, 3);

  const perf = computeAdvertisingPerformance({
    purchaseDocs: docs,
    spendByPlatform: { meta: 20, google: 10 },
    fxUsdCad: 1.4,
  });
  assert.equal(perf.byPlatform.meta.purchases, 1);
  assert.equal(perf.byPlatform.meta.confirmedRevenueUsd, 39.2);
  assert.equal(perf.byPlatform.meta.netRevenueBeforeAdsUsd, 36.5);
  assert.equal(perf.byPlatform.meta.cpaUsd, 20);
  assert.equal(perf.byPlatform.meta.roas, 1.83);
  assert.equal(perf.byPlatform.meta.netProfitAfterAdsUsd, 16.5);
  assert.equal(perf.byPlatform.meta.advertisingProfitability, 'PROFITABLE');
  assert.equal(perf.byPlatform.meta.cpaCad, 28);
  assert.equal(perf.byPlatform.meta.spendingCad, 28);
  assert.equal(perf.byPlatform.google.purchases, 1);
  assert.equal(perf.totals.purchases, 2);
  assert.equal(perf.totals.spendingUsd, 30);
  assert.equal(perf.totals.netProfitAfterAdsUsd, 28);
  assert.equal(perf.rules.onlyConfirmedStripePurchases, true);
  assert.equal(perf.rules.impressionsClicksEngagementDoNotIncreaseSpend, true);
  assert.equal(perf.rules.spendIncreaseFromEngagementAllowed, false);
});

test('no spend/no purchases yields zero profitability without false kill or engagement-based spend', () => {
  const perf = computeAdvertisingPerformance({ purchaseDocs: [], spendByPlatform: {} });
  for (const ch of ['google', 'meta', 'linkedin', 'tiktok']) {
    assert.equal(perf.byPlatform[ch].purchases, 0);
    assert.equal(perf.byPlatform[ch].spendingUsd, 0);
    assert.equal(perf.byPlatform[ch].cpaUsd, null);
    assert.equal(perf.byPlatform[ch].roas, null);
    assert.equal(perf.byPlatform[ch].netProfitAfterAdsUsd, 0);
    assert.equal(perf.byPlatform[ch].pauseRecommended, false);
  }
});

test('existing kill rules suspend unprofitable campaigns (no purchases after $70, ROAS < 2.5)', () => {
  const noPurchases = computeAdvertisingPerformance({
    purchaseDocs: [],
    spendByPlatform: { meta: 70 },
  });
  assert.equal(noPurchases.byPlatform.meta.pauseRecommended, true);
  assert.ok(noPurchases.byPlatform.meta.killReasons.includes('no_purchases_after_$70'));

  const lowRoas = computeAdvertisingPerformance({
    purchaseDocs: [
      { sessionId: 'cs_x', channel: 'meta', grossUsd: 30, netUsd: 28, paymentStatus: 'paid' },
    ],
    spendByPlatform: { meta: 20 },
  });
  assert.equal(lowRoas.byPlatform.meta.roas, 1.4);
  assert.equal(lowRoas.byPlatform.meta.pauseRecommended, true);
  assert.ok(lowRoas.byPlatform.meta.killReasons.includes('roas_below_2.5'));
});

test('period filtering excludes purchases outside the current month; today spend tracked separately', () => {
  const now = Date.parse('2026-12-21T15:00:00Z');
  const start = Date.parse('2026-12-01T00:00:00Z');
  const perf = computeAdvertisingPerformance({
    purchaseDocs: [
      {
        sessionId: 'cs_old',
        channel: 'meta',
        grossUsd: 39.2,
        paymentStatus: 'paid',
        recordedAt: new Date('2026-11-30T23:00:00Z').toISOString(),
      },
      {
        sessionId: 'cs_new',
        channel: 'meta',
        grossUsd: 39.2,
        paymentStatus: 'paid',
        recordedAt: new Date('2026-12-21T12:00:00Z').toISOString(),
      },
    ],
    spendByPlatform: { meta: 15 },
    spendTodayByPlatform: { meta: 5 },
    fxUsdCad: 1.4,
    periodStartMs: start,
    periodEndMs: now,
  });
  assert.equal(perf.dedupe.outOfPeriodExcluded, 1);
  assert.equal(perf.byPlatform.meta.purchases, 1);
  assert.equal(perf.byPlatform.meta.spendingUsd, 15);
  assert.equal(perf.byPlatform.meta.spendingTodayUsd, 5);
  assert.equal(perf.byPlatform.meta.spendingTodayCad, 7);
});

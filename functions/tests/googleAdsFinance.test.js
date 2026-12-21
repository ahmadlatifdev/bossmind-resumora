'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  GOOGLE_ADS_FINANCE,
  convertUsdToCad,
  convertCadToUsd,
  evaluatePromoCredit,
  computeLanguageRotation,
  computeGoogleAdsFinance,
  isDuplicateAllocation,
} = require('../lib/adsGuardrail');

test('policy constants: CA$2/day combined, CA$61/month combined, 20% revenue', () => {
  assert.equal(GOOGLE_ADS_FINANCE.currency, 'CAD');
  assert.equal(GOOGLE_ADS_FINANCE.dailyAverageBudgetCad, 2);
  assert.equal(GOOGLE_ADS_FINANCE.monthlyCeilingCad, 61);
  assert.equal(GOOGLE_ADS_FINANCE.revenueAllocationPct, 0.2);
  assert.deepEqual([...GOOGLE_ADS_FINANCE.languages], ['EN', 'FR', 'ES']);
});

test('USD/CAD conversion is accurate and rejects invalid rates', () => {
  assert.equal(convertUsdToCad(10, 1.4), 14);
  assert.equal(convertUsdToCad(49, 1.375), 67.38);
  assert.equal(convertCadToUsd(14, 1.4), 10);
  assert.throws(() => convertUsdToCad(10, 0), /valid positive USD\/CAD rate/);
  assert.throws(() => convertCadToUsd(10, -1), /valid positive USD\/CAD rate/);
});

test('promo credit: unverified, pending, expired do not count', () => {
  assert.equal(evaluatePromoCredit(null).availableCad, 0);
  assert.equal(evaluatePromoCredit({ status: 'available', remainingAmount: 500 }).availableCad, 0);
  assert.equal(
    evaluatePromoCredit({ verified: false, status: 'pending', remainingAmount: 500 }).availableCad,
    0
  );
  assert.equal(
    evaluatePromoCredit({ verified: true, status: 'pending', remainingAmount: 500 }).availableCad,
    0
  );
  assert.equal(
    evaluatePromoCredit(
      {
        verified: true,
        status: 'available',
        remainingAmount: 500,
        expiresAt: '2026-01-01T00:00:00Z',
      },
      Date.parse('2026-02-01T00:00:00Z')
    ).availableCad,
    0
  );
});

test('promo credit: verified available CAD counts; verified USD converts', () => {
  const cad = evaluatePromoCredit(
    {
      verified: true,
      status: 'available',
      currency: 'CAD',
      remainingAmount: 123.45,
      expiresAt: '2027-01-01T00:00:00Z',
    },
    Date.parse('2026-12-21T00:00:00Z')
  );
  assert.equal(cad.counted, true);
  assert.equal(cad.availableCad, 123.45);

  const usd = evaluatePromoCredit(
    {
      verified: true,
      status: 'available',
      currency: 'USD',
      remainingAmount: 100,
    },
    Date.parse('2026-12-21T00:00:00Z'),
    1.4
  );
  assert.equal(usd.counted, true);
  assert.equal(usd.availableCad, 140);
});

test('language rotation: combined budget split equally when it fits all languages', () => {
  const r = computeLanguageRotation({
    dailyBudgetCad: 3,
    minCampaignDailyBudgetCad: 1,
    dayKey: '2026-12-21',
  });
  assert.equal(r.mode, 'simultaneous');
  assert.deepEqual(r.activeLanguages, ['EN', 'FR', 'ES']);
  assert.equal(
    r.budgets.reduce((s, b) => s + b.dailyBudgetCad, 0),
    3
  );
  assert.ok(r.budgets.every((b) => b.active && b.dailyBudgetCad >= 1));
});

test('language rotation: CA$2 with CA$1 min rotates 2 active languages by day, never exceeds budget', () => {
  const d0 = computeLanguageRotation({
    dailyBudgetCad: 2,
    minCampaignDailyBudgetCad: 1,
    dayKey: '2026-12-21',
  });
  const d1 = computeLanguageRotation({
    dailyBudgetCad: 2,
    minCampaignDailyBudgetCad: 1,
    dayKey: '2026-12-22',
  });
  assert.equal(d0.mode, 'rotation');
  assert.equal(d0.activeLanguages.length, 2);
  assert.equal(d1.activeLanguages.length, 2);
  assert.notDeepEqual(d0.activeLanguages, d1.activeLanguages);
  for (const r of [d0, d1]) {
    assert.equal(r.totalAllocatedCad, 2);
    assert.ok(r.budgets.every((b) => b.dailyBudgetCad >= 0));
    assert.ok(r.budgets.every((b) => !b.active || b.dailyBudgetCad >= 1));
  }
});

test('language rotation: below min campaign budget pauses (never increases spend)', () => {
  const r = computeLanguageRotation({
    dailyBudgetCad: 0.5,
    minCampaignDailyBudgetCad: 1,
    dayKey: '2026-12-21',
  });
  assert.equal(r.mode, 'paused');
  assert.equal(r.activeLanguages.length, 0);
  assert.equal(r.totalAllocatedCad, 0);
});

test('Google Ads funding: net $0 without verified credit => paused with $0', () => {
  const f = computeGoogleAdsFinance({
    netUsd: 0,
    usdCadRate: 1.4,
    dayKey: '2026-12-21',
  });
  assert.equal(f.paused, true);
  assert.equal(f.totalFundingCad, 0);
  assert.equal(f.effectiveDailyBudgetCad, 0);
  assert.equal(f.pauseReason, 'zero_available_funding');
  assert.equal(f.campaignControls.pause, true);
  assert.equal(f.campaignControls.resume, false);
});

test('Google Ads funding: verified available promo credit funds independently of revenue', () => {
  const f = computeGoogleAdsFinance({
    netUsd: 0,
    usdCadRate: 1.4,
    promoCredit: {
      verified: true,
      status: 'available',
      currency: 'CAD',
      remainingAmount: 100,
    },
    dayKey: '2026-12-21',
  });
  assert.equal(f.revenueFundingCad, 0);
  assert.equal(f.promoCreditAvailableCad, 100);
  assert.equal(f.totalFundingCad, 100);
  assert.equal(f.reserveCad, 28); // 15% safety + 13% tax
  assert.equal(f.availableFundingCad, 72);
  assert.equal(f.paused, false);
  assert.equal(f.effectiveDailyBudgetCad, 2);
  assert.equal(f.campaignControls.resume, true);
  assert.equal(f.languageRotation.mode, 'rotation');
});

test('Google Ads funding: pending/unverified promo credit cannot fund ads', () => {
  const f = computeGoogleAdsFinance({
    netUsd: 0,
    usdCadRate: 1.4,
    promoCredit: {
      verified: false,
      status: 'pending',
      currency: 'CAD',
      remainingAmount: 500,
    },
    dayKey: '2026-12-21',
  });
  assert.equal(f.promoCreditAvailableCad, 0);
  assert.equal(f.paused, true);
  assert.equal(f.pauseReason, 'zero_available_funding');
});

test('Google Ads funding: 20% of realized net revenue converted to CAD', () => {
  const f = computeGoogleAdsFinance({
    netUsd: 500,
    usdCadRate: 1.4,
    dayKey: '2026-12-21',
  });
  assert.equal(f.eligibleNetUsd, 500);
  assert.equal(f.eligibleNetCad, 700);
  assert.equal(f.revenueFundingCad, 140);
  assert.equal(f.paused, false);
  assert.equal(f.effectiveDailyBudgetCad, 2); // daily cap regardless of funding
  assert.equal(f.languageRotation.totalAllocatedCad, 2);
});

test('Google Ads funding: monthly ceiling CA$61 and daily cap CA$2 enforced', () => {
  const nearCap = computeGoogleAdsFinance({
    netUsd: 5000,
    usdCadRate: 1.4,
    monthSpendCad: 60,
    dayKey: '2026-12-21',
  });
  assert.equal(nearCap.monthlyRemainingCad, 1);
  assert.equal(nearCap.effectiveDailyBudgetCad, 1);
  assert.equal(nearCap.paused, false);

  const capped = computeGoogleAdsFinance({
    netUsd: 5000,
    usdCadRate: 1.4,
    monthSpendCad: 61,
    dayKey: '2026-12-21',
  });
  assert.equal(capped.paused, true);
  assert.equal(capped.pauseReason, 'monthly_ceiling_reached');
  assert.equal(capped.effectiveDailyBudgetCad, 0);
});

test('Google Ads funding: daily cap pauses after CA$2 spent and resumes next day', () => {
  const spentToday = computeGoogleAdsFinance({
    netUsd: 500,
    usdCadRate: 1.4,
    todaySpendCad: 2,
    dayKey: '2026-12-21',
  });
  assert.equal(spentToday.paused, true);
  assert.equal(spentToday.pauseReason, 'daily_cap_reached');

  const nextDay = computeGoogleAdsFinance({
    netUsd: 500,
    usdCadRate: 1.4,
    todaySpendCad: 0,
    dayKey: '2026-12-22',
  });
  assert.equal(nextDay.paused, false);
  assert.equal(nextDay.effectiveDailyBudgetCad, 2);
});

test('Google Ads funding: outstanding liabilities + reserve reduce available funding', () => {
  // Funding 40, reserve 11.20, monthSpend 5, liabilities 25 => available 0 -> paused
  const paused = computeGoogleAdsFinance({
    netUsd: 0,
    usdCadRate: 1.4,
    promoCredit: {
      verified: true,
      status: 'available',
      currency: 'CAD',
      remainingAmount: 40,
    },
    monthSpendCad: 5,
    outstandingLiabilitiesCad: 25,
    dayKey: '2026-12-21',
  });
  assert.equal(paused.availableFundingCad, 0);
  assert.equal(paused.paused, true);
  assert.equal(paused.pauseReason, 'insufficient_available_funding');

  const okay = computeGoogleAdsFinance({
    netUsd: 0,
    usdCadRate: 1.4,
    promoCredit: {
      verified: true,
      status: 'available',
      currency: 'CAD',
      remainingAmount: 40,
    },
    monthSpendCad: 5,
    outstandingLiabilitiesCad: 10,
    dayKey: '2026-12-21',
  });
  assert.equal(okay.availableFundingCad, 13.8);
  assert.equal(okay.paused, false);
});

test('Google Ads funding: explicit pause forces $0; missing FX with revenue pauses safely', () => {
  const paused = computeGoogleAdsFinance({
    netUsd: 0,
    usdCadRate: 1.4,
    promoCredit: {
      verified: true,
      status: 'available',
      currency: 'CAD',
      remainingAmount: 100,
    },
    explicitPause: true,
    dayKey: '2026-12-21',
  });
  assert.equal(paused.paused, true);
  assert.equal(paused.pauseReason, 'explicit_pause');
  assert.equal(paused.effectiveDailyBudgetCad, 0);

  const fx = computeGoogleAdsFinance({
    netUsd: 100,
    usdCadRate: 0,
    dayKey: '2026-12-21',
  });
  assert.equal(fx.fxError, 'usd_cad_rate_unavailable');
  assert.equal(fx.paused, true);
  assert.equal(fx.revenueFundingCad, 0);
});

test('Google Ads funding: funding below min campaign budget pauses instead of misreporting active', () => {
  // Small realized revenue => CA$0.14 available, below CA$1 min campaign daily budget.
  const f = computeGoogleAdsFinance({
    netUsd: 0.67,
    usdCadRate: 1.4437,
    dayKey: '2026-12-21',
  });
  assert.equal(f.availableFundingCad > 0, true);
  assert.equal(f.paused, true);
  assert.equal(f.pauseReason, 'below_min_campaign_budget');
  assert.equal(f.effectiveDailyBudgetCad, 0);
  assert.equal(f.languageRotation.activeLanguages.length, 0);
  assert.equal(f.campaignControls.pause, true);
  assert.equal(f.campaignControls.resume, false);
});

test('duplicate allocation prevention uses one deterministic allocation ID per day', () => {
  const f = computeGoogleAdsFinance({ netUsd: 500, usdCadRate: 1.4, dayKey: '2026-12-21' });
  assert.equal(f.allocationId, 'google_ads_2026-12-21');
  assert.equal(isDuplicateAllocation({ allocationId: 'google_ads_2026-12-21' }, f), true);
  assert.equal(isDuplicateAllocation({ allocationId: 'google_ads_2026-12-20' }, f), false);
  assert.equal(isDuplicateAllocation(null, f), false);
});

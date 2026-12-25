'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  percent20,
  computeNetEarnings,
  computeGuardrail,
  computeChannelSplit,
  computeThreeChannelSplit,
  computeKillRules,
  HARD_CEILING_USD,
  HARD_CEILING_CURRENCY,
  HARD_CEILING_SCOPE,
  META_LIFETIME_CEILING_CAD,
  COMBINED_DAILY_BUDGET_TARGET_CAD,
  COMBINED_MONTHLY_CEILING_CAD,
  resolveSplit,
  validateSplit,
  allocate,
  dayOffset,
  budgetStatus,
  DEFAULT_SPLIT,
  PRICES,
} = require('../lib/adsGuardrail');

test('20% of net is floored to whole dollars and never negative', () => {
  assert.equal(percent20(100), 20); // net $100 => $20/day
  assert.equal(percent20(101), 20); // floor(20.2) = 20
  assert.equal(percent20(0), 0);
  assert.equal(percent20(-5), 0); // negative => 0
  assert.equal(percent20(49.9), 9); // floor(9.98) = 9
});

test('net earnings = gross - fees - refunds - disputes - tax', () => {
  const n = computeNetEarnings({
    grossUsd: 100,
    feesUsd: 3.2,
    refundsUsd: 10,
    disputesUsd: 0,
    taxUsd: 5,
  });
  assert.equal(n.grossUsd, 100);
  assert.equal(n.netUsd, 81.8);
});

test('net $100 => cap $20/day, default ceiling $10 with underfunded channels held', () => {
  const g = computeGuardrail({
    netUsd: 100,
    weeklyNetUsd: 700,
    metaConfiguredUsd: 5,
    googleConfiguredUsd: 5,
  });
  assert.equal(g.dailyCap, 20);
  assert.equal(g.weeklyCap, 140);
  assert.equal(g.ceiling, 10); // hard ceiling $10 wins (min(10, 20))
  assert.equal(g.paused, false);
  assert.deepEqual(g.channelSplit, DEFAULT_SPLIT);
  assert.deepEqual(g.allocation, { google: 4, meta: 4, linkedin: 2, tiktok: 0 });
  assert.equal(g.totalEffective, 4);
  assert.equal(g.googleEffective, 4);
  assert.equal(g.metaEffective, 0);
  assert.equal(g.linkedinEffective, 0);
});

test('net $0 => cap $0 and paused', () => {
  const g = computeGuardrail({ netUsd: 0, weeklyNetUsd: 0 });
  assert.equal(g.ceiling, 0);
  assert.equal(g.paused, true);
  assert.equal(g.totalEffective, 0);
});

test('net -$5 => cap $0 and paused', () => {
  const g = computeGuardrail({ netUsd: -5, weeklyNetUsd: 0 });
  assert.equal(g.ceiling, 0);
  assert.equal(g.paused, true);
});

test('weekly cap acts as a second ceiling', () => {
  // dailyCap 20, weeklyCap 2 (7-day net $10 => 20% = $2), so guardrail = 2.
  const g = computeGuardrail({ netUsd: 100, weeklyNetUsd: 10 });
  assert.equal(g.dailyCap, 20);
  assert.equal(g.weeklyCap, 2);
  assert.equal(g.ceiling, 2);
  assert.equal(g.totalEffective, 1); // Meta cannot use $1
});

test('hard ceiling $10 caps even when 20% is higher', () => {
  const g = computeGuardrail({ netUsd: 500, weeklyNetUsd: 3500 }); // daily 100, weekly 700
  assert.equal(g.ceiling, HARD_CEILING_USD); // min(10, 100) = 10
  assert.equal(g.totalEffective, 4);
});

test('hardCeilingUsd is a shared USD daily ceiling, never a Meta lifetime authorization', () => {
  const g = computeGuardrail({ netUsd: 500, weeklyNetUsd: 3500 });
  assert.equal(g.hardCeilingCurrency, 'USD');
  assert.equal(g.hardCeilingScope, 'shared_daily_all_channels');
  assert.equal(g.hardCeilingUsd, HARD_CEILING_USD);
  // The shared USD ceiling must never surface as US$10 of Meta spend: Meta's
  // share is a fraction of the combined ceiling, not the whole ceiling.
  assert.ok(g.channels.meta < HARD_CEILING_USD);
  assert.ok(g.metaEffective < HARD_CEILING_USD);
});

test('Meta lifetime ceiling is a fixed CAD limit distinct from the shared USD ceiling', () => {
  assert.equal(META_LIFETIME_CEILING_CAD, 10);
  assert.equal(COMBINED_DAILY_BUDGET_TARGET_CAD, 2);
  assert.equal(COMBINED_MONTHLY_CEILING_CAD, 61);
  const g = computeGuardrail({ netUsd: 1000, weeklyNetUsd: 7000 });
  assert.equal(g.metaLifetimeCeilingCad, META_LIFETIME_CEILING_CAD);
  assert.equal(g.combinedDailyBudgetTargetCad, COMBINED_DAILY_BUDGET_TARGET_CAD);
  assert.equal(g.combinedMonthlyCeilingCad, COMBINED_MONTHLY_CEILING_CAD);
  // The shared daily ceiling is USD; the Meta lifetime ceiling is CAD and fixed.
  assert.equal(g.hardCeilingCurrency, 'USD');
  assert.equal(g.metaLifetimeCeilingCad, META_LIFETIME_CEILING_CAD);
});

test('does not auto-scale above cap; configured budgets only shrink to ceiling', () => {
  const g = computeGuardrail({ netUsd: 30, weeklyNetUsd: 210 }); // daily 6, weekly 42 => guardrail 6
  assert.equal(g.ceiling, 6);
  assert.equal(g.totalEffective, 2); // Meta and LinkedIn below minimum
});

test('custom hard ceiling honored (owner override)', () => {
  const g = computeGuardrail({ netUsd: 1000, weeklyNetUsd: 7000, hardCeilingUsd: 50 });
  assert.equal(g.ceiling, 50);
  assert.equal(g.totalEffective, 46); // Meta capped at $7 per region
});

test('channel split defaults 60/40 Google/Meta', () => {
  const s = computeChannelSplit(10, 0.6);
  assert.equal(s.googleEffective, 6);
  assert.equal(s.metaEffective, 4);
  assert.equal(s.total, 10);
});

test('channel split floors to whole dollars and never exceeds ceiling', () => {
  const s = computeChannelSplit(9, 0.6); // 5.4 -> google 5, meta 4
  assert.equal(s.googleEffective, 5);
  assert.equal(s.metaEffective, 4);
  assert.equal(s.total, 9);
});

test('kill rules: 0 purchases after $70 => pause', () => {
  const k = computeKillRules({
    spendUsd: 70,
    purchases: 0,
    roas: 0,
    cpaUsd: 0,
    planPriceUsd: 39.2,
  });
  assert.equal(k.pause, true);
  assert.ok(k.reasons.some((r) => r.includes('no_purchases')));
});

test('kill rules: CPA > plan price => pause', () => {
  const k = computeKillRules({
    spendUsd: 80,
    purchases: 2,
    roas: 1,
    cpaUsd: 40,
    planPriceUsd: 39.2,
  });
  assert.equal(k.pause, true);
});

test('kill rules: ROAS < 2.5x => pause', () => {
  const k = computeKillRules({
    spendUsd: 40,
    purchases: 1,
    roas: 1.2,
    cpaUsd: 40,
    planPriceUsd: 39.2,
  });
  assert.equal(k.pause, true);
});

test('kill rules: healthy (CPA < price, ROAS >= 2.5) => no pause', () => {
  const k = computeKillRules({
    spendUsd: 100,
    purchases: 4,
    roas: 3,
    cpaUsd: 25,
    planPriceUsd: 39.2,
  });
  assert.equal(k.pause, false);
});

test('3-channel split default 40% Google / 35% Meta / 25% LinkedIn', () => {
  const s = computeThreeChannelSplit(20); // 8 / 7 / 5
  assert.equal(s.googleEffective, 8);
  assert.equal(s.metaEffective, 7);
  assert.equal(s.linkedinEffective, 5);
  assert.equal(s.total, 20);
});

test('3-channel split always sums to ceiling (whole-dollar floor + remainder)', () => {
  for (const cap of [1, 5, 7, 10, 13, 25, 40]) {
    const s = computeThreeChannelSplit(cap);
    assert.equal(s.googleEffective + s.metaEffective + s.linkedinEffective, cap, `cap ${cap}`);
    assert.equal(s.total, cap);
  }
});

test('LinkedIn enabled in net20 mode uses 3-channel split', () => {
  const g = computeGuardrail({
    netUsd: 1000,
    weeklyNetUsd: 7000,
    hardCeilingUsd: 20,
    linkedinEnabled: true,
  });
  assert.equal(g.fundingMode, 'net20');
  assert.equal(g.ceiling, 20);
  assert.equal(g.googleEffective, 8);
  assert.equal(g.metaEffective, 7);
  assert.equal(g.linkedinEffective, 0); // below $10 minimum
  assert.equal(g.paused, false);
});

test('net20: net <= 0 => $0 effective and paused (default preserved)', () => {
  const g = computeGuardrail({
    netUsd: 0,
    weeklyNetUsd: 0,
    fundingMode: 'net20',
    linkedinEnabled: true,
  });
  assert.equal(g.fundingMode, 'net20');
  assert.equal(g.ceiling, 0);
  assert.equal(g.googleEffective, 0);
  assert.equal(g.metaEffective, 0);
  assert.equal(g.linkedinEffective, 0);
  assert.equal(g.totalEffective, 0);
  assert.equal(g.paused, true);
});

test('owner_funded: funds ads at net $0 up to externalDailyBudgetUsd', () => {
  const g = computeGuardrail({
    netUsd: 0,
    weeklyNetUsd: 0,
    fundingMode: 'owner_funded',
    externalDailyBudgetUsd: 40,
    hardCeilingUsd: 40,
  });
  assert.equal(g.fundingMode, 'owner_funded');
  assert.equal(g.paused, false);
  assert.equal(g.ceiling, 40);
  assert.equal(g.googleEffective, 16);
  assert.equal(g.metaEffective, 14);
  assert.equal(g.linkedinEffective, 10);
  assert.equal(g.totalEffective, 40);
  assert.equal(g.netUsd, 0); // net income still tracked
  assert.equal(g.guardrailCap, 0);
});

test('owner_funded: never exceeds hardCeilingUsd', () => {
  const g = computeGuardrail({
    netUsd: 1000,
    weeklyNetUsd: 7000,
    fundingMode: 'owner_funded',
    externalDailyBudgetUsd: 50,
    hardCeilingUsd: 10,
  });
  assert.equal(g.ceiling, 10);
  assert.equal(g.totalEffective, 4);
  assert.equal(g.paused, false);
});

test('owner_funded: external budget $0 => paused + $0', () => {
  const g = computeGuardrail({
    netUsd: 1000,
    weeklyNetUsd: 7000,
    fundingMode: 'owner_funded',
    externalDailyBudgetUsd: 0,
    hardCeilingUsd: 40,
  });
  assert.equal(g.ceiling, 0);
  assert.equal(g.totalEffective, 0);
  assert.equal(g.paused, true);
});

test('owner_funded: explicit pause=true => paused + $0', () => {
  const g = computeGuardrail({
    netUsd: 1000,
    weeklyNetUsd: 7000,
    fundingMode: 'owner_funded',
    externalDailyBudgetUsd: 30,
    hardCeilingUsd: 30,
    explicitPause: true,
  });
  assert.equal(g.paused, true);
  assert.equal(g.totalEffective, 0);
});

test('no auto-scale: owner_funded capped at min(external, hardCeiling)', () => {
  const g = computeGuardrail({
    netUsd: 10000,
    weeklyNetUsd: 70000,
    fundingMode: 'owner_funded',
    externalDailyBudgetUsd: 25,
    hardCeilingUsd: 30,
  });
  assert.equal(g.ceiling, 25); // external wins; does not scale to 20% of $10k
  assert.equal(g.totalEffective, 17);
});

const bootstrap = {
  date: '2026-12-20',
  fundingMode: 'owner_funded',
  hardCeilingUsd: 40,
  externalDailyBudgetUsd: 40,
  ownerFundedSince: '2026-12-01',
};
const approved = { tiktokEnabled: true, tiktokApproved: true, tiktokProfileLive: true };

test('fallback requires both channels explicitly disabled and applies to either funding mode', () => {
  assert.deepEqual(resolveSplit(), DEFAULT_SPLIT);
  assert.equal(resolveSplit({ linkedinEnabled: false }).google, 0.4);
  assert.equal(resolveSplit({ tiktokEnabled: false }).google, 0.4);
  for (const fundingMode of ['net20', 'owner_funded']) {
    const g = computeGuardrail({
      ...bootstrap,
      fundingMode,
      netUsd: 100,
      tiktokEnabled: false,
      linkedinEnabled: false,
    });
    assert.deepEqual(g.channelSplit, { google: 0.6, meta: 0.4, linkedin: 0, tiktok: 0 });
    assert.deepEqual(g.allocation, { google: 12, meta: 8, linkedin: 0, tiktok: 0 });
  }
});

test('TikTok needs every authorization and a positive share even with owner funding', () => {
  for (const key of Object.keys(approved)) {
    const g = computeGuardrail({
      ...bootstrap,
      ...approved,
      [key]: false,
      channelSplit: { tiktok: 0.15 },
    });
    assert.equal(g.tiktokEffective, 0);
    assert.equal(g.channelSplit.tiktok, 0);
  }
  assert.equal(
    computeGuardrail({ ...bootstrap, ...approved, channelSplit: { tiktok: 0 } }).tiktokEffective,
    0
  );
  const g = computeGuardrail({ ...bootstrap, ...approved, channelSplit: { tiktok: 0.15 } });
  assert.deepEqual(g.allocation, { google: 14, meta: 12, linkedin: 8, tiktok: 6 });
  assert.equal(g.tiktokEffective, 6);
  assert.equal(g.linkedinEffective, 0);
  assert.equal(g.totalEffective, 32);
  const channelSplit = { google: 0.3, meta: 0.3, linkedin: 0.25, tiktok: 0.15 };
  assert.deepEqual(computeGuardrail({ ...bootstrap, ...approved, channelSplit }).channels, {
    google: 12,
    meta: 12,
    linkedin: 10,
    tiktok: 6,
  });
});

test('reject malformed fractions, negative weights, missing keys or totals above 1', () => {
  for (const bad of [
    null,
    {},
    { tiktok: -0.2 },
    { tiktok: '15' },
    { tiktok: Infinity },
    { google: 0.7, meta: 0.5 },
    { ...DEFAULT_SPLIT, tiktok: 0.2 },
    { ...DEFAULT_SPLIT, other: 0 },
  ]) {
    assert.throws(() => validateSplit(bad), RangeError);
  }
});

test('rounding conserves whole dollars and never authorizes below-minimum ad sets', () => {
  for (let n = 0; n <= 170; n++) {
    for (const config of [
      {},
      approved,
      { ...approved, channelSplit: { tiktok: 0.25 } },
      { linkedinEnabled: false, tiktokEnabled: false },
    ]) {
      const g = computeGuardrail({
        ...bootstrap,
        ...config,
        hardCeilingUsd: n,
        externalDailyBudgetUsd: n + 0.99,
      });
      const sum = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);
      assert.equal(sum(allocate(n, g.channelSplit)), n);
      assert.equal(sum(g.channels), g.totalEffective);
      assert.ok(g.totalEffective <= n);
      assert.ok(Object.values(g.channels).every(Number.isInteger));
      assert.ok(g.linkedinEffective === 0 || g.linkedinEffective >= 10);
      assert.equal(sum(g.metaRegions), g.metaEffective);
      assert.ok(Object.values(g.metaRegions).every((v) => v === 0 || (v >= 5 && v <= 7)));
    }
  }
  assert.equal(computeGuardrail({ ...bootstrap, hardCeilingUsd: 39 }).linkedinEffective, 0);
  assert.deepEqual(computeGuardrail(bootstrap).metaRegions, { canada: 7, franceSpain: 7 });
});

test('positive earnings end bootstrap, including quiet days, and expiry is day 31', () => {
  const earned = computeGuardrail({
    ...bootstrap,
    netUsd: 25,
    weeklyNetUsd: 700,
    monthlyNetUsd: 1000,
  });
  assert.equal(earned.bootstrap, false);
  assert.equal(earned.ceiling, 5);
  for (const opts of [
    { monthlyNetUsd: 15 },
    { positiveNetSeen: true },
    { date: '2026-12-31' },
    { date: '2026-11-30' },
    { exhausted: true },
    { paused: true },
  ]) {
    assert.equal(computeGuardrail({ ...bootstrap, ...opts }).totalEffective, 0);
  }
  assert.equal(computeGuardrail({ ...bootstrap, date: '2026-12-30' }).totalEffective, 40);
});

test('subtract prior gross spend from both rolling and calendar limits, including cents', () => {
  const data = { netUsd: 200, weeklyNetUsd: 500, monthlyNetUsd: 1000, hardCeilingUsd: 100 };
  assert.equal(computeGuardrail({ ...data, priorSixSpendUsd: 75.01 }).ceiling, 24);
  assert.equal(computeGuardrail({ ...data, priorMonthSpendUsd: 187.01 }).ceiling, 12);
  assert.equal(computeGuardrail({ ...data, priorMonthSpendUsd: 200 }).paused, true);
  assert.equal(computeGuardrail({ ...data, monthlyNetUsd: 0 }).totalEffective, 0);
  const g = computeGuardrail({ ...data, spendByChannel: { google: 5.25, meta: 2 } });
  assert.equal(g.googleEffective, 10);
  assert.ok(g.totalEffective + g.todaySpendUsd <= 40);
  assert.equal(computeGuardrail({ ...data, spendByChannel: { google: 17 } }).paused, true);
});

test('credit-funded spend counts against caps, cash is separate, review precedes depletion', () => {
  const g = computeGuardrail({
    ...bootstrap,
    spendByChannel: { google: 3, meta: 2 },
    credits: {
      google: { active: true, usedUsd: 3, todayUsd: 3, expiresOn: '2027-03-01' },
      meta: { active: true, usedUsd: 2, todayUsd: 2, expiresOn: '2027-03-01' },
    },
  });
  assert.equal(g.credits.google.cashTodayUsd, 0);
  assert.equal(g.googleEffective, 13);
  assert.equal(g.todaySpendUsd, 5);
  assert.equal(g.credits.meta.review, true);
  assert.equal(g.metaEffective, 0);
  assert.equal(
    computeGuardrail({
      ...bootstrap,
      credits: { google: { active: true, expiresOn: '2026-12-21' } },
    }).googleEffective,
    0
  );
  assert.throws(() => computeGuardrail({ ...bootstrap, credits: { google: { todayUsd: 1 } } }));
});

test('kill thresholds apply per channel without redistributing stopped budgets', () => {
  assert.equal(computeKillRules({ purchases: 0, spendUsd: 69.99 }).pause, false);
  assert.equal(computeKillRules({ purchases: 0, spendUsd: 100 }).pause, true);
  for (const [plan, price] of Object.entries(PRICES)) {
    const m = { plan, purchases: 1, cpa7dUsd: price, roas: 2.5 };
    assert.equal(computeKillRules(m).pause, false);
    assert.equal(computeKillRules({ ...m, cpa7dUsd: price + 0.01 }).pause, true);
    assert.equal(computeKillRules({ ...m, roas: 2.49 }).pause, true);
  }
  const g = computeGuardrail({
    ...bootstrap,
    metrics: {
      google: [{ spendUsd: 70, purchases: 0 }],
      linkedin: { plan: 'basic', cpa7dUsd: 24, purchases: 1 },
    },
  });
  assert.deepEqual(g.channels, { google: 0, meta: 14, linkedin: 0, tiktok: 0 });
  assert.equal(
    computeGuardrail({
      ...bootstrap,
      ...approved,
      metrics: {
        google: { paused: true },
        meta: { exhausted: true },
        tiktok: { spendUsd: 80, purchases: 0 },
      },
    }).paused,
    true
  );
});

test('as-of status uses UTC calendar dates, both net field names and only the last seven days', () => {
  const date = '2026-03-02';
  const days = Array.from({ length: 8 }, (_, i) => ({ date: dayOffset(date, -i), net_usd: 10 }));
  days[0] = {
    date,
    netUsd: 100,
    reportVerified: true,
    spendByChannel: { google: 0, meta: 0, linkedin: 0, tiktok: 0 },
    priorSixSpendUsd: 0,
    priorMonthSpendUsd: 0,
  };
  assert.equal(
    budgetStatus({}, [{ ...days[0], spendByChannel: {} }, ...days.slice(1)], date).paused,
    true
  );
  days[7].net_usd = 999;
  const g = budgetStatus({}, days, date);
  assert.equal(g.weeklyNetUsd, 160);
  assert.equal(g.monthlyNetUsd, 110);
  assert.equal(g.ceiling, 10);
  assert.equal(g.paused, false);
  assert.equal(budgetStatus({}, days.slice(1), date).paused, true);
  assert.equal(budgetStatus({}, days.slice(0, 3), date).paused, true);
  assert.equal(budgetStatus({}, [], date).paused, true);
});

test('CLI reads bounded UTC pages, subtracts taxes, fees and disputes and validates manual spend', async () => {
  const { loadEarnings, validateReport } = await import('../../scripts/ads-budget-guardrail.mjs');
  const day = '2026-03-02';
  const tx = { currency: 'usd', created: Date.parse(day) / 1000, fee: 0 };
  const earnings = await loadEarnings(day, { [day]: 2.5 }, async (query) => {
    assert.equal(query.get('created[lt]'), String(tx.created + 86400));
    assert.ok(query.has('created[gte]'));
    if (!query.has('starting_after'))
      return {
        data: [{ ...tx, id: 'one', type: 'charge', amount: 10000, fee: 300 }],
        has_more: true,
      };
    assert.equal(query.get('starting_after'), 'one');
    return {
      data: [
        { ...tx, type: 'refund', amount: -1200 },
        { ...tx, type: 'dispute', amount: -250 },
      ],
      has_more: false,
    };
  });
  assert.equal(earnings.netUsd, 80);
  assert.equal(earnings.netByDate[day], 80);
  const report = {
    date: day,
    spendByChannel: { google: 0, meta: 0, linkedin: 0, tiktok: 0 },
    priorSixSpendUsd: 0,
    priorMonthSpendUsd: 0,
    taxByDate: {},
  };
  assert.equal(validateReport(report, day), report);
  assert.throws(() => validateReport({ ...report, spendByChannel: {} }, day));
  assert.throws(() => validateReport({ ...report, date: '2026-03-01' }, day));
  assert.throws(() => validateReport({ ...report, priorMonthSpendUsd: -1 }, day));
  await assert.rejects(
    loadEarnings(day, {}, async () => ({ data: [{ ...tx, currency: 'eur' }], has_more: false }))
  );
});

test('Meta regional daily caps survive repeat calculations and partial spend', () => {
  const input = {
    ...bootstrap,
    hardCeilingUsd: 100,
    externalDailyBudgetUsd: 100,
    spendByChannel: { meta: 7 },
  };
  assert.equal(computeGuardrail(input).metaEffective, 0);
  const g = computeGuardrail({ ...input, metaSpendByRegion: { canada: 7, franceSpain: 0 } });
  assert.deepEqual(g.metaRegions, { canada: 0, franceSpain: 7 });
  assert.equal(g.metaEffective + g.todaySpendUsd, 14);
  assert.throws(() =>
    computeGuardrail({ ...input, metaSpendByRegion: { canada: 6, franceSpain: 0 } })
  );
  assert.equal(
    computeGuardrail({
      ...input,
      spendByChannel: { meta: 8 },
      metaSpendByRegion: { canada: 8, franceSpain: 0 },
    }).paused,
    true
  );
});

test('CLI dry run and conditional snapshot write agree with status and never call ad providers', async (t) => {
  const { main, validateReport } = await import('../../scripts/ads-budget-guardrail.mjs');
  const day = '2026-03-02';
  const report = {
    date: day,
    spendByChannel: { google: 0, meta: 0, linkedin: 0, tiktok: 0 },
    priorSixSpendUsd: 0,
    priorMonthSpendUsd: 0,
    taxByDate: {},
  };
  assert.throws(() =>
    validateReport({ ...report, spendByChannel: { ...report.spendByChannel, google: 1 } }, day)
  );
  assert.throws(() =>
    validateReport(
      { ...report, metrics: { google: { plan: 'pro', purchases: 0, spendUsd: 4 } } },
      day
    )
  );
  const read = (name) => (name === 'report.json' ? JSON.stringify(report) : 'local-test-fixture');
  const printed = [];
  let snapshot = null;
  t.mock.method(console, 'log', (line) => {
    if (line.startsWith('{')) printed.push(JSON.parse(line));
  });
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const { hostname, pathname, searchParams } = new URL(url);
    const ok = (obj) => ({ ok: true, json: async () => obj });
    if (hostname === 'secretmanager.googleapis.com')
      return ok({ payload: { data: Buffer.from('test').toString('base64') } });
    if (hostname === 'api.stripe.com' && pathname === '/v1/balance_transactions')
      return ok({ data: [], has_more: false });
    assert.equal(hostname, 'firestore.googleapis.com');
    if (pathname.endsWith('/ads_guardrails/settings')) {
      assert.equal(opts.method, undefined);
      return ok({
        fields: {
          fundingMode: { stringValue: 'owner_funded' },
          ownerFundedSince: { stringValue: day },
          externalDailyBudgetUsd: { integerValue: '40' },
          hardCeilingUsd: { integerValue: '40' },
        },
      });
    }
    assert.ok(pathname.endsWith('/ads_guardrails/' + day));
    if (opts.method !== 'PATCH')
      return snapshot ? ok({ fields: snapshot, updateTime: 'version1' }) : { status: 404 };
    if (snapshot) assert.equal(searchParams.get('currentDocument.updateTime'), 'version1');
    else assert.equal(searchParams.get('currentDocument.exists'), 'false');
    assert.ok(searchParams.getAll('updateMask.fieldPaths').includes('tiktokEffective'));
    snapshot = JSON.parse(opts.body).fields;
    return ok({});
  });
  const flags = ['--date', day, '--report', 'report.json'];
  await main(flags, read);
  assert.equal(snapshot, null);
  assert.deepEqual(printed[0].channels, { google: 16, meta: 14, linkedin: 10, tiktok: 0 });
  await main([...flags, '--apply'], read);
  assert.equal(snapshot.totalEffective.doubleValue, 40);
  assert.equal(snapshot.tiktokEffective.doubleValue, 0);
  assert.equal(snapshot.paused.booleanValue, false);
  report.exhausted = true;
  await main([...flags, '--apply'], read);
  assert.equal(snapshot.totalEffective.doubleValue, 0);
  assert.equal(snapshot.paused.booleanValue, true);
  await assert.rejects(main(['--date', day, '--apply'], read));
  assert.equal(snapshot.reportVerified.booleanValue, true);
});

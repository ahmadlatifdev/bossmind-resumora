'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  loadEarnings,
  normalizeReport,
  platformKeys,
  creditRegression,
  additionalChannels,
} = require('../lib/adsFunding');
const { computeGuardrail } = require('../lib/adsGuardrail');
const {
  enforce,
  decisionFor,
  historyUpdate,
  ownerPatch,
  refreshFunding,
  reportDecision,
  currentStatus,
  readDecision,
} = require('../lib/adsEnforcement');

const date = '2026-12-02',
  instant = date + 'T12:00:00.000Z',
  now = Date.parse(instant);
const settings = { hardCeilingUsd: 40 };
const credit = { active: false, eligible: false, usedUsd: 0, todayUsd: 0 };
const report = {
  date,
  observedAt: instant,
  expensesFrom: '2026-11-02',
  expenses: [],
  openingSpendUsd: 0,
  taxByDate: {},
  credits: { google: credit, meta: credit },
};
const charge = {
  id: 'sale1',
  type: 'charge',
  amount: 20000,
  fee: 0,
  currency: 'usd',
  created: now / 1000,
};
const cost = {
  date,
  id: 'bill-abc',
  platform: 'whatsapp',
  region: 'canada',
  spentUsd: 2,
  outstandingUsd: 0,
};
const metrics = { whatsapp: [{ plan: 'basic', spendUsd: 2, purchases: 1, cpa7dUsd: 2, roas: 4 }] };
const active = {
  active: true,
  eligible: true,
  usedUsd: 2,
  todayUsd: 2,
  verifiedAt: instant,
  expiresOn: '2026-12-30',
};
const approved = {
  fundingMode: 'owner_funded',
  ownerFundedSince: date,
  externalDailyBudgetUsd: 40,
  hardCeilingUsd: 40,
  lifetimeCeilingUsd: 60,
  platformMinimumsUsd: { google: 1, whatsapp: 5, linkedin: 10 },
};
const page = (items) => async () => ({ data: items, has_more: false });
async function snapshot(raw = {}, items = [charge], config = settings) {
  const inputs = normalizeReport({ ...report, ...raw }, date, config);
  const earnings = await loadEarnings(
    date,
    inputs.taxByDate,
    page(items),
    inputs.attribution,
    platformKeys(config)
  );
  return { date, ...inputs, ...earnings, computed_at: instant };
}
const decide = (row, config = settings, history = {}) =>
  decisionFor(config, history, row, date, now);
const sum = (items) => Object.values(items).reduce((a, b) => a + b, 0);

test('pool counts overlapping transaction pages once and never adds ad platform sales', async () => {
  const row = await snapshot({ attribution: { sale1: 'instagram' } }, [charge, charge]);
  const g = decide(row);
  assert.equal(g.netUsd, 200);
  assert.equal(g.dailyCap, 40);
  assert.equal(g.platforms.instagram.purchases, 1);
  assert.equal(g.platforms.google.purchases, 0);
  assert.equal(g.googleEffective, 16);
  assert.equal(g.linkedinEffective, 10);
  assert.equal(g.metaEffective, 14);
  assert.equal(g.facebookEffective + g.instagramEffective + g.whatsappEffective, 14);
  assert.equal(g.retainedMinimumUsd, 160);
  assert.equal(g.tiktokEffective, 0);
  assert.equal(g.organicSpendUsd, 0);
  assert.equal(g.unassignedNetUsd, 0);
  assert.ok(!JSON.stringify(row).includes('sale1'));
  await assert.rejects(snapshot({}, [charge, { ...charge, amount: 1 }]), /Conflicting/);
  await assert.rejects(snapshot({}, [{ ...charge, id: '' }]), /transaction id/);
});

test('refunds, disputes, fees, tax and unmapped amounts reconcile even on fractional cents of allocated tax', async () => {
  const amounts = [
    { ...charge, amount: 10001, fee: 310 },
    { ...charge, id: 'sale2', amount: 10002, fee: 301 },
    { ...charge, id: 'refund', type: 'refund', amount: -1000 },
    { ...charge, id: 'dispute', type: 'adjustment', amount: -500 },
  ];
  const row = await snapshot(
    {
      attribution: { sale1: 'linkedin', sale2: 'google', refund: 'linkedin' },
      taxByDate: { [date]: 10.07 },
    },
    amounts
  );
  const g = decide(row);
  assert.equal(g.netUsd, 168.85);
  assert.equal(g.dailyCap, 33);
  assert.equal(g.unassignedNetUsd, -5);
  assert.equal(
    Math.round(
      (g.platforms.google.attributedNetUsd +
        g.platforms.linkedin.attributedNetUsd +
        g.unassignedNetUsd) *
        100
    ),
    16885
  );
});

test('duplicate Meta invoice is attributed once to WhatsApp, marketing is separate, credits affect cash only', async () => {
  const expenses = [
    cost,
    { ...cost, platform: 'facebook' },
    { ...cost, id: 'msg-9', kind: 'marketing', spentUsd: 1, outstandingUsd: 2 },
  ];
  const row = await snapshot({
    expenses,
    metrics: { whatsapp: [{ ...metrics.whatsapp[0], spendUsd: 3 }] },
    attribution: { sale1: 'whatsapp' },
    credits: { google: credit, meta: active },
  });
  const g = decide(row);
  assert.equal(g.todaySpendUsd, 3);
  assert.equal(g.outstandingUsd, 2);
  assert.equal(g.platforms.facebook.spentUsd, 0);
  const w = g.platforms.whatsapp;
  assert.deepEqual(
    [
      w.spentUsd,
      w.adSpendUsd,
      w.marketingUsd,
      w.outstandingUsd,
      w.purchases,
      w.cpa7dUsd,
      w.roas,
      w.profitUsd,
    ],
    [3, 2, 1, 2, 1, 3, 66.67, 197]
  );
  assert.equal(g.credits.meta.cashTodayUsd, 1);
  assert.equal(g.credits.meta.remainingUsd, 8);
  assert.equal(g.availableBeforeMinimumsUsd, 35);
  assert.equal(g.retainedTodayUsd, 195);
  assert.ok(g.totalEffective <= 35);
  assert.deepEqual(g.metaRegions, { canada: 0, franceSpain: 7 });
  assert.equal(
    decide(
      await snapshot({
        expenses: [...expenses].reverse(),
        metrics: { whatsapp: [{ ...metrics.whatsapp[0], spendUsd: 3 }] },
      })
    ).todaySpendUsd,
    3
  );
});

test('reject conflicting, underreported, negative or duplicate totals and credit from unrelated spend', async () => {
  for (const raw of [
    { expenses: [cost, { ...cost, spentUsd: 1 }], metrics },
    { expenses: [cost, { ...cost, region: 'franceSpain' }], metrics },
    { expenses: [{ ...cost, spentUsd: -1 }], metrics },
    { expenses: [cost] },
    { expenses: [{ ...cost, spentUsd: 2.01 }], metrics },
    { expenses: [cost], metrics, spendByChannel: { meta: 2 } },
    { expenses: [], credits: { google: credit, meta: active } },
    { expenses: [], openingSpendUsd: 1.001 },
    { expensesFrom: date },
    { credits: {} },
  ])
    await assert.rejects(snapshot(raw));
});

test('all outstanding commitments count once across UTC windows and lifetime', async () => {
  const previous = { ...cost, date: '2026-11-29', spentUsd: 12.25, outstandingUsd: 2 };
  const yesterday = { ...cost, id: 'y', date: '2026-12-01', spentUsd: 8.06 };
  const outside = { ...cost, id: 'outside', date: '2026-11-04', spentUsd: 7 };
  const row = await snapshot({
    expenses: [previous, yesterday, outside, previous],
    metrics,
    openingSpendUsd: 19,
  });
  const g = decide(row);
  assert.equal(g.weeklySpendUsd, 20.31);
  assert.equal(g.monthlySpendUsd, 8.06);
  assert.equal(g.lifetimeSpendUsd, 46.31);
  assert.equal(g.outstandingUsd, 2);
  assert.equal(g.ceiling, 19);
  assert.equal(g.availableBeforeMinimumsUsd, 17);
  assert.equal(g.retainedWeekUsd, 177.69);
  assert.equal(g.retainedMonthUsd, 189.94);
  const bounded = decide(row, { ...settings, lifetimeCeilingUsd: 57 });
  assert.equal(bounded.ceiling, 10);
  assert.equal(bounded.lifetimeRemainingUsd, 8.69);
  assert.equal(decide(row, { ...settings, lifetimeCeilingUsd: 48 }).paused, true);
});

test('only approved startup minimums fit, and positive income permanently disables that exception', async () => {
  const before = await snapshot({}, []);
  const g = decide(before, approved);
  assert.deepEqual(g.channels, { google: 1, meta: 5, linkedin: 10, tiktok: 0 });
  assert.equal(g.whatsappEffective, 5);
  for (const override of [
    { platformMinimumsUsd: {} },
    { lifetimeCeilingUsd: null },
    { ownerFundedSince: null },
    { paused: true },
  ])
    assert.equal(decide(before, { ...approved, ...override }).totalEffective, 0);
  const sale = await snapshot({}, [{ ...charge, amount: 2500 }]);
  const after = decide(sale, approved);
  assert.equal(after.fundingMode, 'net20');
  assert.equal(after.ceiling, 5);
  const state = historyUpdate({}, after, sale);
  assert.equal(decide(before, approved, state).totalEffective, 0);
  assert.throws(() => ownerPatch(approved, approved, state, date));
  assert.deepEqual(ownerPatch({ paused: true }, approved, state, date), { paused: true });
  assert.equal(ownerPatch(approved, {}, {}, date).ownerFundedSince, date);
  assert.equal(ownerPatch(approved, approved, {}, date).ownerFundedSince, undefined);
  assert.throws(() => ownerPatch({ fundingMode: 'owner_funded' }, {}, {}, date));
  assert.throws(() => ownerPatch({ platformMinimumsUsd: { linkedin: 4 } }, {}, {}, date));
});

test('stale, missing, mismatched or failed feeds force a global hold', async () => {
  const row = await snapshot();
  for (const patch of [
    { reportVerified: false },
    { observedAt: null },
    { observedAt: date + 'T12:00:01Z' },
    { computed_at: date + 'T11:00:00Z' },
    { spendByChannel: {} },
    { committedByChannel: {} },
    { platformCosts: {} },
    { attributed: {} },
    { refreshFailed: true },
    { credits: {} },
    { date: '2026-12-01' },
    { netByDate: {} },
    { priorLifetimeSpendUsd: undefined },
  ])
    assert.equal(decide({ ...row, ...patch }).totalEffective, 0, JSON.stringify(patch));
  assert.equal(decide(row, { ...settings, paused: true }).paused, true);
});

test('unconfirmed, expiring or exhausted credit prevents cash fallback', async () => {
  for (const patch of [
    { eligible: false },
    { expiresOn: '2026-12-03' },
    { verifiedAt: date + 'T10:00:00Z' },
    { usedUsd: 500 },
    { usedUsd: 484 },
  ]) {
    const row = await snapshot({
      credits: { google: { ...active, todayUsd: 0, ...patch }, meta: credit },
    });
    assert.equal(decide(row).googleEffective, 0);
  }
  assert.ok(creditRegression({ meta: active }, { meta: credit }));
  assert.equal(decide(await snapshot(), settings, { credits: { meta: active } }).paused, true);
});

test('all platforms respect kill conditions, extra approvals and minimums', async () => {
  const config = {
    ...settings,
    additionalChannels: { future_media: { share: 0.1, minimumUsd: 2 } },
  };
  const row = await snapshot({}, [charge], config);
  const g = decide(row, config);
  assert.equal(g.channels.future_media, 4);
  assert.equal(sum(g.allocation), 40);
  assert.equal(g.tiktokEffective, 0);
  assert.equal(decide(row, settings).paused, true);
  for (const p of platformKeys(config)) {
    const bad = await snapshot(
      { metrics: { [p]: [{ plan: 'basic', purchases: 0, spendUsd: 70, roas: 0 }] } },
      [charge],
      config
    );
    assert.equal(decide(bad, config).platforms[p].availableUsd, 0);
  }
  for (const key of ['tiktok', 'whatsapp', 'constructor', 'meta', 'bad.key'])
    assert.throws(() => additionalChannels({ [key]: { minimumUsd: 1, share: 0.2 } }));
  assert.throws(() =>
    additionalChannels({ a1: { minimumUsd: 1, share: 0.6 }, a2: { minimumUsd: 1, share: 0.5 } })
  );
});

test('no adapter is implicitly authorized, only reductions and emergency pauses can be issued', async () => {
  const row = await snapshot();
  const g = decide(row),
    calls = [];
  const adapter = {
    authorized: true,
    reduceTo: async (n) => calls.push(n),
    pauseAll: async () => calls.push('stop'),
  };
  const manual = await enforce(g);
  assert.ok(Object.values(manual).every((x) => x.mode === 'manual'));
  await enforce(g, { google: adapter, whatsapp: { ...adapter, authorized: false } });
  await enforce(decide(row, { ...settings, paused: true }), { google: adapter });
  const fallback = await enforce(g, {
    google: {
      ...adapter,
      reduceTo: async () => {
        throw new Error('failed');
      },
    },
  });
  assert.deepEqual(calls, [16, 'stop', 'stop']);
  assert.equal(fallback.google.result, 'paused_after_error');
});

function memoryDb(row) {
  const records = { settings: { ...settings }, [date]: row };
  const versions = { [date]: 1 };
  const snapshot = (key) => {
    const version = versions[key];
    return {
      exists: Boolean(records[key]),
      data: () => records[key],
      updateTime: { version, isEqual: (other) => other.version === version },
    };
  };
  const db = {
    collection: (name) => {
      assert.equal(name, 'ads_guardrails');
      return { doc: (k) => ({ key: k, get: async () => snapshot(k) }) };
    },
    getAll: async (...refs) => refs.map((ref) => snapshot(ref.key)),
    runTransaction: async (cb) =>
      cb({
        getAll: db.getAll,
        set(ref, data, opts) {
          assert.ok(opts.merge || opts.mergeFields?.length);
          records[ref.key] = { ...records[ref.key], ...data };
          versions[ref.key] = (versions[ref.key] ?? 0) + 1;
        },
      }),
  };
  return { db, records, versions };
}

test('automatic refresh reduces the cap after a refund and fails closed on errors or stale spend', async () => {
  const { db, records } = memoryDb(await snapshot());
  const time = new Date(now + 900000);
  const result = await refreshFunding(
    db,
    page([charge, { ...charge, id: 'ref', amount: -15000, type: 'refund' }]),
    time
  );
  assert.equal(result.status, 'refreshed');
  assert.equal(records[date].dailyCap, 10);
  assert.equal(records[date].observedAt, instant);
  assert.equal(records.history.positiveNetSeen, true);
  const admin = await readDecision(db, time);
  assert.equal(admin.hardCeiling, 40);
  assert.equal(admin.whatsappEffective, 0);
  assert.equal(admin.netUsd, 50);
  assert.equal(admin.guard.dailyCap, 10);
  assert.equal(admin.today.net_usd, 50);
  assert.equal(admin.attribution, undefined);
  assert.equal(admin.taxByDate, undefined);
  const failure = await refreshFunding(
    db,
    async () => {
      throw new Error('offline');
    },
    time
  );
  assert.equal(failure.status, 'financial_hold');
  assert.equal((await readDecision(db, time)).paused, true);
  const later = new Date(now + 3600000);
  assert.equal((await refreshFunding(db, page([charge]), later)).status, 'no_current_report');
  assert.equal((await readDecision(db, later)).paused, true);
});

test('late refresh cannot overwrite a newer expense import', async () => {
  const { db, records, versions } = memoryDb(await snapshot());
  await refreshFunding(
    db,
    async () => {
      versions[date]++;
      records[date] = { ...records[date], exhausted: true };
      return { data: [], has_more: false };
    },
    new Date(now)
  );
  assert.equal(records[date].exhausted, true);
  assert.equal(records[date].netUsd, 200);
});

test('aggregate and per-window headroom never go negative or reissue commitments', () => {
  for (let i = 0; i <= 200; i++) {
    const input = {
      netUsd: i * 5 + 0.99,
      weeklyNetUsd: i * 9,
      monthlyNetUsd: i * 11,
      hardCeilingUsd: 90,
      priorSixSpendUsd: i / 2,
      priorMonthSpendUsd: i / 3,
      priorLifetimeSpendUsd: i,
      lifetimeCeilingUsd: 225,
      committedByChannel: { google: (i % 9) + 0.2 },
      spendByChannel: { google: (i % 4) + 0.3 },
    };
    const g = computeGuardrail(input);
    assert.equal(
      g.totalEffective,
      Object.values(g.platforms).reduce((n, p) => n + p.availableUsd, 0)
    );
    assert.ok(g.totalEffective >= 0);
    if (g.totalEffective) {
      for (const [cost, cap] of [
        [g.todaySpendUsd, g.ceiling],
        [g.weeklySpendUsd, g.weeklyCap],
        [g.monthlySpendUsd, g.monthlyCap],
        [g.lifetimeSpendUsd, g.lifetimeCeilingUsd],
      ]) {
        assert.ok(cost + g.outstandingUsd + g.totalEffective <= cap + 1e-8);
      }
    }
  }
});

test('settled spend cannot be erased on reimport or by rolling to a new date', async () => {
  const initial = await snapshot({ openingSpendUsd: 12, expenses: [cost], metrics });
  const h = historyUpdate({}, decide(initial), initial);
  assert.equal(h.lifetimeSpendUsd, 14);
  const changed = await snapshot({ openingSpendUsd: 14 });
  const hold = decide(changed, settings, h);
  assert.ok(hold.pauseReasons.includes('settled_spend_needs_review'));
  assert.equal(hold.totalEffective, 0);
  assert.equal(historyUpdate(h, hold, changed).todaySpendUsd, 2);
  const earlier = { ...h, spendDate: '2026-12-01' };
  assert.equal(decide(changed, settings, earlier).paused, false);
  assert.equal(decide(await snapshot({ openingSpendUsd: 13.99 }), settings, earlier).paused, true);
  assert.equal(decide(initial, settings, h).paused, false);
});

test('the combined no-purchase stop also catches sub-threshold groups', async () => {
  const group = { plan: 'basic', purchases: 0, spendUsd: 35, roas: 0 };
  const row = await snapshot({ metrics: { whatsapp: [group], google: [group] } });
  const g = decide(row);
  assert.ok(g.pauseReasons.includes('pooled_no_purchases_after_$70'));
  assert.equal(g.linkedinEffective, 0);
});

test('authorized report previews do not write, imports and recalculations record one consistent snapshot', async () => {
  const { db, records } = memoryDb(undefined);
  const time = new Date(now);
  const preview = await reportDecision(db, report, false, page([charge]), time);
  assert.equal(preview.totalEffective, 40);
  assert.equal(records.history, undefined);
  assert.equal(records[date], undefined);
  const saved = await reportDecision(db, report, true, page([charge]), time);
  assert.equal(saved.totalEffective, 40);
  assert.equal(records.history.positiveNetSeen, true);
  assert.equal(records[date].whatsappEffective, 4);
  assert.equal((await readDecision(db, time)).totalEffective, 40);
  let fetchCount = 0;
  const list = async () => {
    fetchCount++;
    return { data: [], has_more: false };
  };
  await currentStatus(db, list, new Date(now + 899999));
  assert.equal(fetchCount, 0);
  const status = await currentStatus(db, list, new Date(now + 900000));
  assert.equal(fetchCount, 1);
  assert.equal(status.paused, true);
  assert.equal(status.netUsd, 0);
  assert.equal(status.positiveNetSeen, true);
  assert.equal(records[date].observedAt, instant);
  await currentStatus(db, list, new Date(now + 3600000));
  assert.equal(fetchCount, 1);
});

test('a failed earnings import revokes previous availability, no provider actions during preview', async () => {
  const { db, records } = memoryDb(await snapshot());
  const time = new Date(now),
    calls = [];
  const adapters = {
    google: {
      authorized: true,
      reduceTo: () => calls.push('reduce'),
      pauseAll: () => calls.push('stop'),
    },
  };
  await reportDecision(db, report, false, page([charge]), time, adapters);
  assert.deepEqual(calls, []);
  const failed = await reportDecision(
    db,
    report,
    true,
    async () => {
      throw new Error('offline');
    },
    time,
    adapters
  );
  assert.deepEqual(calls, ['stop']);
  assert.ok(failed.pauseReasons.includes('earnings_refresh_failed'));
  assert.equal((await readDecision(db, time)).paused, true);
  assert.equal(records[date].netUsd, null);
});

test('report import refuses stale, mixed, conflicting or concurrently replaced inputs', async () => {
  const { db, records, versions } = memoryDb(await snapshot());
  const time = new Date(now);
  await assert.rejects(reportDecision(db, report, true, page([charge]), new Date(now + 3600000)), {
    statusCode: 409,
  });
  await assert.rejects(
    reportDecision(db, { ...report, channelSplit: {} }, true, page([charge]), time),
    { statusCode: 400 }
  );
  await assert.rejects(
    reportDecision(
      db,
      report,
      true,
      async () => {
        versions[date]++;
        return { data: [], has_more: false };
      },
      time
    ),
    { statusCode: 409 }
  );
  assert.equal(records[date].netUsd, 200);
});

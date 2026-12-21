'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  APPROVED_MAX_DAILY_BUDGET_CAD,
  isLockActive,
  decideGoogleAdsControl,
  computeLiveFinance,
  executeControlPlan,
  buildLiveState,
} = require('../lib/googleAdsController');

const NOW = Date.parse('2026-12-21T12:00:00Z');
const DAY = '2026-12-21';

function freshSpend(overrides = {}) {
  return {
    campaignName: 'Power Resume Builder',
    byDate: { [DAY]: 0 },
    todayReported: true,
    todayCad: 0,
    monthCad: 0,
    last7Cad: 0,
    latestReportDate: DAY,
    staleHours: 1,
    dataComplete: true,
    ...overrides,
  };
}

function liveState(overrides = {}) {
  const {
    campaign: campOverride,
    account: accountOverride,
    spend: spendOverride,
    ...rest
  } = overrides;
  const camp = {
    id: '123',
    name: 'Power Resume Builder',
    status: 'ENABLED',
    advertisingChannelType: 'SMART',
    budgetAmountCad: 2,
    budgetResourceName: 'customers/9753489156/campaignBudgets/456',
    resourceName: 'customers/9753489156/campaigns/123',
    currencyCode: 'CAD',
    ...(campOverride || {}),
  };
  return {
    connected: true,
    account: {
      id: '9753489156',
      currencyCode: 'CAD',
      timeZone: 'America/Toronto',
      ...(accountOverride || {}),
    },
    campaignFound: true,
    campaign: camp,
    spend: freshSpend(spendOverride || {}),
    ...rest,
  };
}

function buildFinance(opts = {}) {
  return computeLiveFinance({
    netUsd: opts.netUsd ?? 0,
    usdCadRate: opts.usdCadRate ?? 1.4,
    sharedGoogleEffectiveUsd: opts.sharedGoogleEffectiveUsd ?? 0,
    accounting: opts.accounting ?? {},
    liveSpend: opts.liveSpend === undefined ? freshSpend() : opts.liveSpend,
    liveConnected: opts.liveConnected !== false,
    dayKey: DAY,
    ownerManualPause: opts.ownerManualPause === true,
    nowMs: NOW,
  });
}

function decide(financeSnapshot, live, extra = {}) {
  return decideGoogleAdsControl({
    finance: financeSnapshot.finance,
    live,
    accounting: extra.accounting || {},
    ownerManualPause: extra.ownerManualPause === true,
    approvedMaxDailyBudgetCad: extra.approvedMaxDailyBudgetCad,
    maxReportingLagHours: extra.maxReportingLagHours,
    nowMs: NOW,
  });
}

function mockClient({ campaign, readback, fail = {} }) {
  const calls = [];
  const state = { ...campaign };
  return {
    calls,
    async mutateCampaignStatus(config, resourceName, status) {
      calls.push({ method: 'mutateCampaignStatus', resourceName, status });
      if (fail.status) throw new Error('status mutation failed');
      state.status = status;
      return { results: [{}] };
    },
    async mutateCampaignBudget(config, budgetResourceName, amountCad) {
      calls.push({ method: 'mutateCampaignBudget', budgetResourceName, amountCad });
      if (fail.budget) throw new Error('budget mutation failed');
      state.budgetAmountCad = amountCad;
      return { results: [{}] };
    },
    async readCampaignState() {
      calls.push({ method: 'readCampaignState' });
      return { found: true, campaign: readback ? readback() : { ...state } };
    },
  };
}

const config = { configured: true, customerId: '9753489156' };

test('zero revenue => paused, CA$0 allowance, pause action', () => {
  const snap = buildFinance({ netUsd: 0, sharedGoogleEffectiveUsd: 0 });
  const live = liveState();
  const d = decide(snap, live);
  assert.equal(d.effectiveAllowanceCad, 0);
  assert.equal(d.desiredCampaignStatus, 'PAUSED');
  assert.equal(d.pauseReason, 'zero_available_funding');
  assert.equal(d.protectionStatus, 'PAUSED_BY_PROTECTION');
  assert.ok(d.actions.some((a) => a.type === 'set_status' && a.status === 'PAUSED'));
});

test('positive revenue independently capped by shared guardrail googleEffective (no second 20%)', () => {
  const snap = buildFinance({ netUsd: 500, sharedGoogleEffectiveUsd: 0 });
  assert.equal(snap.finance.rawRevenueFundingCad, 140);
  assert.equal(snap.finance.revenueFundingCad, 0); // shared googleEffective=0 caps it
  assert.equal(snap.finance.paused, true);
  const withShared = buildFinance({ netUsd: 500, sharedGoogleEffectiveUsd: 10 });
  assert.equal(withShared.finance.sharedGoogleEffectiveCad, 14);
  assert.equal(withShared.finance.revenueFundingCad, 14);
  assert.equal(withShared.finance.paused, false);
  assert.equal(withShared.finance.effectiveDailyBudgetCad, 2);
});

test('revenue increase => resume within approved CA$2 cap, budget then status action', () => {
  const snap = buildFinance({ netUsd: 500, sharedGoogleEffectiveUsd: 10 });
  const live = liveState({ campaign: { status: 'PAUSED', budgetAmountCad: 1 } });
  const d = decide(snap, live);
  assert.equal(d.desiredCampaignStatus, 'ENABLED');
  assert.equal(d.effectiveAllowanceCad, 2);
  assert.deepEqual(
    d.actions.map((a) => a.type),
    ['set_budget', 'set_status']
  );
  assert.equal(d.actions[0].amountCad, 2);
  assert.equal(d.actions[1].status, 'ENABLED');
});

test('refund / chargeback negative revenue => paused', () => {
  const snap = buildFinance({ netUsd: -50, sharedGoogleEffectiveUsd: 10 });
  const d = decide(snap, liveState());
  assert.equal(d.desiredCampaignStatus, 'PAUSED');
  assert.equal(d.effectiveAllowanceCad, 0);
});

test('promo credit: verified available counts; expired/unverified/pending excluded', () => {
  const active = buildFinance({
    netUsd: 0,
    sharedGoogleEffectiveUsd: 0,
    accounting: {
      promoCredit: {
        verified: true,
        status: 'available',
        currency: 'CAD',
        remainingAmount: 100,
        expiresAt: '2027-01-01T00:00:00Z',
      },
    },
  });
  assert.equal(active.finance.promoCreditAvailableCad, 100);
  assert.equal(active.finance.paused, false);
  assert.equal(
    decide(active, liveState({ campaign: { status: 'PAUSED', budgetAmountCad: 2 } }))
      .desiredCampaignStatus,
    'ENABLED'
  );

  const expired = buildFinance({
    netUsd: 0,
    accounting: {
      promoCredit: {
        verified: true,
        status: 'available',
        remainingAmount: 100,
        expiresAt: '2026-01-01T00:00:00Z',
      },
    },
  });
  assert.equal(expired.finance.promoCreditAvailableCad, 0);
  assert.equal(expired.finance.paused, true);
  assert.equal(expired.finance.promoCredit.status, 'expired');

  const pending = buildFinance({
    netUsd: 0,
    accounting: { promoCredit: { verified: false, status: 'pending', remainingAmount: 500 } },
  });
  assert.equal(pending.finance.promoCreditAvailableCad, 0);
  assert.equal(pending.finance.paused, true);
});

test('FX conversion failure with revenue pauses safely', () => {
  const snap = buildFinance({ netUsd: 100, usdCadRate: 0, sharedGoogleEffectiveUsd: 10 });
  assert.equal(snap.finance.fxError, 'usd_cad_rate_unavailable');
  assert.equal(snap.finance.paused, true);
  const d = decide(snap, liveState());
  assert.equal(d.desiredCampaignStatus, 'PAUSED');
  assert.equal(d.pauseReason, 'usd_cad_rate_unavailable');
});

test('Google Ads API disconnection => UNVERIFIED fail-closed, no mutations', () => {
  const snap = buildFinance({ netUsd: 500, sharedGoogleEffectiveUsd: 10 });
  const d = decide(snap, { connected: false, error: 'Google Ads API HTTP 503' });
  assert.equal(d.canControl, false);
  assert.equal(d.protectionStatus, 'UNVERIFIED');
  assert.equal(d.failClosed, true);
  assert.equal(d.actions.length, 0);
  assert.equal(d.effectiveAllowanceCad, 0);
});

test('delayed expenditure reporting adds CA$2 reserve; stale report fail-closes', () => {
  const promo = 100;
  const withDelay = buildFinance({
    netUsd: 0,
    accounting: {
      promoCredit: { verified: true, status: 'available', currency: 'CAD', remainingAmount: promo },
    },
    liveSpend: freshSpend({ todayReported: false, todayCad: null, staleHours: 12 }),
  });
  assert.equal(withDelay.unreportedReserveCad, 2);
  assert.equal(withDelay.finance.outstandingLiabilitiesCad, 2);
  const d = decide(
    withDelay,
    liveState({ spend: { todayReported: false, todayCad: null, staleHours: 12 } })
  );
  assert.ok(d.warnings.includes('today_spend_reporting_delayed'));
  assert.equal(d.desiredCampaignStatus, 'ENABLED');

  const stale = buildFinance({
    netUsd: 0,
    accounting: {
      promoCredit: { verified: true, status: 'available', currency: 'CAD', remainingAmount: promo },
    },
    liveSpend: freshSpend({ todayReported: false, staleHours: 100, dataComplete: false }),
  });
  const ds = decide(
    stale,
    liveState({ spend: { todayReported: false, staleHours: 100, dataComplete: false } })
  );
  assert.equal(ds.failClosed, true);
  assert.equal(ds.pauseReason, 'stale_spend_report');
  assert.ok(ds.actions.some((a) => a.type === 'set_status' && a.status === 'PAUSED'));
});

test('monthly budget exhaustion pauses; monthly remaining shrinks daily allowance', () => {
  const near = buildFinance({
    netUsd: 500,
    sharedGoogleEffectiveUsd: 10,
    accounting: {
      monthSpendCad: 60,
      promoCredit: {
        verified: true,
        status: 'available',
        currency: 'CAD',
        remainingAmount: 500,
        expiresAt: '2027-01-01T00:00:00Z',
      },
    },
    liveSpend: freshSpend({ monthCad: 60 }),
  });
  assert.equal(near.finance.monthlyRemainingCad, 1);
  assert.equal(near.finance.effectiveDailyBudgetCad, 1);
  assert.equal(near.finance.paused, false);
});

test('monthly ceiling enforcement via live month spend', () => {
  const atCap = buildFinance({
    netUsd: 500,
    sharedGoogleEffectiveUsd: 10,
    accounting: { monthSpendCad: 61 },
    liveSpend: freshSpend({ monthCad: 61 }),
  });
  assert.equal(atCap.finance.paused, true);
  assert.equal(atCap.finance.pauseReason, 'monthly_ceiling_reached');
  const d = decide(atCap, liveState());
  assert.equal(d.desiredCampaignStatus, 'PAUSED');
});

test('unauthorized budget above CA$2 is reduced; never increases above cap', () => {
  const snapZero = buildFinance({ netUsd: 0 });
  const live5 = liveState({ campaign: { status: 'ENABLED', budgetAmountCad: 5 } });
  const d = decide(snapZero, live5, { approvedMaxDailyBudgetCad: 50 });
  assert.equal(d.approvedMaxDailyBudgetCad, 2);
  assert.ok(d.warnings.includes('requested_cap_above_approved_CA$2_capped'));
  assert.ok(d.warnings.includes('live_budget_above_approved_cap'));
  const statusIdx = d.actions.findIndex((a) => a.type === 'set_status');
  const budgetAction = d.actions.find((a) => a.type === 'set_budget');
  assert.ok(statusIdx >= 0 && budgetAction);
  assert.equal(budgetAction.amountCad, APPROVED_MAX_DAILY_BUDGET_CAD);
  assert.ok(d.actions.every((a) => a.type !== 'set_budget' || a.amountCad <= 2));
});

test('automatic pause executes mutation and verifies readback', async () => {
  const snap = buildFinance({ netUsd: 0 });
  const live = liveState();
  const d = decide(snap, live);
  const client = mockClient({ campaign: { ...live.campaign } });
  const ex = await executeControlPlan({
    decision: d,
    liveCampaign: live.campaign,
    config,
    client,
    nowMs: NOW,
  });
  assert.equal(ex.readbackVerified, true);
  assert.equal(ex.readback.status, 'PAUSED');
  assert.equal(ex.executed[0].type, 'set_status');
});

test('automatic resume executes budget then enable and verifies readback', async () => {
  const snap = buildFinance({ netUsd: 500, sharedGoogleEffectiveUsd: 10 });
  const live = liveState({ campaign: { status: 'PAUSED', budgetAmountCad: 1 } });
  const d = decide(snap, live);
  const client = mockClient({ campaign: { ...live.campaign } });
  const ex = await executeControlPlan({
    decision: d,
    liveCampaign: live.campaign,
    config,
    client,
    nowMs: NOW,
  });
  assert.equal(ex.readbackVerified, true);
  assert.equal(ex.readback.status, 'ENABLED');
  assert.equal(ex.readback.budgetAmountCad, 2);
  assert.deepEqual(
    client.calls.map((c) => c.method),
    ['mutateCampaignBudget', 'mutateCampaignStatus', 'readCampaignState']
  );
});

test('manual emergency pause blocks auto-resume even with funding', () => {
  const snap = buildFinance({ netUsd: 500, sharedGoogleEffectiveUsd: 10, ownerManualPause: true });
  const d = decide(snap, liveState({ campaign: { status: 'PAUSED' } }), { ownerManualPause: true });
  assert.equal(d.ownerManualPause, true);
  assert.equal(d.protectionStatus, 'OWNER_PAUSED');
  assert.equal(d.pauseReason, 'owner_manual_pause');
  assert.equal(d.desiredCampaignStatus, 'PAUSED');
  assert.equal(d.actions.length, 0);
  const liveEnabled = decide(snap, liveState(), { ownerManualPause: true });
  assert.ok(liveEnabled.actions.some((a) => a.type === 'set_status' && a.status === 'PAUSED'));
});

test('global SETUP_SAFETY_HOLD forces pause and zero allowance even with funded verified data', () => {
  const snap = buildFinance({ netUsd: 500, sharedGoogleEffectiveUsd: 10 });
  const d = decideGoogleAdsControl({
    finance: { ...snap.finance, paused: false },
    live: liveState(),
    accounting: {},
    globalSafetyHold: true,
    safetyHoldType: 'SETUP_SAFETY_HOLD',
    nowMs: NOW,
  });
  assert.equal(d.paused, true);
  assert.equal(d.effectiveAllowanceCad, 0);
  assert.equal(d.desiredCampaignStatus, 'PAUSED');
  assert.equal(d.pauseReason, 'SETUP_SAFETY_HOLD');
  assert.equal(d.protectionStatus, 'SAFETY_HOLD');
  assert.ok(d.actions.some((a) => a.type === 'set_status' && a.status === 'PAUSED'));
  assert.ok(d.actions.every((a) => !(a.type === 'set_status' && a.status === 'ENABLED')));
});

test('readback mismatch fails verification and blocks CONNECTED_AND_VERIFIED', async () => {
  const snap = buildFinance({ netUsd: 0 });
  const live = liveState();
  const d = decide(snap, live);
  const staleCampaign = { ...live.campaign, status: 'ENABLED' };
  const client = mockClient({ campaign: { ...live.campaign }, readback: () => staleCampaign });
  const ex = await executeControlPlan({
    decision: d,
    liveCampaign: live.campaign,
    config,
    client,
    nowMs: NOW,
  });
  assert.equal(ex.readbackVerified, false);
  assert.ok(ex.errors.some((e) => e.includes('readback_mismatch')));
  const state = buildLiveState({
    config,
    live,
    financeSnapshot: snap,
    decision: { ...d, protectionStatus: 'FAIL_CLOSED' },
    execution: ex,
    nowMs: NOW,
  });
  assert.notEqual(state.connectionStatus, 'CONNECTED_AND_VERIFIED');
  assert.equal(state.readbackVerified, false);
});

test('failed budget update blocks enable action (fail-closed)', async () => {
  const snap = buildFinance({ netUsd: 500, sharedGoogleEffectiveUsd: 10 });
  const live = liveState({ campaign: { status: 'PAUSED', budgetAmountCad: 1 } });
  const d = decide(snap, live);
  const client = mockClient({ campaign: { ...live.campaign }, fail: { budget: true } });
  const ex = await executeControlPlan({
    decision: d,
    liveCampaign: live.campaign,
    config,
    client,
    nowMs: NOW,
  });
  assert.equal(ex.readbackVerified, false);
  assert.equal(client.calls.filter((c) => c.method === 'mutateCampaignStatus').length, 0);
  assert.ok(ex.errors.some((e) => e.includes('budget mutation failed')));
});

test('duplicate execution prevention: live already matches => no API mutations', async () => {
  const snap = buildFinance({ netUsd: 500, sharedGoogleEffectiveUsd: 10 });
  const live = liveState({ campaign: { status: 'ENABLED', budgetAmountCad: 2 } });
  const d = decide(snap, live);
  assert.equal(d.actions.length, 0);
  const client = mockClient({ campaign: { ...live.campaign } });
  const ex = await executeControlPlan({
    decision: d,
    liveCampaign: live.campaign,
    config,
    client,
    nowMs: NOW,
  });
  assert.equal(ex.readbackVerified, true);
  assert.deepEqual(
    client.calls.map((c) => c.method),
    ['readCampaignState']
  );
});

test('concurrent execution lock helper', () => {
  assert.equal(isLockActive({ lockUntil: new Date(NOW + 60000).toISOString() }, NOW), true);
  assert.equal(isLockActive({ lockUntil: new Date(NOW - 1).toISOString() }, NOW), false);
  assert.equal(isLockActive({}, NOW), false);
  assert.equal(isLockActive(null, NOW), false);
});

test('personal payment is recorded separately, never added to funding or marked owner-funded', () => {
  const snap = buildFinance({ netUsd: 0, accounting: { personalPaymentCad: 30 } });
  assert.equal(snap.finance.paused, true);
  assert.equal(snap.finance.totalFundingCad, 0);
  const decision = decide(snap, liveState());
  const state = buildLiveState({
    config,
    live: liveState(),
    financeSnapshot: snap,
    decision,
    execution: {
      executed: [],
      errors: [],
      readback: liveState().campaign,
      readbackVerified: false,
    },
    accounting: { personalPaymentCad: 30 },
    nowMs: NOW,
  });
  assert.equal(state.finance.personalPaymentRecordedCad, 30);
  assert.equal(state.finance.personalPaymentIsBusinessRevenue, false);
  assert.equal(state.finance.ownerFundedMode, false);
});

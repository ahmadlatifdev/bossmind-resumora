'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_META_API_VERSION,
  getMetaAdsConfig,
  readAccountSnapshot,
  readMinimumBudgets,
  readCampaignState,
  readCampaignSpend,
  readTokenMetadata,
  evaluateMetaTokenHealth,
  mutateCampaignStatus,
  mutateCampaignBudget,
} = require('../lib/metaAdsClient');
const {
  decideMetaAdsControl,
  executeMetaControlPlan,
  applyMetaAdsControl,
} = require('../lib/metaAdsController');

const ENV = {
  META_ADS_ACCESS_TOKEN: 'meta-token-test-secret',
  META_AD_ACCOUNT_ID: '1234567890',
  META_PIXEL_ID: '987654321012345',
};

function ok(obj) {
  return { ok: true, status: 200, json: async () => obj };
}

function mockFetch(handlers = {}) {
  return async (url, opts = {}) => {
    const u = new URL(url);
    if (handlers.match) {
      for (const [needle, fn] of handlers.match) {
        if (String(url).includes(needle)) return fn(url, opts, u);
      }
    }
    return ok({ data: [] });
  };
}

test('Meta config requires token and ad account; defaults to Graph/Marketing API v27.0', () => {
  const missing = getMetaAdsConfig({});
  assert.equal(missing.configured, false);
  assert.equal(missing.missing.length, 2);
  const good = getMetaAdsConfig(ENV);
  assert.equal(good.configured, true);
  assert.equal(good.adAccountId, '1234567890');
  assert.equal(good.adAccountPath, 'act_1234567890');
  assert.equal(good.apiVersion, 'v27.0');
  assert.equal(DEFAULT_META_API_VERSION, 'v27.0');
  assert.equal(good.pixelId, '987654321012345');
});

test('read-only account, minimum budgets, campaign and account-timezone spend', async () => {
  const config = getMetaAdsConfig(ENV);
  const calls = [];
  const fetchImpl = mockFetch({
    match: [
      [
        'minimum_budgets',
        () =>
          ok({
            data: [
              {
                currency: 'CAD',
                min_daily_budget_imp: 500,
                min_daily_budget_high_freq: 500,
                min_daily_budget_low_freq: 5000,
              },
            ],
          }),
      ],
      [
        '/campaigns',
        () =>
          ok({
            data: [
              {
                id: 'cmp_1',
                name: 'Resumora_Launch_Meta_Conversions',
                status: 'PAUSED',
                effective_status: 'PAUSED',
                objective: 'OUTCOME_SALES',
                daily_budget: '500',
                lifetime_budget: '1000',
                budget_remaining: '750',
              },
              { id: 'cmp_2', name: 'Other', status: 'PAUSED' },
            ],
          }),
      ],
      [
        '/insights',
        () =>
          ok({
            data: [
              {
                date_start: '2026-12-20',
                date_stop: '2026-12-20',
                spend: '2.50',
                account_currency: 'CAD',
              },
              {
                date_start: '2026-12-21',
                date_stop: '2026-12-21',
                spend: '1.25',
                account_currency: 'CAD',
              },
            ],
          }),
      ],
      [
        'act_1234567890',
        (url, opts) => {
          calls.push({ url, opts });
          return ok({
            id: 'act_1234567890',
            account_id: '1234567890',
            name: 'Resumora',
            account_status: 1,
            currency: 'CAD',
            timezone_name: 'America/Toronto',
            timezone_id: 75,
            min_daily_budget: 500,
            spend_cap: 1000,
            amount_spent: 250,
            balance: 0,
            is_prepay_account: true,
            tax_id_status: 1,
          });
        },
      ],
    ],
  });
  const account = await readAccountSnapshot(config, fetchImpl);
  assert.equal(account.accountStatus, 1);
  assert.equal(account.currency, 'CAD');
  assert.equal(account.timeZone, 'America/Toronto');
  assert.equal(account.minDailyBudget, 5);
  assert.equal(account.spendCap, 10);
  assert.equal(account.isPrepayAccount, true);
  assert.equal(JSON.stringify(account).includes('meta-token-test-secret'), false);
  assert.ok(calls[0].url.startsWith('https://graph.facebook.com/v27.0/act_1234567890?'));
  assert.equal(calls[0].url.includes('meta-token-test-secret'), true); // request URL only; never logged/returned

  const budgets = await readMinimumBudgets(config, fetchImpl);
  assert.equal(budgets.length, 1);
  assert.equal(budgets[0].currency, 'CAD');
  assert.equal(budgets[0].minDailyBudgetHighFreq, 5);

  const state = await readCampaignState(config, {}, fetchImpl);
  assert.equal(state.found, true);
  assert.equal(state.campaign.name, 'Resumora_Launch_Meta_Conversions');
  assert.equal(state.campaign.dailyBudget, 5);
  assert.equal(state.campaign.lifetimeBudget, 10);
  assert.equal(state.matches, 1);

  const spend = await readCampaignSpend(
    config,
    {
      campaignId: 'cmp_1',
      nowMs: Date.parse('2026-12-22T02:00:00Z'),
      timeZone: 'America/Toronto',
    },
    fetchImpl
  );
  assert.equal(spend.todayKey, '2026-12-21');
  assert.equal(spend.todayReported, true);
  assert.equal(spend.todaySpend, 1.25);
  assert.equal(spend.monthSpend, 3.75);
  assert.equal(spend.timeZone, 'America/Toronto');
  assert.equal(spend.dataComplete, true);
});

test('Meta API errors do not leak tokens', async () => {
  const config = getMetaAdsConfig(ENV);
  const fetchImpl = async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: { message: 'Invalid token meta-token-test-secret' } }),
  });
  await assert.rejects(() => readAccountSnapshot(config, fetchImpl), /Meta Ads API HTTP 400/);
  try {
    await readCampaignState(config, {}, fetchImpl);
  } catch (err) {
    assert.equal(String(err.message).includes('meta-token-test-secret'), false);
  }
});

test('Meta mutations use PAUSED/ACTIVE status and minor-unit budgets', async () => {
  const config = getMetaAdsConfig(ENV);
  const posts = [];
  const fetchImpl = async (url, opts = {}) => {
    posts.push({ url, opts });
    return ok({ success: true });
  };
  await mutateCampaignStatus(config, 'cmp_1', 'PAUSED', { fetchImpl });
  await mutateCampaignBudget(
    config,
    'cmp_1',
    { lifetimeBudget: 10, endTime: '2026-12-23T15:00:00Z' },
    { fetchImpl }
  );
  assert.ok(posts[0].url.endsWith('/cmp_1'));
  assert.ok(String(posts[0].opts.body).includes('status=PAUSED'));
  assert.ok(String(posts[1].opts.body).includes('lifetime_budget=1000'));
});

test('token metadata and credential expiration monitoring detect valid, expiring, expired, invalid tokens', async () => {
  const config = getMetaAdsConfig({ ...ENV, META_APP_ID: 'app-1', META_APP_SECRET: 'secret-1' });
  const now = Date.parse('2026-12-22T15:00:00Z');
  const expiresAt = Math.floor((now + 45 * 86400000) / 1000);
  const fetchImpl = async (url, opts = {}) => {
    assert.ok(String(url).includes('/debug_token'));
    assert.equal(opts.headers.Authorization, 'Bearer app-1|secret-1');
    return ok({
      data: {
        is_valid: true,
        app_id: 'app-1',
        type: 'SYSTEM_USER',
        application: 'Resumora',
        expires_at: expiresAt,
        scopes: ['ads_read', 'ads_management'],
      },
    });
  };
  const metadata = await readTokenMetadata(config, { fetchImpl });
  assert.equal(metadata.is_valid, true);
  assert.equal(metadata.scopes.includes('ads_management'), true);
  assert.equal(JSON.stringify(metadata).includes('meta-token-test-secret'), false);
  assert.equal(evaluateMetaTokenHealth(metadata, { nowMs: now }).status, 'VALID');
  assert.equal(
    evaluateMetaTokenHealth(
      { ...metadata, expires_at: Math.floor((now + 10 * 86400000) / 1000) },
      { nowMs: now }
    ).status,
    'EXPIRING_SOON'
  );
  assert.equal(
    evaluateMetaTokenHealth(
      { ...metadata, expires_at: Math.floor((now + 2 * 86400000) / 1000) },
      { nowMs: now }
    ).status,
    'CRITICAL'
  );
  assert.equal(
    evaluateMetaTokenHealth(
      { ...metadata, expires_at: Math.floor((now - 1000) / 1000) },
      { nowMs: now }
    ).status,
    'EXPIRED'
  );
  assert.equal(
    evaluateMetaTokenHealth({ ...metadata, is_valid: false }, { nowMs: now }).status,
    'INVALID'
  );
  assert.equal(evaluateMetaTokenHealth(null, { nowMs: now }).status, 'UNVERIFIED');
  assert.equal(
    evaluateMetaTokenHealth({ ...metadata, expires_at: 0 }, { nowMs: now }).status,
    'VALID'
  );
});

test('Meta controller fail-closes to pause when spend is stale/missing; executes pause + readback', async () => {
  const config = getMetaAdsConfig(ENV);
  const live = {
    connected: true,
    account: { id: 'act_1', currency: 'CAD', timeZone: 'America/Toronto' },
    campaignFound: true,
    campaign: {
      id: 'cmp_1',
      name: 'Resumora_Launch_Meta_Conversions',
      status: 'ACTIVE',
      dailyBudget: 5,
      lifetimeBudget: null,
    },
    spend: {
      latestReportDate: '2026-12-15',
      staleHours: 100,
      dataComplete: false,
      todayReported: false,
    },
  };
  const decision = decideMetaAdsControl({
    live,
    operationDecision: { desiredStatus: 'ACTIVE', reasons: [], fundingSource: 'NET20' },
  });
  assert.equal(decision.failClosed, true);
  assert.equal(decision.desiredStatus, 'PAUSED');
  assert.ok(decision.actions.some((a) => a.type === 'set_status' && a.status === 'PAUSED'));

  const calls = [];
  const state = { ...live.campaign, status: 'ACTIVE' };
  const client = {
    async mutateCampaignStatus(_c, _id, status) {
      calls.push(`status:${status}`);
      state.status = status;
      return {};
    },
    async mutateCampaignBudget(_c, _id, body) {
      calls.push(`budget:${JSON.stringify(body)}`);
      return {};
    },
    async readCampaignState() {
      calls.push('readback');
      return { found: true, campaign: { ...state } };
    },
  };
  const execution = await executeMetaControlPlan({
    live,
    decision,
    config,
    client,
    nowMs: Date.parse('2026-12-21T15:00:00Z'),
  });
  assert.equal(execution.readbackVerified, true);
  assert.equal(execution.readback.status, 'PAUSED');
  assert.deepEqual(calls, ['status:PAUSED', 'readback']);
});

test('Meta controller activates approved startup campaign with budget-first ordering only when operation allows', async () => {
  const config = getMetaAdsConfig(ENV);
  const live = {
    connected: true,
    account: { id: 'act_1', currency: 'CAD', timeZone: 'America/Toronto' },
    campaignFound: true,
    campaign: {
      id: 'cmp_1',
      name: 'Resumora_Launch_Meta_Conversions',
      status: 'PAUSED',
      dailyBudget: null,
      lifetimeBudget: null,
    },
    spend: {
      latestReportDate: '2026-12-21',
      staleHours: 1,
      dataComplete: true,
      todayReported: true,
    },
  };
  const decision = decideMetaAdsControl({
    live,
    operationDecision: {
      desiredStatus: 'ACTIVE',
      reasons: ['ALL_SAFETY_CHECKS_PASSED'],
      fundingSource: 'STARTUP',
    },
    budgetTarget: {
      type: 'lifetime',
      amount: 10,
      currency: 'CAD',
      endTime: '2026-12-23T15:00:00Z',
    },
  });
  assert.deepEqual(
    decision.actions.map((a) => a.type),
    ['set_budget', 'set_status']
  );
  assert.equal(decision.actions[1].status, 'ACTIVE');

  const calls = [];
  const state = { ...live.campaign };
  const client = {
    async mutateCampaignStatus(_c, _id, status) {
      calls.push(`status:${status}`);
      state.status = status;
      return {};
    },
    async mutateCampaignBudget(_c, _id, body) {
      calls.push(`budget:${body.lifetimeBudget}`);
      state.lifetimeBudget = body.lifetimeBudget;
      return {};
    },
    async readCampaignState() {
      calls.push('readback');
      return { found: true, campaign: { ...state } };
    },
  };
  const execution = await executeMetaControlPlan({
    live,
    decision,
    config,
    client,
    nowMs: Date.parse('2026-12-21T15:00:00Z'),
  });
  assert.equal(execution.readbackVerified, true);
  assert.equal(execution.readback.status, 'ACTIVE');
  assert.deepEqual(calls, ['budget:10', 'status:ACTIVE', 'readback']);
});

test('Meta controller reports NOT_CONFIGURED with no credentials and never fabricates live status', async () => {
  const result = await applyMetaAdsControl({
    db: null,
    live: null,
    operationDecision: {
      desiredStatus: 'PAUSED',
      reasons: ['SETUP_SAFETY_HOLD'],
      fundingSource: 'NONE',
    },
    env: {},
    persist: false,
  });
  assert.equal(result.state.connectionStatus, 'NOT_CONFIGURED');
  assert.equal(result.state.connectionVerified, false);
  assert.equal(result.state.protectionStatus, 'UNVERIFIED');
  assert.equal(result.state.campaign, null);
  assert.equal(result.state.ownerConfirmedPaused, false);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_API_VERSION,
  getGoogleAdsConfig,
  _resetTokenCacheForTests,
  readAccountInfo,
  readCampaignState,
  readCampaignSpend,
  readConversionActions,
  readBillingInfo,
  listAccessibleCustomers,
  mutateCampaignStatus,
  mutateCampaignBudget,
  dateKeyInTimeZone,
} = require('../lib/googleAdsClient');

const ENV = {
  GOOGLE_ADS_CLIENT_ID: 'client-id-test',
  GOOGLE_ADS_CLIENT_SECRET: 'client-secret-test',
  GOOGLE_ADS_REFRESH_TOKEN: 'refresh-token-test',
  GOOGLE_ADS_CUSTOMER_ID: '9753489156',
};

function ok(obj) {
  return { ok: true, status: 200, json: async () => obj };
}

function mockFetch(handlers) {
  return async (url, opts = {}) => {
    const u = new URL(url);
    if (u.hostname === 'oauth2.googleapis.com') {
      return handlers.token
        ? handlers.token(url, opts)
        : ok({ access_token: 'fake-access', expires_in: 3600 });
    }
    if (String(url).includes('customers:listAccessibleCustomers')) {
      return handlers.listCustomers
        ? handlers.listCustomers(url, opts)
        : ok({ resourceNames: ['customers/9753489156'] });
    }
    const body = opts.body ? JSON.parse(opts.body) : {};
    for (const [needle, fn] of handlers.api || []) {
      if (String(url).includes(needle)) return fn(url, opts, body);
    }
    throw new Error(`Unhandled fetch ${url}`);
  };
}

test('config uses API v26 OAuth without developer token; validates customer ID', () => {
  const missing = getGoogleAdsConfig({});
  assert.equal(missing.configured, false);
  assert.equal(missing.missing.length, 3);
  assert.equal(missing.missing.includes('GOOGLE_ADS_DEVELOPER_TOKEN'), false);
  assert.equal(missing.developerTokenRequired, false);
  const bad = getGoogleAdsConfig({ ...ENV, GOOGLE_ADS_CUSTOMER_ID: '1234567890' });
  assert.equal(bad.configured, false);
  assert.equal(bad.customerIdValid, false);
  const good = getGoogleAdsConfig({
    ...ENV,
    GOOGLE_ADS_DEVELOPER_TOKEN: 'legacy-token-must-be-ignored',
  });
  assert.equal(good.configured, true);
  assert.equal(good.customerId, '9753489156');
  assert.equal(good.apiVersion, 'v26');
  assert.equal(DEFAULT_API_VERSION, 'v26');
  assert.equal(Object.prototype.hasOwnProperty.call(good, 'developerToken'), false);
  // Without GOOGLE_ADS_CUSTOMER_ID the authorized account ID is the safe default.
  const defaultCustomer = getGoogleAdsConfig({
    GOOGLE_ADS_CLIENT_ID: 'x',
    GOOGLE_ADS_CLIENT_SECRET: 'y',
    GOOGLE_ADS_REFRESH_TOKEN: 'z',
  });
  assert.equal(defaultCustomer.configured, true);
  assert.equal(defaultCustomer.customerId, '9753489156');
});

test('OAuth + v26 search reads account/campaign/spend and mutates without developer-token header', async () => {
  _resetTokenCacheForTests();
  const config = getGoogleAdsConfig(ENV);
  const calls = [];
  const fetchImpl = mockFetch({
    api: [
      [
        'googleAds:search',
        (url, opts, body) => {
          calls.push({ path: 'search', url, query: body.query, headers: opts.headers });
          if (body.query.includes('FROM customer')) {
            return ok({
              results: [
                {
                  customer: {
                    id: '9753489156',
                    descriptiveName: 'Resumora',
                    currencyCode: 'CAD',
                    timeZone: 'America/Toronto',
                  },
                },
              ],
            });
          }
          if (body.query.includes('metrics.cost_micros')) {
            return ok({
              results: [{ segments: { date: '2026-12-21' }, metrics: { costMicros: '500000' } }],
            });
          }
          return ok({
            results: [
              {
                campaign: {
                  id: '123',
                  name: 'Power Resume Builder',
                  status: 'ENABLED',
                  advertisingChannelType: 'SMART',
                  campaignBudget: 'customers/9753489156/campaignBudgets/456',
                },
                campaignBudget: { amountMicros: '2000000', currencyCode: 'CAD' },
              },
            ],
          });
        },
      ],
      [
        'campaigns:mutate',
        (url, opts, body) => {
          calls.push({ path: 'campaigns:mutate', url, body, headers: opts.headers });
          return ok({ results: [{}] });
        },
      ],
      [
        'campaignBudgets:mutate',
        (url, opts, body) => {
          calls.push({ path: 'campaignBudgets:mutate', url, body, headers: opts.headers });
          return ok({ results: [{}] });
        },
      ],
    ],
  });
  const account = await readAccountInfo(config, fetchImpl, 1000);
  assert.equal(account.currencyCode, 'CAD');
  assert.equal(account.timeZone, 'America/Toronto');
  const state = await readCampaignState(config, {}, fetchImpl, 1000);
  assert.equal(state.found, true);
  assert.equal(state.campaign.status, 'ENABLED');
  assert.equal(state.campaign.budgetAmountCad, 2);
  assert.equal(state.campaign.budgetResourceName, 'customers/9753489156/campaignBudgets/456');
  const spend = await readCampaignSpend(
    config,
    { nowMs: Date.parse('2026-12-21T12:00:00Z') },
    fetchImpl
  );
  assert.equal(spend.todayReported, true);
  assert.equal(spend.todayCad, 0.5);
  assert.equal(spend.monthCad, 0.5);
  assert.equal(spend.dataComplete, true);
  await mutateCampaignStatus(config, state.campaign.resourceName, 'PAUSED', {
    fetchImpl,
    nowMs: 1000,
  });
  await mutateCampaignBudget(config, state.campaign.budgetResourceName, 1.25, {
    fetchImpl,
    nowMs: 1000,
  });
  const statusCall = calls.find((c) => c.path === 'campaigns:mutate');
  assert.equal(statusCall.body.operations[0].update.status, 'PAUSED');
  const budgetCall = calls.find((c) => c.path === 'campaignBudgets:mutate');
  assert.equal(budgetCall.body.operations[0].update.amountMicros, '1250000');
  assert.ok(
    calls.some((c) => c.url.includes('googleads.googleapis.com/v26/customers/9753489156/'))
  );
  assert.ok(
    calls.every(
      (c) =>
        !Object.prototype.hasOwnProperty.call(c.headers || {}, 'developer-token') &&
        !JSON.stringify(c.headers || {}).includes('legacy-token')
    )
  );
});

test('spend uses advertising account time zone so today actual expenditure is included', async () => {
  const config = getGoogleAdsConfig(ENV);
  const queries = [];
  const fetchImpl = mockFetch({
    api: [
      [
        'googleAds:search',
        (url, opts, body) => {
          queries.push(body.query);
          return ok({
            results: [
              { segments: { date: '2026-12-20' }, metrics: { costMicros: '1500000' } },
              { segments: { date: '2026-12-21' }, metrics: { costMicros: '500000' } },
            ],
          });
        },
      ],
    ],
  });
  // 2026-12-22T02:00:00Z is still 2026-12-21 (21:00) in America/Toronto.
  const nowMs = Date.parse('2026-12-22T02:00:00Z');
  assert.equal(dateKeyInTimeZone(nowMs, 'America/Toronto'), '2026-12-21');
  const spend = await readCampaignSpend(config, { nowMs, timeZone: 'America/Toronto' }, fetchImpl);
  assert.equal(spend.timeZone, 'America/Toronto');
  assert.equal(spend.todayKey, '2026-12-21');
  assert.equal(queries[0].includes("BETWEEN '2026-11-22' AND '2026-12-21'"), true);
  assert.equal(spend.todayReported, true);
  assert.equal(spend.todayCad, 0.5);
  assert.equal(spend.monthCad, 2);
  assert.equal(spend.latestReportDate, '2026-12-21');
  assert.equal(spend.staleHours, 0);
  assert.equal(spend.dataComplete, true);
});

test('spend reader treats missing today as unreported (null) rather than zero', async () => {
  const config = getGoogleAdsConfig(ENV);
  const fetchImpl = mockFetch({
    api: [
      [
        'googleAds:search',
        () =>
          ok({
            results: [{ segments: { date: '2026-12-20' }, metrics: { costMicros: '1000000' } }],
          }),
      ],
    ],
  });
  // 07:00 in America/Toronto on 2026-12-21; yesterday's report ended 7h ago local.
  const spend = await readCampaignSpend(
    config,
    { nowMs: Date.parse('2026-12-21T12:00:00Z'), timeZone: 'America/Toronto' },
    fetchImpl
  );
  assert.equal(spend.todayReported, false);
  assert.equal(spend.todayCad, null);
  assert.equal(spend.todayKey, '2026-12-21');
  assert.equal(spend.latestReportDate, '2026-12-20');
  assert.equal(spend.staleHours >= 6 && spend.staleHours <= 8, true);
  assert.equal(spend.dataComplete, true);
});

test('read-only conversion actions, billing info and accessible customers helpers', async () => {
  const config = getGoogleAdsConfig(ENV);
  const fetchImpl = mockFetch({
    listCustomers: () => ok({ resourceNames: ['customers/9753489156'] }),
    api: [
      [
        'googleAds:search',
        (url, opts, body) => {
          if (body.query.includes('FROM conversion_action')) {
            return ok({
              results: [
                {
                  conversionAction: {
                    id: '77',
                    name: 'Resumora Purchase',
                    status: 'ENABLED',
                    type: 'WEBPAGE',
                    category: 'PURCHASE',
                  },
                },
              ],
            });
          }
          if (body.query.includes('FROM billing_setup')) {
            return ok({
              results: [
                { billingSetup: { id: '1', status: 'ACTIVE', paymentsAccount: 'payments/2' } },
              ],
            });
          }
          if (body.query.includes('FROM account_budget')) {
            return ok({
              results: [
                {
                  accountBudget: {
                    id: '3',
                    status: 'APPROVED',
                    approvedSpendingLimitMicros: '61000000',
                    amountServedMicros: '12000000',
                    pendingAmountServedMicros: '1000000',
                  },
                },
              ],
            });
          }
          return ok({ results: [] });
        },
      ],
    ],
  });
  const actions = await readConversionActions(config, { fetchImpl, nowMs: 1000 });
  assert.equal(actions.length, 1);
  assert.equal(actions[0].name, 'Resumora Purchase');
  assert.equal(actions[0].category, 'PURCHASE');
  const billing = await readBillingInfo(config, { fetchImpl, nowMs: 1000 });
  assert.equal(billing.accessible, true);
  assert.equal(billing.billingSetups.length, 1);
  assert.equal(billing.accountBudgets[0].amountServedCad, 12);
  assert.equal(billing.accountBudgets[0].pendingAmountServedCad, 1);
  const customers = await listAccessibleCustomers(config, { fetchImpl, nowMs: 1000 });
  assert.deepEqual(customers, ['customers/9753489156']);
});

test('billing info degrades to not accessible without breaking sync', async () => {
  const config = getGoogleAdsConfig(ENV);
  const fetchImpl = mockFetch({
    api: [
      [
        'googleAds:search',
        () => ({
          ok: false,
          status: 403,
          json: async () => ({ error: { message: 'PERMISSION_DENIED' } }),
        }),
      ],
    ],
  });
  const billing = await readBillingInfo(config, { fetchImpl, nowMs: 1000 });
  assert.equal(billing.accessible, false);
  assert.ok(billing.errors.length >= 1);
  assert.equal(String(billing.errors.join(' ')).includes('refresh-token-test'), false);
});

test('API errors sanitized and never include credentials', async () => {
  const config = getGoogleAdsConfig(ENV);
  const fetchImpl = async (url) => {
    if (String(url).includes('oauth2')) return ok({ access_token: 'fake', expires_in: 3600 });
    return {
      ok: false,
      status: 403,
      json: async () => ({ error: { message: 'PERMISSION_DENIED' } }),
    };
  };
  await assert.rejects(() => readAccountInfo(config, fetchImpl, 1000), /HTTP 403/);
  try {
    await readAccountInfo(config, fetchImpl, 1000);
  } catch (e) {
    assert.equal(String(e.message).includes('client-secret-test'), false);
    assert.equal(String(e.message).includes('refresh-token-test'), false);
  }
});

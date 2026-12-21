'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getGoogleAdsConfig,
  _resetTokenCacheForTests,
  readAccountInfo,
  readCampaignState,
  readCampaignSpend,
  mutateCampaignStatus,
  mutateCampaignBudget,
} = require('../lib/googleAdsClient');

const ENV = {
  GOOGLE_ADS_DEVELOPER_TOKEN: 'dev-token-test',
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
    const body = opts.body ? JSON.parse(opts.body) : {};
    for (const [needle, fn] of handlers.api || []) {
      if (String(url).includes(needle)) return fn(url, opts, body);
    }
    throw new Error(`Unhandled fetch ${url}`);
  };
}

test('config reports missing credentials safely and validates customer ID', () => {
  const missing = getGoogleAdsConfig({});
  assert.equal(missing.configured, false);
  assert.equal(missing.missing.length, 5);
  const bad = getGoogleAdsConfig({ ...ENV, GOOGLE_ADS_CUSTOMER_ID: '1234567890' });
  assert.equal(bad.configured, false);
  assert.equal(bad.customerIdValid, false);
  const good = getGoogleAdsConfig(ENV);
  assert.equal(good.configured, true);
  assert.equal(good.customerId, '9753489156');
  assert.equal(JSON.stringify(good).includes('dev-token-test'), true); // internal object only; never logged to response/logs
});

test('OAuth + search read account/campaign/spend and mutate status/budget with readback', async () => {
  _resetTokenCacheForTests();
  const config = getGoogleAdsConfig(ENV);
  const calls = [];
  const fetchImpl = mockFetch({
    api: [
      [
        'googleAds:search',
        (url, opts, body) => {
          calls.push({ path: 'search', query: body.query });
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
              results: [
                { segments: { date: '2026-12-20' }, metrics: { costMicros: '1500000' } },
                { segments: { date: '2026-12-21' }, metrics: { costMicros: '500000' } },
              ],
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
          calls.push({ path: 'campaigns:mutate', body });
          return ok({ results: [{}] });
        },
      ],
      [
        'campaignBudgets:mutate',
        (url, opts, body) => {
          calls.push({ path: 'campaignBudgets:mutate', body });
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
  assert.equal(spend.monthCad, 2);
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
  const spend = await readCampaignSpend(
    config,
    { nowMs: Date.parse('2026-12-21T12:00:00Z') },
    fetchImpl
  );
  assert.equal(spend.todayReported, false);
  assert.equal(spend.todayCad, null);
  assert.equal(spend.latestReportDate, '2026-12-20');
  assert.equal(spend.staleHours >= 12 && spend.staleHours <= 24, true);
  assert.equal(spend.dataComplete, true);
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
    assert.equal(String(e.message).includes('dev-token-test'), false);
    assert.equal(String(e.message).includes('refresh-token-test'), false);
  }
});

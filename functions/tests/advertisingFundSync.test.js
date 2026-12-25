'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

function makeFakeDb(initial = {}) {
  const store = new Map(Object.entries(initial));
  function makeQuery(name, filters = [], sorts = [], lim = null) {
    const api = {
      where(field, op, value) {
        return makeQuery(name, [...filters, { field, op, value }], sorts, lim);
      },
      orderBy(field, dir = 'asc') {
        return makeQuery(name, filters, [...sorts, { field, dir }], lim);
      },
      limit(n) {
        return makeQuery(name, filters, sorts, n);
      },
      async get() {
        let rows = [...store.entries()]
          .filter(([key]) => key.startsWith(`${name}/`))
          .map(([key, data]) => ({ id: key.slice(name.length + 1), data: () => data }));
        for (const f of filters) {
          rows = rows.filter((r) => {
            const v = r.data()[f.field];
            if (f.op === '<=') return v <= f.value;
            if (f.op === '==') return v === f.value;
            return true;
          });
        }
        for (const s of sorts) {
          rows.sort((a, b) => {
            const av = a.data()[s.field];
            const bv = b.data()[s.field];
            if (av === bv) return 0;
            return (av > bv ? 1 : -1) * (s.dir === 'desc' ? -1 : 1);
          });
        }
        if (lim !== null) rows = rows.slice(0, lim);
        return { docs: rows };
      },
    };
    return api;
  }
  return {
    store,
    collection(name) {
      return {
        doc(id) {
          const key = `${name}/${id}`;
          return {
            async get() {
              return { exists: store.has(key), data: () => store.get(key) };
            },
            async set(value, opts = {}) {
              store.set(key, opts.merge ? { ...(store.get(key) || {}), ...value } : { ...value });
              return {};
            },
          };
        },
        async add(value) {
          const id = `auto_${store.size + 1}`;
          store.set(`${name}/${id}`, value);
          return { id };
        },
        where(field, op, value) {
          return makeQuery(name, [{ field, op, value }]);
        },
        orderBy(field, dir) {
          return makeQuery(name, [], [{ field, dir }]);
        },
        limit(n) {
          return makeQuery(name, [], [], n);
        },
        get() {
          return makeQuery(name).get();
        },
      };
    },
  };
}

test('central sync reports startup funding, proposed allocation simulation, PFC readiness and platform metrics safely while hold active', async () => {
  const googleControllerPath = require.resolve('../lib/googleAdsController');
  const originalCache = require.cache[googleControllerPath];
  require.cache[googleControllerPath] = {
    id: googleControllerPath,
    filename: googleControllerPath,
    loaded: true,
    exports: {
      syncGoogleAdsProtection: async () => ({
        ok: true,
        state: { finance: { spendReliable: true } },
      }),
      safeError: (err) => String(err && err.message ? err.message : err),
    },
  };
  const fundPath = require.resolve('../lib/advertisingFund');
  delete require.cache[fundPath];
  const { syncCentralAdvertisingFund } = require('../lib/advertisingFund');

  const now = Date.parse('2026-12-21T15:00:00Z');
  const db = makeFakeDb({
    'ads_guardrails/global_safety_control': {
      active: true,
      safetyHold: 'SETUP_SAFETY_HOLD',
      holdType: 'SETUP_SAFETY_HOLD',
      globalEmergencyStop: false,
      platformStops: {},
      ownerConfirmedPausedPlatforms: ['google_ads'],
      platformPauseStatus: {
        google_ads: {
          status: 'OWNER_CONFIRMED_PAUSED',
          ownerConfirmedPaused: true,
          verifiedPaused: false,
        },
      },
    },
    'ads_guardrails/google_ads_live_state': {
      connectionStatus: 'NOT_CONFIGURED',
      protectionStatus: 'UNVERIFIED',
      campaign: null,
      ownerManualPause: true,
      ownerConfirmedPaused: true,
      finance: {
        usdCadRate: 1.4,
        googleAuthorizedDailyBudgetCad: 0,
        promoCreditAvailableCad: 0,
        promoCreditStatus: 'unverified',
        actualSpendTodayCad: null,
        actualSpendMonthCad: null,
        outstandingLiabilitiesCad: 0,
      },
    },
    'ads_guardrails/2026-12-21': {
      date: '2026-12-21',
      netUsd: 100,
      reportVerified: true,
      netByDate: { '2026-12-21': 100 },
      spendByChannel: { google: 0, meta: 0, linkedin: 0, tiktok: 0 },
      priorSixSpendUsd: 0,
      priorMonthSpendUsd: 0,
      credits: {},
      metrics: {},
    },
  });

  const result = await syncCentralAdvertisingFund({
    db,
    env: {},
    nowMs: now,
    trigger: 'test',
    resolveRuntimeSecrets: async (env, names) => ({
      env,
      resolved: [],
      missing: names,
    }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.fund.confirmedEligibleRevenueUsd, 100);
  assert.equal(result.fund.startupFundingIsBusinessRevenue, false);
  assert.equal(result.startupFunding.proposedMaxDepositCad, 10);
  assert.equal(result.startupFunding.availableCad, 0);
  assert.equal(result.startupFunding.ownerApproved, false);
  assert.equal(result.proposedAllocationSimulation.approved, false);
  assert.equal(
    result.proposedAllocationSimulation.atApprovedGlobalCeiling.effectiveAllocationUsd.meta,
    5
  );
  assert.equal(result.proposedAllocationSimulation.atApprovedGlobalCeiling.ceilingUnchanged, true);
  assert.equal(result.googleDisplayPfc.disabled, true);
  assert.equal(result.googleDisplayPfc.billingMode, 'PAY_FOR_CONVERSIONS');
  assert.equal(result.googleDisplayPfc.ordinaryTargetCpaSubstitutionAllowed, false);
  const meta = result.platforms.find((p) => p.id === 'meta_ads');
  assert.equal(meta.connectionStatus, 'NOT_CONFIGURED');
  assert.equal(meta.autoActivationStatus, 'BLOCKED:SETUP_SAFETY_HOLD');
  assert.equal(meta.startupFunding.proposedMaxDepositCad, 10);
  assert.equal(meta.availableAdvertisingBalanceUsd, 0);
  assert.equal(meta.availableAdvertisingBalanceCad, 0);
  assert.equal(meta.emergencyStop.globalEmergencyStop, false);
  assert.equal(meta.automatic20AllocationUsd, 7);
  assert.equal(meta.automatic20AllocationCad, 9.8);
  const centralDoc = db.store.get('ads_guardrails/central_ad_fund');
  assert.ok(centralDoc);
  assert.equal(centralDoc.safetyHold.active, true);
  assert.ok(centralDoc.metaCampaign);
  assert.equal(centralDoc.metaCampaign.campaignName, 'Resumora_Launch_Meta_Conversions');
  assert.equal(centralDoc.metaCampaign.status, 'PAUSED_PREPARED');
  assert.equal(centralDoc.metaCampaign.livePublish, false);
  assert.equal(centralDoc.metaEligibility.independentOfGoogleAdsOAuth, true);
  assert.equal(centralDoc.metaEligibility.googleAdsOAuthRequired, false);
  assert.ok(centralDoc.metaEligibility.blockers.includes('meta_ads_credentials_missing'));
  assert.ok(centralDoc.metaEligibility.blockers.includes('meta_capi_not_configured'));
  assert.equal(
    centralDoc.metaEligibility.blockers.some((b) => /google/i.test(b)),
    false
  );
  assert.ok(centralDoc.metaCampaign.platforms.includes('threads'));
  assert.ok(centralDoc.metaIntegrations);
  assert.equal(centralDoc.metaIntegrations.status, 'BLOCKED');
  assert.ok(centralDoc.metaIntegrations.blockers.includes('meta_ads_credentials_missing'));
  assert.ok(centralDoc.metaIntegrations.missingSecrets.includes('META_ADS_ACCESS_TOKEN'));
  assert.equal(meta.conversionVerified, false);
  assert.equal(centralDoc.metaSync.submission.error, null);
  assert.ok(db.store.has('ads_guardrails/meta_ads_live_state'));

  if (originalCache) require.cache[googleControllerPath] = originalCache;
  else delete require.cache[googleControllerPath];
  delete require.cache[fundPath];
});

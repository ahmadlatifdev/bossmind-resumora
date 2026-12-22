'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { submitPausedMetaCampaign } = require('../lib/metaAdsSubmission');
const { getMetaAdsConfig, discoverAdAccount, createCampaign } = require('../lib/metaAdsClient');

const CONFIG = {
  configured: true,
  adAccountId: '1234567890',
  adAccountPath: 'act_1234567890',
  apiVersion: 'v27.0',
};

test('paused submission blocked without Meta credentials and never activates', async () => {
  const result = await submitPausedMetaCampaign({ config: getMetaAdsConfig({}) });
  assert.equal(result.ok, false);
  assert.equal(result.submitted, false);
  assert.equal(result.blocked, 'meta_ads_credentials_missing');
  assert.equal(result.activeAllowed, false);
  assert.equal(result.requestedStatus, 'PAUSED');
});

test('paused submission is duplicate-safe and returns existing campaign paused status', async () => {
  let creates = 0;
  const client = {
    async readCampaignState() {
      return {
        found: true,
        campaign: {
          id: 'cmp_existing',
          name: 'Resumora_Launch_Meta_Conversions',
          status: 'PAUSED',
        },
      };
    },
    async createCampaign() {
      creates += 1;
      return { id: 'cmp_should_not_create' };
    },
  };
  const result = await submitPausedMetaCampaign({ config: CONFIG, client, allowCreate: true });
  assert.equal(result.ok, true);
  assert.equal(result.created, false);
  assert.equal(result.duplicatePrevented, true);
  assert.equal(result.campaignId, 'cmp_existing');
  assert.equal(result.pausedVerified, true);
  assert.equal(creates, 0);
});

test('paused submission dry-run never creates; allowCreate creates ONLY PAUSED and verifies readback', async () => {
  const dryClient = {
    async readCampaignState() {
      return { found: false, campaign: null };
    },
    async createCampaign() {
      throw new Error('should not create in dry run');
    },
  };
  const dry = await submitPausedMetaCampaign({ config: CONFIG, client: dryClient, dryRun: true });
  assert.equal(dry.ok, true);
  assert.equal(dry.wouldCreate, true);
  assert.equal(dry.payload.status, 'PAUSED');
  assert.equal(dry.payload.objective, 'OUTCOME_SALES');

  const createdPayloads = [];
  let campaign = null;
  const createClient = {
    async readCampaignState() {
      return { found: Boolean(campaign), campaign };
    },
    async createCampaign(_config, payload) {
      createdPayloads.push(payload);
      campaign = {
        id: 'cmp_new',
        name: payload.name,
        status: payload.status,
        objective: payload.objective,
      };
      return { id: 'cmp_new' };
    },
  };
  const unverified = await submitPausedMetaCampaign({
    config: CONFIG,
    client: createClient,
    allowCreate: true,
    accountVerified: false,
  });
  assert.equal(unverified.ok, false);
  assert.equal(unverified.blocked, 'meta_account_not_verified_for_submission');
  assert.equal(unverified.submitted, false);
  assert.equal(createdPayloads.length, 0);

  const live = await submitPausedMetaCampaign({
    config: CONFIG,
    client: createClient,
    allowCreate: true,
    accountVerified: true,
  });
  assert.equal(live.ok, true);
  assert.equal(live.created, true);
  assert.equal(live.campaignId, 'cmp_new');
  assert.equal(live.status, 'PAUSED');
  assert.equal(live.readbackVerified, true);
  assert.equal(createdPayloads.length, 1);
  assert.equal(createdPayloads[0].status, 'PAUSED');
  assert.equal(createdPayloads[0].name, 'Resumora_Launch_Meta_Conversions');
  assert.equal(createdPayloads[0].objective, 'OUTCOME_SALES');
});

test('Meta client discovery selects only a single active ad account; createCampaign rejects ACTIVE', async () => {
  const fetchImpl = async (url) => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: [
        {
          id: 'act_111',
          account_id: '111',
          name: 'A',
          account_status: 1,
          currency: 'CAD',
          timezone_name: 'America/Toronto',
          min_daily_budget: 500,
        },
      ],
      url,
    }),
  });
  const discovered = await discoverAdAccount({ accessToken: 'token-test', fetchImpl });
  assert.equal(discovered.accounts.length, 1);
  assert.equal(discovered.selectedAccountId, '111');
  assert.equal(discovered.ambiguous, false);

  const posts = [];
  const postFetch = async (url, opts) => {
    posts.push({ url, body: String(opts.body) });
    return { ok: true, status: 200, json: async () => ({ id: 'cmp_1' }) };
  };
  await assert.rejects(
    () =>
      createCampaign(
        CONFIG,
        { name: 'Resumora_Launch_Meta_Conversions', status: 'ACTIVE' },
        { fetchImpl: postFetch }
      ),
    /restricted to PAUSED/
  );
  assert.equal(posts.length, 0);
  await createCampaign(
    CONFIG,
    { name: 'Resumora_Launch_Meta_Conversions', objective: 'OUTCOME_SALES', status: 'PAUSED' },
    { fetchImpl: postFetch }
  );
  assert.equal(posts.length, 1);
  assert.ok(posts[0].url.includes('/act_1234567890/campaigns'));
  assert.ok(posts[0].body.includes('status=PAUSED'));
});

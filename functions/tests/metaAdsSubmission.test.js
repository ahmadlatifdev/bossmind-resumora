'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { submitPausedMetaCampaign, submitPausedMetaHierarchy } = require('../lib/metaAdsSubmission');
const metaAdsClient = require('../lib/metaAdsClient');
const { getMetaAdsConfig, discoverAdAccount, createCampaign } = metaAdsClient;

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

test('full Meta hierarchy is blocked until account/tracking/page/pixel verification exists', async () => {
  const missingTracking = await submitPausedMetaHierarchy({
    config: CONFIG,
    allowCreate: true,
    accountVerified: true,
    trackingVerified: false,
    pageId: '111222333',
    pixelId: '123456789012345',
  });
  assert.equal(missingTracking.ok, false);
  assert.equal(missingTracking.blocked, 'meta_tracking_not_verified_for_submission');
  const missingPage = await submitPausedMetaHierarchy({
    config: CONFIG,
    allowCreate: true,
    accountVerified: true,
    trackingVerified: true,
    pageId: '',
    pixelId: '123456789012345',
  });
  assert.equal(missingPage.blocked, 'meta_page_id_missing');
  const missingPixel = await submitPausedMetaHierarchy({
    config: CONFIG,
    allowCreate: true,
    accountVerified: true,
    trackingVerified: true,
    pageId: '111222333',
    pixelId: '',
  });
  assert.equal(missingPixel.blocked, 'meta_pixel_id_missing');
});

test('full Meta hierarchy creates and reads back PAUSED ad set plus 9 ads; rerun prevents duplicates', async () => {
  let campaign = null;
  let adSet = null;
  const ads = [];
  let campaignsCreated = 0;
  let adSetsCreated = 0;
  let creativesCreated = 0;
  let adsCreated = 0;
  let images = 0;
  let videos = 0;
  const client = {
    safeMessage: metaAdsClient.safeMessage,
    async readCampaignState() {
      return { found: Boolean(campaign), campaign };
    },
    async createCampaign(_config, payload) {
      campaignsCreated += 1;
      assert.equal(payload.status, 'PAUSED');
      campaign = {
        id: 'cmp_1',
        name: payload.name,
        status: 'PAUSED',
        objective: payload.objective,
      };
      return { id: 'cmp_1' };
    },
    async readAdSets() {
      return adSet ? [adSet] : [];
    },
    async createAdSet(_config, payload) {
      adSetsCreated += 1;
      assert.equal(payload.status, 'PAUSED');
      adSet = {
        id: 'adset_1',
        name: payload.name,
        status: 'PAUSED',
        campaignId: payload.campaign_id,
      };
      return { id: 'adset_1' };
    },
    async readAds() {
      return ads;
    },
    async uploadAdImage(_config, payload) {
      images += 1;
      assert.ok(String(payload.url).startsWith('https://resumora.net/'));
      return { hash: `hash_${images}`, name: payload.name };
    },
    async uploadAdVideo(_config, payload) {
      videos += 1;
      assert.ok(String(payload.url).startsWith('https://resumora.net/'));
      return { id: `vid_${videos}`, name: payload.name };
    },
    async createAdCreative(_config, payload) {
      creativesCreated += 1;
      assert.ok(payload.object_story_spec.page_id === '111222333');
      assert.ok(payload.object_story_spec.link_data || payload.object_story_spec.video_data);
      return { id: `cr_${creativesCreated}` };
    },
    async createAd(_config, payload) {
      adsCreated += 1;
      assert.equal(payload.status, 'PAUSED');
      assert.equal(payload.adset_id, 'adset_1');
      const row = {
        id: `ad_${adsCreated}`,
        name: payload.name,
        status: 'PAUSED',
        creativeId: payload.creative_id,
      };
      ads.push(row);
      return { id: row.id };
    },
  };
  const args = {
    config: CONFIG,
    client,
    allowCreate: true,
    accountVerified: true,
    trackingVerified: true,
    pageId: '111222333',
    pixelId: '123456789012345',
    promo: { active: true, times_redeemed: 0, max_redemptions: 20, coupon_valid: true },
    nowMs: Date.parse('2026-12-22T15:00:00Z'),
  };
  const result = await submitPausedMetaHierarchy(args);
  assert.equal(result.ok, true);
  assert.equal(result.campaignId, 'cmp_1');
  assert.equal(result.adSetId, 'adset_1');
  assert.equal(result.adSetStatus, 'PAUSED');
  assert.equal(result.adSetReadbackVerified, true);
  assert.equal(result.createdAdSet, true);
  assert.equal(result.plannedAdCount, 9);
  assert.equal(result.adIds.length, 9);
  assert.equal(result.ads.length, 9);
  assert.equal(result.allExpectedAdsPresent, true);
  assert.equal(result.allPaused, true);
  assert.equal(result.activeAllowed, false);
  assert.equal(campaignsCreated, 1);
  assert.equal(adSetsCreated, 1);
  assert.equal(creativesCreated, 9);
  assert.equal(adsCreated, 9);
  assert.equal(images, 6);
  assert.equal(videos, 3);
  assert.equal(images + videos, 9);
  assert.equal(result.assetUploads, 9);
  assert.ok(ads.every((a) => a.status === 'PAUSED'));

  const rerun = await submitPausedMetaHierarchy(args);
  assert.equal(rerun.ok, true);
  assert.equal(rerun.duplicatePrevented, true);
  assert.equal(rerun.allPaused, true);
  assert.equal(rerun.adIds.length, 9);
  assert.equal(campaignsCreated, 1);
  assert.equal(adSetsCreated, 1);
  assert.equal(creativesCreated, 9);
  assert.equal(adsCreated, 9);

  const dry = await submitPausedMetaHierarchy({ ...args, dryRun: true });
  assert.equal(dry.ok, true);
  assert.equal(dry.dryRun, true);
  assert.equal(dry.wouldCreateAds.length, 0);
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

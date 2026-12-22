/**
 * Safe Meta campaign submission restricted to PAUSED status. Never activates,
 * never sets budgets without verified approval, never duplicates an existing
 * campaign with the same exact name, and verifies via readback.
 */
'use strict';

const metaAdsClient = require('./metaAdsClient');
const {
  META_CAMPAIGN_NAME,
  META_OBJECTIVE,
  validateMetaCampaignConfig,
  getDefaultMetaCampaignConfig,
} = require('./metaCampaign');

async function submitPausedMetaCampaign({
  config,
  client = metaAdsClient,
  fetchImpl = fetch,
  allowCreate = false,
  dryRun = false,
  accountVerified = false,
} = {}) {
  const base = {
    campaignName: META_CAMPAIGN_NAME,
    requestedStatus: 'PAUSED',
    activeAllowed: false,
  };
  if (!config || config.configured !== true) {
    return {
      ...base,
      ok: false,
      submitted: false,
      blocked: 'meta_ads_credentials_missing',
    };
  }

  const validation = validateMetaCampaignConfig(getDefaultMetaCampaignConfig());
  if (!validation.ok) {
    return {
      ...base,
      ok: false,
      submitted: false,
      blocked: 'meta_campaign_config_invalid',
      errors: validation.errors,
    };
  }
  const existing = await client.readCampaignState(
    config,
    { campaignName: META_CAMPAIGN_NAME },
    fetchImpl
  );
  if (existing && existing.found && existing.campaign) {
    return {
      ...base,
      ok: true,
      submitted: true,
      created: false,
      duplicatePrevented: true,
      campaignId: existing.campaign.id,
      status: existing.campaign.status,
      pausedVerified: String(existing.campaign.status || '').toUpperCase() === 'PAUSED',
      campaign: existing.campaign,
    };
  }
  const payload = {
    name: META_CAMPAIGN_NAME,
    objective: META_OBJECTIVE,
    buying_type: 'AUCTION',
    special_ad_categories: [],
    status: 'PAUSED',
  };
  if (dryRun || allowCreate !== true) {
    return {
      ...base,
      ok: true,
      submitted: false,
      created: false,
      wouldCreate: true,
      payload,
    };
  }
  if (allowCreate === true && accountVerified !== true) {
    return {
      ...base,
      ok: false,
      submitted: false,
      blocked: 'meta_account_not_verified_for_submission',
      accountVerified: false,
    };
  }
  if (typeof client.createCampaign !== 'function') {
    return {
      ...base,
      ok: false,
      submitted: false,
      blocked: 'meta_create_campaign_not_supported',
    };
  }
  const created = await client.createCampaign(config, payload, { fetchImpl });
  const createdId = String((created && created.id) || '');
  const readback = await client.readCampaignState(
    config,
    { campaignName: META_CAMPAIGN_NAME },
    fetchImpl
  );
  const campaign = readback && readback.campaign ? readback.campaign : null;
  if (!campaign || (createdId && String(campaign.id) !== createdId)) {
    return {
      ...base,
      ok: false,
      submitted: true,
      created: true,
      campaignId: createdId || null,
      readbackVerified: false,
      error: 'readback_mismatch',
    };
  }
  const status = String(campaign.status || '').toUpperCase();
  return {
    ...base,
    ok: status === 'PAUSED',
    submitted: true,
    created: true,
    campaignId: campaign.id,
    status,
    pausedVerified: status === 'PAUSED',
    readbackVerified: true,
    campaign,
  };
}

module.exports = { submitPausedMetaCampaign };

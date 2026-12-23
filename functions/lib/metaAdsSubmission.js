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
  buildMetaCampaignPlan,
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

/**
 * Prepare/ensure the full PAUSED Meta hierarchy (campaign -> ad set -> 9
 * creatives/ads) with duplicate prevention and readback verification.
 * Never activates anything; requires verified account + tracking + page/pixel.
 */
async function submitPausedMetaHierarchy({
  config,
  client = metaAdsClient,
  fetchImpl = fetch,
  allowCreate = false,
  dryRun = false,
  accountVerified = false,
  trackingVerified = false,
  pageId = '',
  pixelId = '',
  promo = null,
  nowMs = Date.now(),
  configData = getDefaultMetaCampaignConfig(),
} = {}) {
  const base = {
    campaignName: META_CAMPAIGN_NAME,
    requestedStatus: 'PAUSED',
    activeAllowed: false,
    hierarchy: 'campaign+adset+creatives+ads',
  };
  const safeErr = (err) =>
    client && typeof client.safeMessage === 'function'
      ? client.safeMessage(err)
      : metaAdsClient.safeMessage(err);
  if (!config || config.configured !== true) {
    return { ...base, ok: false, submitted: false, blocked: 'meta_ads_credentials_missing' };
  }
  const validation = validateMetaCampaignConfig(configData);
  if (!validation.ok) {
    return {
      ...base,
      ok: false,
      submitted: false,
      blocked: 'meta_campaign_config_invalid',
      errors: validation.errors,
    };
  }
  if (accountVerified !== true) {
    return {
      ...base,
      ok: false,
      submitted: false,
      blocked: 'meta_account_not_verified_for_submission',
    };
  }
  if (trackingVerified !== true) {
    return {
      ...base,
      ok: false,
      submitted: false,
      blocked: 'meta_tracking_not_verified_for_submission',
    };
  }
  if (!/^\d{5,20}$/.test(String(pageId || '').trim())) {
    return { ...base, ok: false, submitted: false, blocked: 'meta_page_id_missing' };
  }
  if (!/^\d{10,20}$/.test(String(pixelId || '').trim())) {
    return { ...base, ok: false, submitted: false, blocked: 'meta_pixel_id_missing' };
  }

  const campaignResult = await submitPausedMetaCampaign({
    config,
    client,
    fetchImpl,
    allowCreate,
    dryRun,
    accountVerified,
  });
  if (!campaignResult.ok) return { ...base, ...campaignResult };
  const plan = buildMetaCampaignPlan(configData, {
    promo,
    nowMs,
    pixelId,
    pageId,
  });
  const plannedAdNames = plan.assetCreativeVariants.map(
    (variant) => `Resumora_${variant.language}_${variant.assetKey}_${variant.id}`
  );
  if (!campaignResult.campaignId) {
    return {
      ...base,
      ...campaignResult,
      hierarchyDryRun: true,
      plannedAdSet: plan.adsetPayload,
      plannedAds: plannedAdNames,
      plannedCount: plannedAdNames.length,
    };
  }
  const campaignId = String(campaignResult.campaignId);
  try {
    let adSets = await client.readAdSets(config, campaignId, fetchImpl);
    let adSet = adSets.find((a) => a.name === plan.adsetPayload.name) || null;
    let createdAdSet = false;
    if (!adSet) {
      if (dryRun) {
        return {
          ...base,
          ...campaignResult,
          ok: true,
          dryRun: true,
          hierarchyDryRun: true,
          wouldCreateAdSet: true,
          plannedAdSet: plan.adsetPayload,
          plannedAds: plannedAdNames,
          plannedCount: plannedAdNames.length,
        };
      }
      if (allowCreate !== true) {
        return {
          ...base,
          ...campaignResult,
          ok: false,
          blocked: 'meta_adset_creation_not_allowed',
        };
      }
      if (typeof client.createAdSet !== 'function') {
        return {
          ...base,
          ...campaignResult,
          ok: false,
          blocked: 'meta_create_adset_not_supported',
        };
      }
      const adSetResult = await client.createAdSet(
        config,
        { ...plan.adsetPayload, campaign_id: campaignId, status: 'PAUSED' },
        { fetchImpl }
      );
      createdAdSet = true;
      const createdAdSetId = String((adSetResult && adSetResult.id) || '');
      adSets = await client.readAdSets(config, campaignId, fetchImpl);
      adSet =
        adSets.find((a) => createdAdSetId && String(a.id) === createdAdSetId) ||
        adSets.find((a) => a.name === plan.adsetPayload.name) ||
        null;
      if (!adSet) {
        return {
          ...base,
          ...campaignResult,
          ok: false,
          submitted: true,
          createdAdSetId: createdAdSetId || null,
          blocked: 'meta_adset_readback_missing',
        };
      }
    }

    const existingAds = await client.readAds(config, adSet.id, fetchImpl);
    const existingByName = new Map(existingAds.map((a) => [a.name, a]));
    const missingNames = plannedAdNames.filter((name) => !existingByName.has(name));
    if (dryRun) {
      return {
        ...base,
        ...campaignResult,
        ok: true,
        dryRun: true,
        campaignId,
        adSetId: adSet.id,
        adSetStatus: adSet.status,
        existingAdCount: existingAds.length,
        wouldCreateAds: missingNames,
        existingAds,
      };
    }
    if (missingNames.length > 0 && allowCreate !== true) {
      return {
        ...base,
        ...campaignResult,
        ok: false,
        campaignId,
        adSetId: adSet.id,
        blocked: 'meta_ad_creation_not_allowed',
        wouldCreateAds: missingNames,
      };
    }
    const uploads = new Map();
    const createdAds = [];
    const creatives = [];
    for (const variant of plan.assetCreativeVariants) {
      const adName = `Resumora_${variant.language}_${variant.assetKey}_${variant.id}`;
      if (existingByName.has(adName)) continue;
      const isVideo =
        variant.assetKey === 'verticalVideo' ||
        /\.mp4($|\?)/i.test(String(variant.asset.path || ''));
      const assetPath = String(variant.asset.path || '');
      let upload = uploads.get(assetPath);
      if (!upload) {
        if (isVideo) {
          if (typeof client.uploadAdVideo !== 'function') {
            throw new Error('Meta ad video upload not supported');
          }
          upload = await client.uploadAdVideo(
            config,
            { url: variant.asset.publicUrl, name: `${variant.language}_${variant.assetKey}` },
            { fetchImpl }
          );
        } else {
          if (typeof client.uploadAdImage !== 'function') {
            throw new Error('Meta ad image upload not supported');
          }
          upload = await client.uploadAdImage(
            config,
            { url: variant.asset.publicUrl, name: `${variant.language}_${variant.assetKey}` },
            { fetchImpl }
          );
        }
        if (!upload || (!upload.hash && !upload.id)) {
          throw new Error(`Meta asset upload missing id/hash for ${assetPath}`);
        }
        uploads.set(assetPath, upload);
      }
      const storySpec = isVideo
        ? {
            page_id: String(pageId),
            video_data: {
              video_id: String(upload.id),
              message: variant.primaryText,
              title: variant.headline,
              link_description: variant.description,
              call_to_action: {
                type: variant.callToAction,
                value: { link: variant.destination },
              },
            },
          }
        : {
            page_id: String(pageId),
            link_data: {
              link: variant.destination,
              message: variant.primaryText,
              name: variant.headline,
              description: variant.description,
              image_hash: String(upload.hash),
              call_to_action: { type: variant.callToAction },
            },
          };
      const creativeName = `Resumora_Creative_${variant.language}_${variant.assetKey}`;
      const creative = await client.createAdCreative(
        config,
        { name: creativeName, object_story_spec: storySpec },
        { fetchImpl }
      );
      const creativeId = String((creative && creative.id) || '');
      if (!creativeId) throw new Error(`Meta creative creation returned no id for ${creativeName}`);
      creatives.push({ id: creativeId, name: creativeName, variantId: variant.id });
      const ad = await client.createAd(
        config,
        {
          name: adName,
          adset_id: adSet.id,
          creative_id: creativeId,
          status: 'PAUSED',
        },
        { fetchImpl }
      );
      const adId = String((ad && ad.id) || '');
      if (!adId) throw new Error(`Meta ad creation returned no id for ${adName}`);
      createdAds.push({ id: adId, name: adName, status: 'PAUSED' });
    }
    const finalAds = await client.readAds(config, adSet.id, fetchImpl);
    const finalByName = new Map(finalAds.map((a) => [a.name, a]));
    const allExpectedAdsPresent = plannedAdNames.every((n) => finalByName.has(n));
    const allPaused =
      allExpectedAdsPresent &&
      plannedAdNames.every(
        (n) => String(finalByName.get(n).status || 'UNKNOWN').toUpperCase() === 'PAUSED'
      );
    return {
      ...base,
      ...campaignResult,
      ok: allPaused,
      submitted: true,
      campaignId,
      adSetId: adSet.id,
      adSetStatus: adSet.status,
      adSetReadbackVerified: String(adSet.status || '').toUpperCase() === 'PAUSED',
      createdAdSet,
      createdAds,
      creatives,
      ads: finalAds,
      adIds: plannedAdNames.map((n) => (finalByName.get(n) ? finalByName.get(n).id : null)),
      creativeIds: creatives.map((c) => c.id),
      assetUploads: uploads.size,
      plannedAdCount: plannedAdNames.length,
      existingAdCount: existingAds.length,
      allExpectedAdsPresent,
      allPaused,
      duplicatePrevented: existingAds.length > 0 || Boolean(campaignResult.duplicatePrevented),
      readbackVerified: true,
    };
  } catch (err) {
    return {
      ...base,
      ...campaignResult,
      ok: false,
      submitted: true,
      blocked: 'meta_hierarchy_submission_failed',
      error: safeErr(err),
    };
  }
}

module.exports = { submitPausedMetaCampaign, submitPausedMetaHierarchy };

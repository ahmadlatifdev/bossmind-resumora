'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  META_CAMPAIGN_NAME,
  META_OBJECTIVE,
  META_CONVERSION_EVENT,
  META_OPTIMIZATION_GOAL,
  getDefaultMetaCampaignConfig,
  validateMetaCampaignConfig,
  applyMetaPromoPolicy,
  buildMetaCampaignPlan,
} = require('../lib/metaCampaign');

const NOW = Date.parse('2026-12-21T15:00:00Z');

test('Meta campaign config validates single combined Sales/Purchase campaign with Canada + FB/IG placements', () => {
  const config = getDefaultMetaCampaignConfig();
  const result = validateMetaCampaignConfig(config);
  assert.equal(result.ok, true, result.errors.join(','));
  assert.equal(config.account.campaignName, 'Resumora_Launch_Meta_Conversions');
  assert.equal(config.account.objective, 'OUTCOME_SALES');
  assert.equal(config.account.conversionEvent, 'PURCHASE');
  assert.equal(config.account.optimizationGoal, 'OFFSITE_CONVERSIONS');
  assert.equal(config.account.geo, 'CA');
  assert.equal(config.account.sharedBudget, true);
  assert.deepEqual(config.adset.placements.facebook, ['feed', 'story', 'reels']);
  assert.deepEqual(config.adset.placements.instagram, ['feed', 'story', 'reels']);
  assert.deepEqual(
    config.ads.map((a) => a.language),
    ['EN', 'FR', 'ES']
  );
  for (const ad of config.ads) {
    assert.equal(ad.assets.verticalVideo.format, '9:16');
    assert.equal(ad.assets.beforeAfterSquare.format, '1:1');
    assert.equal(ad.assets.beforeAfterVertical.format, '9:16');
    assert.equal(ad.status, 'PAUSED');
  }
  assert.equal(config.policy.maxInitialDepositCad, 10);
  assert.equal(config.policy.autoRenew, false);
  assert.equal(config.policy.autoRecharge, false);
  assert.equal(config.policy.personalFundingIsBusinessRevenue, false);
});

test('Meta config validator rejects impressions/engagement optimization and non-Canada geo', () => {
  const bad = getDefaultMetaCampaignConfig();
  bad.account.optimizationGoal = 'IMPRESSIONS';
  bad.account.geo = 'US';
  bad.account.campaignName = 'Wrong';
  bad.policy.autoRecharge = true;
  const result = validateMetaCampaignConfig(bad);
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('optimization_goal_must_be_OFFSITE_CONVERSIONS'));
  assert.ok(result.errors.includes('geo_must_be_Canada_only'));
  assert.ok(result.errors.includes('campaign_name_must_be_Resumora_Launch_Meta_Conversions'));
  assert.ok(result.errors.includes('auto_recharge_must_be_false'));
});

test('LAUNCH20 promo is preserved while valid and discontinued when inactive', () => {
  const config = getDefaultMetaCampaignConfig();
  const active = applyMetaPromoPolicy(
    config,
    { active: true, times_redeemed: 0, max_redemptions: 20, coupon_valid: true },
    NOW
  );
  assert.equal(active.promotion.eligible, true);
  assert.ok(active.ads.every((a) => a.promotionActive === true));
  assert.ok(active.ads[0].primaryText.includes('LAUNCH20'));

  const inactive = applyMetaPromoPolicy(
    config,
    { active: false, times_redeemed: 20, max_redemptions: 20 },
    NOW
  );
  assert.equal(inactive.promotion.eligible, false);
  for (const ad of inactive.ads) {
    assert.equal(ad.promotionActive, false);
    assert.equal(ad.primaryText.includes('LAUNCH20'), false);
    assert.equal(ad.primaryText.includes('20%'), false);
    assert.ok(ad.removedPromoText.length >= 1);
  }
});

test('Meta offline plan remains PAUSED with shared campaign budget and Purchase optimization', () => {
  const plan = buildMetaCampaignPlan(getDefaultMetaCampaignConfig(), {
    promo: { active: true, times_redeemed: 0, max_redemptions: 20, coupon_valid: true },
    nowMs: NOW,
    pixelId: '123456789012345',
    pageId: '999',
    dailyBudgetCad: 5,
    ownerApproved: false,
  });
  assert.equal(plan.campaign.name, META_CAMPAIGN_NAME);
  assert.equal(plan.campaign.objective, META_OBJECTIVE);
  assert.equal(plan.campaign.conversionEvent, META_CONVERSION_EVENT);
  assert.equal(plan.campaign.optimizationGoal, META_OPTIMIZATION_GOAL);
  assert.equal(plan.campaign.status, 'PAUSED');
  assert.equal(plan.campaign.livePublish, false);
  assert.equal(plan.willPublish, false);
  assert.equal(plan.campaignPayload.status, 'PAUSED');
  assert.equal(plan.campaignPayload.objective, 'OUTCOME_SALES');
  assert.equal(plan.campaignPayload.daily_budget, 500);
  assert.equal(plan.adsetPayload.status, 'PAUSED');
  assert.equal(plan.adsetPayload.optimization_goal, 'OFFSITE_CONVERSIONS');
  assert.equal(plan.adsetPayload.billing_event, 'IMPRESSIONS');
  assert.equal(plan.adsetPayload.targeting.geo_locations.countries[0], 'CA');
  assert.deepEqual(plan.adsetPayload.targeting.publisher_platforms, [
    'facebook',
    'instagram',
    'threads',
  ]);
  assert.deepEqual(plan.adsetPayload.targeting.threads_positions, ['feed']);
  assert.equal(plan.adsetPayload.targeting.targeting_automation.advantage_audience, 1);
  assert.equal(plan.adsetPayload.daily_budget, undefined);
  assert.equal(plan.adsetPayload.lifetime_budget, undefined);
  assert.equal(plan.creatives.length, 3);
  assert.ok(plan.creatives.every((c) => c.status === 'PAUSED'));
  assert.ok(plan.creatives.every((c) => c.callToAction === 'SHOP_NOW'));
  assert.equal(plan.assetCreativeVariants.length, 9);
  assert.equal(new Set(plan.assetCreativeVariants.map((v) => v.id)).size, 9);
  assert.ok(plan.assetCreativeVariants.every((v) => v.status === 'PAUSED'));
  assert.equal(plan.assetCreativeVariants.filter((v) => v.format === '9:16').length, 6);
  assert.equal(plan.assetCreativeVariants.filter((v) => v.format === '1:1').length, 3);
  assert.equal(plan.adPayloads.length, 9);
  assert.ok(plan.adPayloads.every((a) => a.status === 'PAUSED'));

  const lifetimePlan = buildMetaCampaignPlan(getDefaultMetaCampaignConfig(), {
    promo: null,
    nowMs: NOW,
    lifetimeBudgetCad: 10,
    endTime: new Date(NOW + 2 * 86400000).toISOString(),
  });
  assert.equal(lifetimePlan.campaignPayload.lifetime_budget, 1000);
  assert.equal(lifetimePlan.campaignPayload.daily_budget, undefined);
  assert.equal(lifetimePlan.adsetPayload.daily_budget, undefined);
  assert.equal(lifetimePlan.adsetPayload.lifetime_budget, undefined);
  assert.equal(lifetimePlan.campaignPayload.status, 'PAUSED');
});

test('repository Meta campaign config and all creative assets exist and validate', () => {
  const repoRoot = path.resolve(__dirname, '..', '..');
  const jsonPath = path.join(repoRoot, 'docs', 'campaigns', 'meta-campaign-config.json');
  const jsonConfig = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const validated = validateMetaCampaignConfig(jsonConfig);
  assert.equal(validated.ok, true, validated.errors.join(','));
  for (const ad of jsonConfig.ads) {
    for (const key of ['verticalVideo', 'beforeAfterSquare', 'beforeAfterVertical']) {
      const assetPath = path.join(repoRoot, ad.assets[key].path);
      assert.equal(fs.existsSync(assetPath), true, `Missing asset ${assetPath}`);
    }
  }
});

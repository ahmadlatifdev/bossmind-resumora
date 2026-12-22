'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const bing = require('../lib/bingCampaign');
const pinterest = require('../lib/pinterestCampaign');
const bingClient = require('../lib/bingAdsClient');
const pinterestClient = require('../lib/pinterestAdsClient');
const {
  evaluateBingEligibility,
  evaluatePinterestEligibility,
} = require('../lib/bingPinterestEligibility');

const docs = path.join(__dirname, '..', '..', 'docs', 'campaigns');
const ACTIVE_PROMO = { active: true, couponValid: true, timesRedeemed: 0, maxRedemptions: 20 };

test('Bing config JSON and default are valid, Canada-only, EN/FR/ES, paused and purchase-focused', () => {
  const json = JSON.parse(fs.readFileSync(path.join(docs, 'bing-campaign-config.json'), 'utf8'));
  assert.equal(bing.validateBingCampaignConfig(json).ok, true);
  assert.equal(bing.validateBingCampaignConfig(bing.getDefaultBingCampaignConfig()).ok, true);
  const plan = bing.buildBingCampaignPlan(
    bing.getDefaultBingCampaignConfig(),
    ACTIVE_PROMO,
    Date.now()
  );
  assert.equal(plan.campaignName, 'Resumora_Launch_Bing_Search');
  assert.equal(plan.status, 'PAUSED');
  assert.equal(plan.livePublish, false);
  assert.equal(plan.objective, 'PURCHASE_CONVERSIONS');
  assert.equal(plan.billingMode, 'CONVERSION_OPTIMIZED_BIDDING_NOT_PAY_PER_CONVERSION');
  assert.equal(plan.budget.combinedDailyTargetCad, 2);
  assert.equal(plan.budget.combinedMonthlyCeilingCad, 61);
  assert.equal(plan.adGroups.length, 3);
  assert.deepEqual(plan.adGroups.map((g) => g.language).sort(), ['EN', 'ES', 'FR']);
  for (const group of plan.adGroups) {
    assert.equal(group.status, 'PAUSED');
    assert.equal(group.responsiveSearchAd.type, 'ResponsiveSearchAd');
    assert.equal(group.responsiveSearchAd.status, 'PAUSED');
    assert.ok(group.responsiveSearchAd.headlines.length >= 3);
    assert.ok(group.responsiveSearchAd.descriptions.length >= 2);
    assert.ok(group.destination.includes('utm_source=bing'));
    assert.ok(group.keywords.some((k) => /resume|cv|curriculum/i.test(k.text)));
  }
  assert.ok(plan.promoStatus === 'PROMO_ACTIVE');
  assert.ok(JSON.stringify(plan).includes('LAUNCH20'));
});

test('Bing promo policy removes LAUNCH20 lines when promotion is inactive and keeps valid RSA counts', () => {
  const inactive = bing.buildBingCampaignPlan(
    bing.getDefaultBingCampaignConfig(),
    { active: false },
    Date.now()
  );
  assert.equal(inactive.promoStatus, 'PROMO_DISCONTINUED_OR_UNVERIFIED');
  for (const group of inactive.adGroups) {
    const joined = [
      ...group.responsiveSearchAd.headlines.map((h) => h.text),
      ...group.responsiveSearchAd.descriptions.map((d) => d.text),
    ].join(' ');
    assert.equal(/LAUNCH20|20\s*%|20%\s*off|-20\s*%|20% off/i.test(joined), false);
    assert.ok(group.responsiveSearchAd.headlines.length >= 3);
    assert.ok(group.responsiveSearchAd.descriptions.length >= 2);
    for (const h of group.responsiveSearchAd.headlines) assert.ok(h.text.length <= 30);
    for (const d of group.responsiveSearchAd.descriptions) assert.ok(d.text.length <= 90);
  }
});

test('Pinterest config JSON and default are valid, paused, EN/FR/ES with square and vertical assets', () => {
  const json = JSON.parse(
    fs.readFileSync(path.join(docs, 'pinterest-campaign-config.json'), 'utf8')
  );
  assert.equal(pinterest.validatePinterestCampaignConfig(json).ok, true);
  assert.equal(
    pinterest.validatePinterestCampaignConfig(pinterest.getDefaultPinterestCampaignConfig()).ok,
    true
  );
  const plan = pinterest.buildPinterestCampaignPlan(
    pinterest.getDefaultPinterestCampaignConfig(),
    ACTIVE_PROMO,
    Date.now()
  );
  assert.equal(plan.campaignName, 'Resumora_Launch_Pinterest_Conversions');
  assert.equal(plan.objectiveType, 'WEB_CONVERSIONS');
  assert.equal(plan.status, 'PAUSED');
  assert.equal(plan.livePublish, false);
  assert.equal(plan.budget.combinedDailyTargetCad, 2);
  assert.equal(plan.budget.combinedMonthlyCeilingCad, 61);
  assert.equal(plan.adGroups.length, 3);
  assert.deepEqual(plan.adGroups.map((g) => g.language).sort(), ['EN', 'ES', 'FR']);
  for (const group of plan.adGroups) {
    assert.equal(group.status, 'PAUSED');
    assert.ok(group.pins.some((p) => p.aspectRatio === '1:1'));
    assert.ok(group.pins.some((p) => p.format === 'VIDEO' && p.aspectRatio === '9:16'));
    for (const pin of group.pins) {
      assert.equal(pin.status, 'PAUSED');
      assert.ok(pin.asset.publicUrl.startsWith('https://resumora.net/'));
      assert.ok(pin.pinCreationPlan.link.includes('utm_source=pinterest'));
    }
  }
  assert.equal(plan.tracking.serverSideCapi, true);
  assert.equal(plan.tracking.duplicateConversionPrevention, true);
});

test('Pinterest promo policy removes promo text when inactive while preserving pins', () => {
  const inactive = pinterest.buildPinterestCampaignPlan(
    pinterest.getDefaultPinterestCampaignConfig(),
    { active: true, couponValid: true, timesRedeemed: 20, maxRedemptions: 20 },
    Date.now()
  );
  assert.equal(inactive.promoStatus, 'PROMO_DISCONTINUED_OR_UNVERIFIED');
  for (const group of inactive.adGroups) {
    for (const pin of group.pins) {
      const text = `${pin.title} ${pin.description}`;
      assert.equal(/LAUNCH20|20\s*%|20%\s*off|-20\s*%|20% off/i.test(text), false);
    }
  }
});

test('Bing and Pinterest clients fail closed without credentials and never expose secrets', () => {
  const bingCfg = bingClient.getBingAdsConfig({});
  assert.equal(bingCfg.configured, false);
  assert.equal(bingCfg.missing.length, bingClient.REQUIRED_ENV.length);
  assert.equal(bingClient.MUTATION_SUPPORTED, false);

  const pinCfg = pinterestClient.getPinterestAdsConfig({});
  assert.equal(pinCfg.configured, false);
  assert.equal(pinCfg.missing.length, pinterestClient.REQUIRED_ENV.length);
  assert.equal(pinterestClient.MUTATION_SUPPORTED, false);

  assert.equal(
    bingClient.safeMessage(new Error('refresh_token=secret123 failed')).includes('secret123'),
    false
  );
  assert.equal(
    pinterestClient.safeMessage(new Error('access_token=secret456 failed')).includes('secret456'),
    false
  );
});

test('Bing readLiveState handles mocked account/campaign discovery and duplicate detection', async () => {
  const env = {
    BING_ADS_CLIENT_ID: 'client',
    BING_ADS_CLIENT_SECRET: 'secret',
    BING_ADS_REFRESH_TOKEN: 'refresh',
    BING_ADS_DEVELOPER_TOKEN: 'dev',
    BING_ADS_CUSTOMER_ID: '111',
    BING_ADS_ACCOUNT_ID: '222',
    BING_UET_TAG_ID: '333',
  };
  const cfg = bingClient.getBingAdsConfig(env);
  assert.equal(cfg.configured, true);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(String(url));
    if (String(url).includes('login.microsoftonline.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'tok', expires_in: 3600 }),
      };
    }
    if (String(url).includes('Accounts/Search')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          Accounts: [
            {
              Id: 222,
              Name: 'Resumora Ads',
              Number: '222',
              CurrencyCode: 'CAD',
              AccountLifeCycleStatus: 'Active',
              TimeZone: 'Eastern Standard Time',
              BusinessAddress: { CountryCode: 'CA' },
            },
          ],
        }),
      };
    }
    if (String(url).includes('Campaigns/QueryByAccountId')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          Campaigns: [
            {
              Id: 999,
              Name: 'Resumora_Launch_Bing_Search',
              Status: 'Paused',
              CampaignType: 'Search',
              Languages: ['English', 'French', 'Spanish'],
            },
          ],
        }),
      };
    }
    throw new Error('unexpected url');
  };
  const live = await bingClient.readLiveState(cfg, {
    campaignName: 'Resumora_Launch_Bing_Search',
    fetchImpl,
  });
  assert.equal(live.connected, true);
  assert.equal(live.account.currency, 'CAD');
  assert.equal(live.campaignFound, true);
  assert.equal(live.campaign.id, '999');
  assert.equal(live.campaign.status, 'PAUSED');
  assert.equal(live.tokenHealth.status, 'VALID');
  assert.equal(calls.length, 3);
  assert.equal('accessToken' in live, false);
  assert.equal(JSON.stringify(live).includes('Bearer tok'), false);
});

test('Pinterest readLiveState handles mocked account/campaign/tag discovery and duplicate detection', async () => {
  const cfg = pinterestClient.getPinterestAdsConfig({
    PINTEREST_ACCESS_TOKEN: 'token-value',
    PINTEREST_AD_ACCOUNT_ID: '549755885175',
    PINTEREST_TAG_ID: '2612345678901',
    PINTEREST_CAPI_TOKEN: 'capi-token',
  });
  assert.equal(cfg.configured, true);
  const fetchImpl = async (url) => {
    if (String(url).endsWith('/ad_accounts/549755885175')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: '549755885175',
          name: 'Resumora Ads',
          currency: 'CAD',
          country: 'CA',
          permissions: ['ADMIN'],
        }),
      };
    }
    if (String(url).includes('/campaigns')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: [
            {
              id: '626744',
              name: 'Resumora_Launch_Pinterest_Conversions',
              status: 'PAUSED',
              objective_type: 'WEB_CONVERSIONS',
            },
          ],
        }),
      };
    }
    if (String(url).includes('/conversion_tags')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: [{ id: '2612345678901', name: 'Resumora Purchase', status: 'ACTIVE' }],
        }),
      };
    }
    throw new Error('unexpected url');
  };
  const live = await pinterestClient.readLiveState(cfg, {
    campaignName: 'Resumora_Launch_Pinterest_Conversions',
    fetchImpl,
  });
  assert.equal(live.connected, true);
  assert.equal(live.account.currency, 'CAD');
  assert.equal(live.campaignFound, true);
  assert.equal(live.campaign.id, '626744');
  assert.equal(live.conversionTags.length, 1);
  assert.equal(live.tokenHealth.status, 'VALID');
  assert.equal(JSON.stringify(live).includes('token-value'), false);
});

function readyNet20() {
  return {
    fundingConfirmed: true,
    net20AllowanceAvailable: true,
    availableUsd: 20,
    availableCad: 28,
  };
}

function readyControl(platformKey) {
  return {
    campaignApprovedByOwner: true,
    accountVerifiedByOwner: true,
    verifiedAccountId: '12345',
    verifiedAccountCurrency: 'CAD',
    verifiedMinimumDailyBudgetCad: 5,
    ownerApproval: {
      approved: true,
      exactExpenditureCad: 5,
      approvedAt: '2026-12-22T00:00:00.000Z',
    },
  };
}

function releasedSafety(platformId) {
  return {
    active: true,
    safetyHold: 'SETUP_SAFETY_HOLD',
    platformSafetyReleases: {
      [platformId]: { released: true, approvedByOwner: true },
    },
  };
}

test('Bing eligibility is independent of Google OAuth and activates only with full verification + net20 funding + release', () => {
  const base = {
    bingConfig: { configured: true, accountId: '12345' },
    bingAccount: { id: '12345', currency: 'CAD', status: 'Active', taxesAndFeesVerified: true },
    bingControl: readyControl(),
    bingAccounting: {
      accountId: '12345',
      accountCurrency: 'CAD',
      minimumDailyBudgetCad: 5,
      taxesAndFeesVerified: true,
    },
    safetyControl: releasedSafety('bing_ads'),
    conversionTracking: {
      uetTagConfigured: true,
      stripePurchaseTrackingVerified: true,
      verified: true,
    },
    campaign: { prepared: true, name: 'Resumora_Launch_Bing_Search' },
    net20Funding: readyNet20(),
    tokenHealth: { status: 'VALID' },
    fxUsdCad: 1.4,
    nowMs: Date.parse('2026-12-22T12:00:00Z'),
  };
  const ready = evaluateBingEligibility(base);
  assert.equal(ready.googleAdsOAuthRequired, false);
  assert.equal(ready.status, 'READY_TO_ACTIVATE');
  assert.equal(ready.readyToActivate, true);
  assert.equal(ready.checks.net20FundingAvailable, true);
  assert.equal(ready.funding.fundingSource, 'NET20_REVENUE');
  assert.equal(ready.funding.metaStartupFundsTransferable, false);

  const noFunds = evaluateBingEligibility({ ...base, net20Funding: { fundingConfirmed: false } });
  assert.equal(noFunds.status, 'READY_FOR_OWNER_APPROVAL');
  assert.equal(noFunds.readyToActivate, false);
  assert.ok(noFunds.blockers.includes('bing_net20_funding_not_available'));

  const noRelease = evaluateBingEligibility({
    ...base,
    safetyControl: { active: true, safetyHold: 'SETUP_SAFETY_HOLD' },
  });
  assert.equal(noRelease.readyToActivate, false);
  assert.ok(noRelease.blockers.includes('owner_safety_hold_release_required_for_bing'));

  const overCap = evaluateBingEligibility({
    ...base,
    bingControl: {
      ...readyControl(),
      ownerApproval: { approved: true, exactExpenditureCad: 100 },
    },
  });
  assert.equal(overCap.checks.exactExpenditureApproved, false);

  const notOwnerVerified = evaluateBingEligibility({
    ...base,
    bingControl: { ...readyControl(), accountVerifiedByOwner: false },
  });
  assert.equal(notOwnerVerified.checks.bingAccountVerified, false);
  assert.ok(notOwnerVerified.blockers.includes('bing_account_unverified'));
});

test('Pinterest eligibility requires tag/Stripe verification, account verification, net20 funding and release', () => {
  const base = {
    pinterestConfig: { configured: true, adAccountId: '12345' },
    pinterestAccount: {
      id: '12345',
      currency: 'CAD',
      status: 'ACTIVE',
      taxesAndFeesVerified: true,
    },
    pinterestControl: readyControl(),
    pinterestAccounting: {
      accountId: '12345',
      accountCurrency: 'CAD',
      minimumDailyBudgetCad: 5,
      taxesAndFeesVerified: true,
    },
    safetyControl: releasedSafety('pinterest_ads'),
    conversionTracking: {
      tagConfigured: true,
      capiConfigured: true,
      stripePurchaseTrackingVerified: true,
      verified: true,
    },
    campaign: { prepared: true, name: 'Resumora_Launch_Pinterest_Conversions' },
    net20Funding: readyNet20(),
    tokenHealth: { status: 'VALID' },
    fxUsdCad: 1.4,
    nowMs: Date.parse('2026-12-22T12:00:00Z'),
  };
  const ready = evaluatePinterestEligibility(base);
  assert.equal(ready.googleAdsOAuthRequired, false);
  assert.equal(ready.status, 'READY_TO_ACTIVATE');
  assert.equal(ready.readyToActivate, true);
  assert.equal(ready.checks.pinterestTagConfigured, true);
  assert.equal(ready.checks.pinterestCapiConfigured, true);

  const noTag = evaluatePinterestEligibility({
    ...base,
    conversionTracking: { ...base.conversionTracking, tagConfigured: false },
  });
  assert.equal(noTag.readyToActivate, false);
  assert.ok(noTag.blockers.includes('pinterest_tag_not_configured'));

  const noFunds = evaluatePinterestEligibility({
    ...base,
    net20Funding: { fundingConfirmed: false },
  });
  assert.equal(noFunds.readyToActivate, false);
  assert.ok(noFunds.blockers.includes('pinterest_net20_funding_not_available'));

  const noRelease = evaluatePinterestEligibility({
    ...base,
    safetyControl: { active: true, safetyHold: 'SETUP_SAFETY_HOLD' },
  });
  assert.equal(noRelease.readyToActivate, false);
  assert.ok(noRelease.blockers.includes('owner_safety_hold_release_required_for_pinterest'));
});

/**
 * Offline Meta (Facebook + Instagram) sales campaign configuration, validation,
 * promotion policy and API-ready (always PAUSED) plan builder.
 *
 * One combined campaign with shared campaign budget, Canada geo, EN/FR/ES
 * creatives, Feed/Stories/Reels placements, optimized for verified website
 * Purchase conversions only. Never optimizes for impressions/likes/engagement.
 * No live publish or payment is performed by this module.
 */
'use strict';

const { isLaunchPromoEligible } = require('./googleAdsCampaign');

const META_CAMPAIGN_NAME = 'Resumora_Launch_Meta_Conversions';
const META_OBJECTIVE = 'OUTCOME_SALES';
const META_CONVERSION_EVENT = 'PURCHASE';
const META_OPTIMIZATION_GOAL = 'OFFSITE_CONVERSIONS';
const META_BILLING_EVENT = 'IMPRESSIONS';
const META_PROMO_CODE = 'LAUNCH20';
const META_PROMO_LINE_RE =
  /LAUNCH20|20\s*%|20%\s*off|-20\s*%|first\s+20|20\s+premiers|primeros\s+20|20\s+off/i;

const META_PLACEMENTS = Object.freeze({
  facebook: Object.freeze(['feed', 'story', 'reels']),
  instagram: Object.freeze(['feed', 'story', 'reels']),
  threads: Object.freeze(['feed']),
});

const META_AD_ACCOUNTS = Object.freeze({
  platform: 'meta',
  sharedAllocationGroup: 'facebook+instagram+threads',
  facebook: Object.freeze({
    label: 'Facebook',
    placements: ['feed', 'story', 'reels'],
    apiPlacements: ['feed', 'story', 'reels'],
  }),
  instagram: Object.freeze({
    label: 'Instagram',
    placements: ['feed', 'story', 'reels'],
    apiPlacements: ['stream', 'story', 'reels'],
  }),
  threads: Object.freeze({
    label: 'Threads',
    placements: ['feed'],
    apiPlacements: ['feed'],
  }),
});

const DEFAULT_META_CAMPAIGN_CONFIG = Object.freeze({
  version: 1,
  account: {
    businessName: 'Resumora',
    website: 'https://resumora.net',
    currency: 'CAD',
    geo: 'CA',
    campaignName: META_CAMPAIGN_NAME,
    objective: META_OBJECTIVE,
    conversionEvent: META_CONVERSION_EVENT,
    optimizationGoal: META_OPTIMIZATION_GOAL,
    billingEvent: META_BILLING_EVENT,
    sharedBudget: true,
    campaignBudgetLevel: 'CAMPAIGN',
    buyingType: 'AUCTION',
    bidStrategy: 'LOWEST_COST_WITHOUT_CAP',
    specialAdCategories: [],
  },
  policy: {
    fundingMode: 'net20',
    revenueAllocationPct: 20,
    proposedMetaSharePct: 50,
    minDailyBudgetCad: 5,
    maxInitialDepositCad: 10,
    oneTimeStartupFunding: true,
    fixedLifetimeSpendLimit: true,
    endDateRequired: true,
    ownerApprovalRequired: true,
    autoRenew: false,
    autoRecharge: false,
    personalFundingIsBusinessRevenue: false,
    placementsList: [
      'facebook_feed',
      'facebook_story',
      'facebook_reels',
      'instagram_feed',
      'instagram_story',
      'instagram_reels',
      'threads_feed',
    ],
  },
  audience: {
    countries: ['CA'],
    ageMin: 22,
    ageMax: 54,
    languages: ['EN', 'FR', 'ES'],
  },
  adset: {
    name: 'Canada_EN_FR_ES_Sales_Purchase',
    status: 'PAUSED',
    optimizationGoal: META_OPTIMIZATION_GOAL,
    billingEvent: META_BILLING_EVENT,
    destinationType: 'WEBSITE',
    promotedObject: {
      customEventType: META_CONVERSION_EVENT,
      pixelIdEnv: 'VITE_META_PIXEL_ID',
    },
    placements: {
      facebook: ['feed', 'story', 'reels'],
      instagram: ['feed', 'story', 'reels'],
      threads: ['feed'],
    },
    languages: ['EN', 'FR', 'ES'],
  },
  ads: [
    {
      id: 'meta-en',
      language: 'EN',
      status: 'PAUSED',
      primaryText:
        'Your resume should not look like a copy of the job posting. Resumora tailors it to each job in 3 steps - ATS-safe, EN/FR/ES. Launch offer: 20% off the first 20 with code LAUNCH20.',
      headline: 'Tailor your resume, not copy it',
      description: 'ATS-safe tailored resumes in EN/FR/ES. One-time pricing, secure checkout.',
      callToAction: 'SHOP_NOW',
      destination:
        'https://resumora.net/pricing?utm_source=meta&utm_medium=paid&utm_campaign=launch_first20&utm_content=meta_en',
      assets: {
        verticalVideo: {
          path: 'public/reels/tailor-en.mp4',
          publicUrl: 'https://resumora.net/reels/tailor-en.mp4',
          format: '9:16',
          width: 1080,
          height: 1920,
          durationSeconds: 51.7,
          concept: 'short_vertical_resume_demonstration',
        },
        beforeAfterSquare: {
          path: 'public/meta-ads/before-after-en.png',
          publicUrl: 'https://resumora.net/meta-ads/before-after-en.png',
          format: '1:1',
          width: 1080,
          height: 1080,
          concept: 'before_after_resume_presentation',
        },
        beforeAfterVertical: {
          path: 'public/meta-ads/before-after-story-en.png',
          publicUrl: 'https://resumora.net/meta-ads/before-after-story-en.png',
          format: '9:16',
          width: 1080,
          height: 1920,
          concept: 'before_after_resume_story',
        },
      },
    },
    {
      id: 'meta-fr',
      language: 'FR',
      status: 'PAUSED',
      primaryText:
        "Votre CV ne devrait pas ressembler à l'offre. Resumora l'adapte en 3 étapes (ATS, FR/EN/ES). -20 % pour les 20 premiers — code LAUNCH20.",
      headline: 'Adaptez votre CV, sans copier',
      description: 'CV adaptés et compatibles ATS en FR/EN/ES. Paiement unique, sans abonnement.',
      callToAction: 'SHOP_NOW',
      destination:
        'https://resumora.net/pricing?utm_source=meta&utm_medium=paid&utm_campaign=launch_first20&utm_content=meta_fr',
      assets: {
        verticalVideo: {
          path: 'public/reels/tailor-fr.mp4',
          publicUrl: 'https://resumora.net/reels/tailor-fr.mp4',
          format: '9:16',
          width: 1080,
          height: 1920,
          durationSeconds: 49.1,
          concept: 'short_vertical_resume_demonstration',
        },
        beforeAfterSquare: {
          path: 'public/meta-ads/before-after-fr.png',
          publicUrl: 'https://resumora.net/meta-ads/before-after-fr.png',
          format: '1:1',
          width: 1080,
          height: 1080,
          concept: 'before_after_resume_presentation',
        },
        beforeAfterVertical: {
          path: 'public/meta-ads/before-after-story-fr.png',
          publicUrl: 'https://resumora.net/meta-ads/before-after-story-fr.png',
          format: '9:16',
          width: 1080,
          height: 1920,
          concept: 'before_after_resume_story',
        },
      },
    },
    {
      id: 'meta-es',
      language: 'ES',
      status: 'PAUSED',
      primaryText:
        'Tu CV no debería parecer la oferta. Resumora lo adapta en 3 pasos (ATS, ES/EN/FR). -20 % para los primeros 20 — código LAUNCH20.',
      headline: 'Adapta tu CV, sin copiarlo',
      description: 'CV adaptados y compatibles con ATS en ES/EN/FR. Pago único, sin suscripción.',
      callToAction: 'SHOP_NOW',
      destination:
        'https://resumora.net/pricing?utm_source=meta&utm_medium=paid&utm_campaign=launch_first20&utm_content=meta_es',
      assets: {
        verticalVideo: {
          path: 'public/reels/tailor-es.mp4',
          publicUrl: 'https://resumora.net/reels/tailor-es.mp4',
          format: '9:16',
          width: 1080,
          height: 1920,
          durationSeconds: 62.1,
          concept: 'short_vertical_resume_demonstration',
        },
        beforeAfterSquare: {
          path: 'public/meta-ads/before-after-es.png',
          publicUrl: 'https://resumora.net/meta-ads/before-after-es.png',
          format: '1:1',
          width: 1080,
          height: 1080,
          concept: 'before_after_resume_presentation',
        },
        beforeAfterVertical: {
          path: 'public/meta-ads/before-after-story-es.png',
          publicUrl: 'https://resumora.net/meta-ads/before-after-story-es.png',
          format: '9:16',
          width: 1080,
          height: 1920,
          concept: 'before_after_resume_story',
        },
      },
    },
  ],
});

function getDefaultMetaCampaignConfig() {
  return JSON.parse(JSON.stringify(DEFAULT_META_CAMPAIGN_CONFIG));
}

function validateMetaCampaignConfig(config = DEFAULT_META_CAMPAIGN_CONFIG) {
  const errors = [];
  const warnings = [];
  if (!config || typeof config !== 'object') {
    return { ok: false, errors: ['config_not_object'], warnings };
  }
  const account = config.account || {};
  if (account.campaignName !== META_CAMPAIGN_NAME) {
    errors.push('campaign_name_must_be_Resumora_Launch_Meta_Conversions');
  }
  if (String(account.objective || '') !== META_OBJECTIVE) {
    errors.push('objective_must_be_OUTCOME_SALES');
  }
  if (String(account.conversionEvent || '').toUpperCase() !== META_CONVERSION_EVENT) {
    errors.push('conversion_event_must_be_PURCHASE');
  }
  if (String(account.optimizationGoal || '') !== META_OPTIMIZATION_GOAL) {
    errors.push('optimization_goal_must_be_OFFSITE_CONVERSIONS');
  }
  if (String(account.geo || '').toUpperCase() !== 'CA') {
    errors.push('geo_must_be_Canada_only');
  }
  if (account.sharedBudget !== true) errors.push('shared_campaign_budget_required');

  const placements = new Set(
    Array.isArray(config.policy?.placementsList)
      ? config.policy.placementsList.map((x) => String(x).toLowerCase())
      : []
  );
  for (const required of [
    'facebook_feed',
    'facebook_story',
    'facebook_reels',
    'instagram_feed',
    'instagram_story',
    'instagram_reels',
    'threads_feed',
  ]) {
    if (!placements.has(required)) errors.push(`missing_placement_${required}`);
  }
  const adsetPlacements = config.adset?.placements || {};
  for (const platform of ['facebook', 'instagram']) {
    const arr = Array.isArray(adsetPlacements[platform]) ? adsetPlacements[platform] : [];
    for (const pos of ['feed', 'story', 'reels']) {
      if (!arr.includes(pos)) errors.push(`missing_adset_${platform}_${pos}`);
    }
  }
  const threadsArr = Array.isArray(adsetPlacements.threads) ? adsetPlacements.threads : [];
  if (!threadsArr.includes('feed')) errors.push('missing_adset_threads_feed');
  if (config.adset?.status && String(config.adset.status).toUpperCase() !== 'PAUSED') {
    errors.push('adset_must_be_paused_offline');
  }
  if (String(account.billingEvent || META_BILLING_EVENT) !== META_BILLING_EVENT) {
    errors.push('billing_event_unexpected');
  }

  const ads = Array.isArray(config.ads) ? config.ads : [];
  const seen = new Set();
  for (const ad of ads) {
    const lang = String(ad.language || '').toUpperCase();
    if (!['EN', 'FR', 'ES'].includes(lang)) errors.push(`ad_${ad.id || '?'}_invalid_language`);
    if (seen.has(lang)) errors.push(`duplicate_language_${lang}`);
    seen.add(lang);
    if (String(ad.status || 'PAUSED').toUpperCase() !== 'PAUSED') {
      errors.push(`ad_${ad.id || '?'}_must_be_paused_offline`);
    }
    if (!ad.headline) errors.push(`ad_${ad.id || '?'}_headline_missing`);
    if (!ad.primaryText) errors.push(`ad_${ad.id || '?'}_primary_text_missing`);
    if (!String(ad.destination || '').startsWith('https://resumora.net/')) {
      errors.push(`ad_${ad.id || '?'}_destination_must_be_resumora`);
    }
    const assets = ad.assets || {};
    if (!assets.verticalVideo || assets.verticalVideo.format !== '9:16') {
      errors.push(`ad_${ad.id || '?'}_vertical_video_9x16_required`);
    }
    if (!assets.beforeAfterSquare || assets.beforeAfterSquare.format !== '1:1') {
      errors.push(`ad_${ad.id || '?'}_before_after_square_required`);
    }
    if (!assets.beforeAfterVertical || assets.beforeAfterVertical.format !== '9:16') {
      errors.push(`ad_${ad.id || '?'}_before_after_vertical_required`);
    }
  }
  if (!['EN', 'FR', 'ES'].every((l) => seen.has(l))) {
    errors.push('must_include_EN_FR_ES_ads');
  }
  const policy = config.policy || {};
  if (Number(policy.maxInitialDepositCad) !== 10) {
    errors.push('max_initial_meta_deposit_must_be_10_CAD');
  }
  if (policy.autoRenew !== false) errors.push('auto_renew_must_be_false');
  if (policy.autoRecharge !== false) errors.push('auto_recharge_must_be_false');
  if (policy.ownerApprovalRequired !== true) errors.push('owner_approval_required');
  if (policy.personalFundingIsBusinessRevenue !== false) {
    errors.push('personal_funding_must_not_be_business_revenue');
  }
  if (Number(policy.revenueAllocationPct) !== 20) errors.push('revenue_allocation_must_be_20');
  return { ok: errors.length === 0, errors, warnings };
}

function applyMetaPromoPolicy(config, promo, nowMs = Date.now()) {
  const status = isLaunchPromoEligible(promo, nowMs);
  const ads = (config.ads || []).map((ad) => {
    if (status.eligible) {
      return {
        ...ad,
        promotionActive: true,
        primaryText: ad.primaryText,
        headline: ad.headline,
        description: ad.description,
        removedPromoText: [],
      };
    }
    const removed = [];
    const stripPromo = (text) =>
      String(text || '')
        .split(/(?<=[.!?])\s+/)
        .filter((sentence) => {
          if (META_PROMO_LINE_RE.test(sentence)) {
            removed.push(sentence.trim());
            return false;
          }
          return true;
        })
        .join(' ')
        .trim();
    const primaryText = stripPromo(ad.primaryText);
    const headline = stripPromo(ad.headline);
    const description = stripPromo(ad.description);
    return {
      ...ad,
      promotionActive: false,
      primaryText,
      headline,
      description,
      removedPromoText: removed,
    };
  });
  return {
    promoCode: META_PROMO_CODE,
    promotion: status,
    ads,
  };
}

function toMinorUnits(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

/**
 * Build API-ready offline Meta plan. Every object stays PAUSED. Shared campaign
 * budget is at campaign level; budgets at ad-set level are intentionally omitted.
 */
function buildMetaCampaignPlan(
  config = DEFAULT_META_CAMPAIGN_CONFIG,
  {
    promo = null,
    nowMs = Date.now(),
    pixelId = '',
    pageId = '',
    dailyBudgetCad = 0,
    lifetimeBudgetCad = 0,
    startTime = null,
    endTime = null,
    funding = null,
    ownerApproved = false,
  } = {}
) {
  const promoApplied = applyMetaPromoPolicy(config, promo, nowMs);
  const status = 'PAUSED';
  const budgetField = lifetimeBudgetCad > 0 ? 'lifetime_budget' : 'daily_budget';
  const budgetAmountCad = lifetimeBudgetCad > 0 ? lifetimeBudgetCad : dailyBudgetCad;
  const campaignPayload = {
    name: META_CAMPAIGN_NAME,
    objective: META_OBJECTIVE,
    buying_type: 'AUCTION',
    bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
    special_ad_categories: [],
    status,
  };
  if (budgetAmountCad > 0) campaignPayload[budgetField] = toMinorUnits(budgetAmountCad);
  const startsAt = startTime || new Date(nowMs).toISOString();
  const endsAt =
    endTime || (lifetimeBudgetCad > 0 ? new Date(nowMs + 2 * 86400000).toISOString() : null);

  const adsetPayload = {
    name: config.adset.name,
    status,
    optimization_goal: META_OPTIMIZATION_GOAL,
    billing_event: META_BILLING_EVENT,
    destination_type: 'WEBSITE',
    promoted_object: {
      ...(pixelId ? { pixel_id: String(pixelId) } : {}),
      custom_event_type: META_CONVERSION_EVENT,
    },
    targeting: {
      geo_locations: { countries: ['CA'] },
      age_min: Number(config.audience.ageMin) || 22,
      age_max: Number(config.audience.ageMax) || 54,
      // Threads included where supported; WhatsApp remains a messaging
      // integration and is not forced as a website-Purchase placement.
      publisher_platforms: ['facebook', 'instagram', 'threads'],
      facebook_positions: ['feed', 'story', 'reels'],
      instagram_positions: ['stream', 'story', 'reels'],
      threads_positions: ['feed'],
      targeting_automation: { advantage_audience: 1 },
      locale_language_ids_note: 'EN/FR/ES creative variants with Canadian targeting',
    },
    start_time: startsAt,
    ...(endsAt ? { end_time: endsAt } : {}),
  };

  const creatives = promoApplied.ads.map((ad) => ({
    id: ad.id,
    language: ad.language,
    status: 'PAUSED',
    pageId: pageId || null,
    destination: ad.destination,
    primaryText: ad.primaryText,
    headline: ad.headline,
    description: ad.description,
    callToAction: ad.callToAction,
    promotionActive: ad.promotionActive,
    assets: ad.assets,
    creativeSpec: {
      name: `Resumora_${ad.language}_${ad.id}`,
      object_story_spec: {
        page_id: pageId || '<META_PAGE_ID>',
        link_data: {
          link: ad.destination,
          message: ad.primaryText,
          name: ad.headline,
          description: ad.description,
          call_to_action: { type: ad.callToAction },
        },
      },
    },
  }));

  const assetKeys = ['verticalVideo', 'beforeAfterSquare', 'beforeAfterVertical'];
  const assetCreativeVariants = [];
  for (const ad of promoApplied.ads) {
    for (const assetKey of assetKeys) {
      const asset = ad.assets && ad.assets[assetKey];
      if (!asset) continue;
      const id = `${ad.id}-${assetKey}`;
      assetCreativeVariants.push({
        id,
        language: ad.language,
        assetKey,
        asset,
        format: asset.format,
        concept: asset.concept,
        status: 'PAUSED',
        promotionActive: ad.promotionActive,
        destination: ad.destination,
        primaryText: ad.primaryText,
        headline: ad.headline,
        description: ad.description,
        callToAction: ad.callToAction,
        creativeSpec: {
          name: `Resumora_${ad.language}_${assetKey}_${id}`,
          object_story_spec: {
            page_id: pageId || '<META_PAGE_ID>',
            link_data: {
              link: ad.destination,
              message: ad.primaryText,
              name: ad.headline,
              description: ad.description,
              call_to_action: { type: ad.callToAction },
              asset_upload_required: asset.path,
              asset_format: asset.format,
            },
          },
        },
      });
    }
  }
  const adPayloads = assetCreativeVariants.map((variant) => ({
    name: `Resumora_${variant.language}_${variant.assetKey}_${variant.id}`,
    campaign_id: '<CAMPAIGN_ID>',
    adset_id: '<AD_SET_ID>',
    creative_id: '<CREATIVE_ID>',
    status: 'PAUSED',
    language: variant.language,
    assetPath: variant.asset.path,
  }));

  return {
    account: config.account,
    policy: {
      ...config.policy,
      revenueAllocationPct: 20,
      maxInitialDepositCad: 10,
      autoRenew: false,
      autoRecharge: false,
      ownerApprovalRequired: true,
      personalFundingIsBusinessRevenue: false,
    },
    campaign: {
      name: META_CAMPAIGN_NAME,
      objective: META_OBJECTIVE,
      conversionEvent: META_CONVERSION_EVENT,
      optimizationGoal: META_OPTIMIZATION_GOAL,
      geo: 'CA',
      platforms: ['facebook', 'instagram', 'threads'],
      placements: META_PLACEMENTS,
      messagingIntegrationNote:
        'WhatsApp Business messaging remains integrated separately; website Sales/Purchase optimization stays on Facebook, Instagram and Threads eligible placements.',
      sharedBudget: true,
      status,
      livePublish: false,
      ownerApproved: ownerApproved === true,
      funding,
    },
    promotion: promoApplied.promotion,
    campaignPayload,
    adsetPayload,
    creatives,
    assetCreativeVariants,
    adPayloads,
    apiReady: true,
    willPublish: false,
  };
}

module.exports = {
  META_CAMPAIGN_NAME,
  META_OBJECTIVE,
  META_CONVERSION_EVENT,
  META_OPTIMIZATION_GOAL,
  META_BILLING_EVENT,
  META_PROMO_CODE,
  META_PROMO_LINE_RE,
  META_PLACEMENTS,
  META_AD_ACCOUNTS,
  DEFAULT_META_CAMPAIGN_CONFIG,
  getDefaultMetaCampaignConfig,
  validateMetaCampaignConfig,
  applyMetaPromoPolicy,
  buildMetaCampaignPlan,
  toMinorUnits,
};

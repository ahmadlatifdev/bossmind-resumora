/**
 * Offline Pinterest Ads campaign planner (Pinterest API v5-ready plan).
 * Safe to import with no credentials; no live calls or mutations occur.
 * One combined Canada-only web-conversions campaign with EN/FR/ES ad groups,
 * existing square/vertical assets, Pinterest Tag + Conversions API plan and
 * verified Stripe purchase tracking. All planned entities are PAUSED and must
 * pass central eligibility first.
 */
'use strict';

const { isLaunchPromoEligible } = require('./googleAdsCampaign');

const PINTEREST_CAMPAIGN_NAME = 'Resumora_Launch_Pinterest_Conversions';
const PINTEREST_OBJECTIVE = 'WEB_CONVERSIONS';
const PINTEREST_CONVERSION_EVENT = 'checkout';
const PINTEREST_PROMO_CODE = 'LAUNCH20';
const PINTEREST_PROMO_LINE_RE =
  /LAUNCH20|20\s*%|20%\s*off|-20\s*%|first\s+20|20\s+premiers|primeros\s+20|20\s+off/i;

const PINTEREST_AD_GROUPS = Object.freeze([
  {
    id: 'pin-en',
    name: 'Resumora_Pinterest_EN',
    language: 'EN',
    status: 'PAUSED',
    destination:
      'https://resumora.net/pricing?utm_source=pinterest&utm_medium=paid&utm_campaign=launch_first20&utm_content=pinterest_en',
    audienceThemes: [
      'professional_resume_designs',
      'ats_compatible_resumes',
      'career_development',
      'job_application_preparation',
    ],
    pins: [
      {
        id: 'pin-en-before-after',
        status: 'PAUSED',
        format: 'STANDARD_IMAGE',
        aspectRatio: '1:1',
        title: 'Resume before & after',
        description:
          'Professional, ATS-compatible resume tailored to the job. 20% off first 20 with LAUNCH20.',
        asset: {
          path: 'public/meta-ads/before-after-en.png',
          publicUrl: 'https://resumora.net/meta-ads/before-after-en.png',
          width: 1080,
          height: 1080,
        },
        destination:
          'https://resumora.net/pricing?utm_source=pinterest&utm_medium=paid&utm_campaign=launch_first20&utm_content=pinterest_pin_en_image',
      },
      {
        id: 'pin-en-video',
        status: 'PAUSED',
        format: 'VIDEO',
        aspectRatio: '9:16',
        title: 'Tailor your resume in 3 steps',
        description:
          'ATS-safe resume tailoring in EN/FR/ES. One-time pricing, secure Stripe checkout.',
        asset: {
          path: 'public/reels/tailor-en.mp4',
          publicUrl: 'https://resumora.net/reels/tailor-en.mp4',
          width: 1080,
          height: 1920,
        },
        destination:
          'https://resumora.net/pricing?utm_source=pinterest&utm_medium=paid&utm_campaign=launch_first20&utm_content=pinterest_pin_en_video',
      },
    ],
  },
  {
    id: 'pin-fr',
    name: 'Resumora_Pinterest_FR',
    language: 'FR',
    status: 'PAUSED',
    destination:
      'https://resumora.net/pricing?utm_source=pinterest&utm_medium=paid&utm_campaign=launch_first20&utm_content=pinterest_fr',
    audienceThemes: [
      'cv_professionnel',
      'cv_compatible_ats',
      'developpement_carriere',
      'preparation_candidature',
    ],
    pins: [
      {
        id: 'pin-fr-before-after',
        status: 'PAUSED',
        format: 'STANDARD_IMAGE',
        aspectRatio: '1:1',
        title: 'CV avant & après',
        description:
          "CV professionnel compatible ATS, adapté à l'offre. -20 % pour les 20 premiers avec LAUNCH20.",
        asset: {
          path: 'public/meta-ads/before-after-fr.png',
          publicUrl: 'https://resumora.net/meta-ads/before-after-fr.png',
          width: 1080,
          height: 1080,
        },
        destination:
          'https://resumora.net/pricing?utm_source=pinterest&utm_medium=paid&utm_campaign=launch_first20&utm_content=pinterest_pin_fr_image',
      },
      {
        id: 'pin-fr-video',
        status: 'PAUSED',
        format: 'VIDEO',
        aspectRatio: '9:16',
        title: 'Adaptez votre CV en 3 étapes',
        description: 'CV compatible ATS en FR/EN/ES. Paiement unique, paiement sécurisé Stripe.',
        asset: {
          path: 'public/reels/tailor-fr.mp4',
          publicUrl: 'https://resumora.net/reels/tailor-fr.mp4',
          width: 1080,
          height: 1920,
        },
        destination:
          'https://resumora.net/pricing?utm_source=pinterest&utm_medium=paid&utm_campaign=launch_first20&utm_content=pinterest_pin_fr_video',
      },
    ],
  },
  {
    id: 'pin-es',
    name: 'Resumora_Pinterest_ES',
    language: 'ES',
    status: 'PAUSED',
    destination:
      'https://resumora.net/pricing?utm_source=pinterest&utm_medium=paid&utm_campaign=launch_first20&utm_content=pinterest_es',
    audienceThemes: [
      'curriculum_profesional',
      'curriculum_compatible_ats',
      'desarrollo_profesional',
      'preparacion_postulacion',
    ],
    pins: [
      {
        id: 'pin-es-before-after',
        status: 'PAUSED',
        format: 'STANDARD_IMAGE',
        aspectRatio: '1:1',
        title: 'CV antes y después',
        description:
          'CV profesional compatible con ATS, adaptado a la oferta. -20 % para los primeros 20 con LAUNCH20.',
        asset: {
          path: 'public/meta-ads/before-after-es.png',
          publicUrl: 'https://resumora.net/meta-ads/before-after-es.png',
          width: 1080,
          height: 1080,
        },
        destination:
          'https://resumora.net/pricing?utm_source=pinterest&utm_medium=paid&utm_campaign=launch_first20&utm_content=pinterest_pin_es_image',
      },
      {
        id: 'pin-es-video',
        status: 'PAUSED',
        format: 'VIDEO',
        aspectRatio: '9:16',
        title: 'Adapta tu CV en 3 pasos',
        description: 'CV compatible con ATS en ES/EN/FR. Pago único, pago seguro con Stripe.',
        asset: {
          path: 'public/reels/tailor-es.mp4',
          publicUrl: 'https://resumora.net/reels/tailor-es.mp4',
          width: 1080,
          height: 1920,
        },
        destination:
          'https://resumora.net/pricing?utm_source=pinterest&utm_medium=paid&utm_campaign=launch_first20&utm_content=pinterest_pin_es_video',
      },
    ],
  },
]);

const DEFAULT_PINTEREST_CAMPAIGN_CONFIG = Object.freeze({
  version: 1,
  platform: 'pinterest_ads',
  account: {
    businessName: 'Resumora',
    website: 'https://resumora.net',
    currency: 'CAD',
    geo: 'CA',
    campaignName: PINTEREST_CAMPAIGN_NAME,
    objectiveType: PINTEREST_OBJECTIVE,
    status: 'PAUSED',
    billing: 'CONVERSION_OPTIMIZED_BIDDING_NOT_PAY_PER_CONVERSION',
    bidStrategy: 'AUTOMATED_CONVERSION_BIDDING',
    budgetMode: 'CENTRAL_SEQUENTIAL_ALLOCATOR',
    mobileFirst: true,
    duplicatePreventionKey: PINTEREST_CAMPAIGN_NAME,
  },
  policy: {
    fundingMode: 'net20',
    revenueAllocationPct: 20,
    combinedDailyTargetCad: 2,
    combinedMonthlyCeilingCad: 61,
    ownerApprovalRequired: true,
    autoRenew: false,
    autoRecharge: false,
    additionalPersonalFundingAllowed: false,
    personalFundingIsBusinessRevenue: false,
    promotionCode: PINTEREST_PROMO_CODE,
    promotionPolicy: 'active_only_while_valid',
  },
  tracking: {
    tagIdEnv: 'PINTEREST_TAG_ID',
    capiTokenEnv: 'PINTEREST_CAPI_TOKEN',
    conversionEvent: PINTEREST_CONVERSION_EVENT,
    purchaseEventName: PINTEREST_CONVERSION_EVENT,
    verifiedPurchaseEvent: 'PURCHASE',
    stripeAuthoritativeSource: 'checkout-success + verified Stripe webhook',
    destination:
      'https://resumora.net/pricing?utm_source=pinterest&utm_medium=paid&utm_campaign=launch_first20&utm_content=pinterest_en',
    utm: { utm_source: 'pinterest', utm_medium: 'paid', utm_campaign: 'launch_first20' },
    clickIdParam: 'epik',
    purchaseDeduplicationKey: 'stripe_session_id',
    consentAware: true,
    serverSideCapi: true,
  },
  targeting: {
    countries: ['CA'],
    languages: ['EN', 'FR', 'ES'],
    placements: ['Pinterest'],
    devices: ['MOBILE', 'TABLET', 'DESKTOP'],
    mobileFirst: true,
  },
  adGroups: JSON.parse(JSON.stringify(PINTEREST_AD_GROUPS)),
});

function getDefaultPinterestCampaignConfig() {
  return JSON.parse(JSON.stringify(DEFAULT_PINTEREST_CAMPAIGN_CONFIG));
}

function validatePinterestCampaignConfig(config) {
  const errors = [];
  const warnings = [];
  if (!config || typeof config !== 'object') {
    return { ok: false, errors: ['config_not_object'], warnings };
  }
  const account = config.account || {};
  if (account.campaignName !== PINTEREST_CAMPAIGN_NAME) {
    errors.push('campaign_name_must_be_Resumora_Launch_Pinterest_Conversions');
  }
  if (String(account.objectiveType || '') !== PINTEREST_OBJECTIVE) {
    errors.push('objective_must_be_WEB_CONVERSIONS');
  }
  if (String(account.geo || '').toUpperCase() !== 'CA') errors.push('geo_must_be_Canada_only');
  if (String(account.currency || '').toUpperCase() !== 'CAD') errors.push('currency_must_be_CAD');
  if (String(account.status || '').toUpperCase() !== 'PAUSED') {
    errors.push('campaign_must_be_paused_offline');
  }
  const targeting = config.targeting || {};
  if (!Array.isArray(targeting.countries) || targeting.countries.join(',') !== 'CA') {
    errors.push('targeting_countries_must_be_CA_only');
  }
  const policy = config.policy || {};
  if (Number(policy.revenueAllocationPct) !== 20) errors.push('revenue_allocation_must_be_20');
  if (Number(policy.combinedDailyTargetCad) !== 2) errors.push('combined_daily_target_must_be_2');
  if (Number(policy.combinedMonthlyCeilingCad) !== 61) {
    errors.push('combined_monthly_ceiling_must_be_61');
  }
  if (policy.autoRenew !== false) errors.push('auto_renew_must_be_false');
  if (policy.autoRecharge !== false) errors.push('auto_recharge_must_be_false');
  if (policy.additionalPersonalFundingAllowed !== false) {
    errors.push('additional_personal_funding_prohibited');
  }
  if (policy.ownerApprovalRequired !== true) errors.push('owner_approval_required');

  const tracking = config.tracking || {};
  if (String(tracking.destination || '').indexOf('utm_source=pinterest') === -1) {
    errors.push('tracking_utm_source_must_be_pinterest');
  }
  if (!tracking.tagIdEnv && !tracking.tagId) errors.push('pinterest_tag_reference_required');
  if (tracking.serverSideCapi === true && !tracking.capiTokenEnv && !tracking.capiToken) {
    errors.push('pinterest_capi_token_reference_required');
  }

  const groups = Array.isArray(config.adGroups) ? config.adGroups : [];
  const seenLanguages = new Set();
  const seenPinIds = new Set();
  for (const group of groups) {
    const label = group.id || group.name || '?';
    const lang = String(group.language || '').toUpperCase();
    if (!['EN', 'FR', 'ES'].includes(lang)) errors.push(`adgroup_${label}_invalid_language`);
    if (seenLanguages.has(lang)) errors.push(`duplicate_language_${lang}`);
    seenLanguages.add(lang);
    if (String(group.status || '').toUpperCase() !== 'PAUSED') {
      errors.push(`adgroup_${label}_must_be_paused_offline`);
    }
    const dest = String(group.destination || '');
    if (!dest.startsWith('https://resumora.net/') || dest.indexOf('utm_source=pinterest') === -1) {
      errors.push(`adgroup_${label}_destination_invalid`);
    }
    const pins = Array.isArray(group.pins) ? group.pins : [];
    if (pins.length === 0) errors.push(`adgroup_${label}_pins_required`);
    let hasSquare = false;
    let hasVertical = false;
    for (const pin of pins) {
      if (seenPinIds.has(pin.id)) errors.push(`duplicate_pin_id_${pin.id}`);
      seenPinIds.add(pin.id);
      if (String(pin.status || '').toUpperCase() !== 'PAUSED') {
        errors.push(`pin_${pin.id || '?'}_must_be_paused_offline`);
      }
      if (!String(pin.title || '').trim()) errors.push(`pin_${pin.id || '?'}_title_required`);
      if (String(pin.title || '').length > 100) errors.push(`pin_${pin.id || '?'}_title_too_long`);
      if (!String(pin.description || '').trim()) {
        errors.push(`pin_${pin.id || '?'}_description_required`);
      }
      if (String(pin.description || '').length > 500) {
        errors.push(`pin_${pin.id || '?'}_description_too_long`);
      }
      if (!String(pin.destination || '').startsWith('https://resumora.net/')) {
        errors.push(`pin_${pin.id || '?'}_destination_invalid`);
      }
      const asset = pin.asset || {};
      if (!String(asset.path || '').startsWith('public/')) {
        errors.push(`pin_${pin.id || '?'}_asset_path_invalid`);
      }
      if (!String(asset.publicUrl || '').startsWith('https://resumora.net/')) {
        errors.push(`pin_${pin.id || '?'}_asset_url_invalid`);
      }
      if (pin.aspectRatio === '1:1') hasSquare = true;
      if (pin.aspectRatio === '9:16' || pin.aspectRatio === '2:3') hasVertical = true;
    }
    if (!hasSquare) errors.push(`adgroup_${label}_square_asset_required`);
    if (!hasVertical) errors.push(`adgroup_${label}_vertical_or_video_asset_required`);
  }
  if (!['EN', 'FR', 'ES'].every((l) => seenLanguages.has(l))) {
    errors.push('must_include_EN_FR_ES_ad_groups');
  }
  return { ok: errors.length === 0, errors, warnings };
}

function applyPinterestPromoPolicy(config, promo, nowMs = Date.now()) {
  const status = isLaunchPromoEligible(promo, nowMs);
  const adGroups = (config.adGroups || []).map((group) => {
    const pins = (group.pins || []).map((pin) => {
      if (status.eligible) {
        return { ...pin, promotionActive: true, removedPromoText: [] };
      }
      const removedPromoText = [];
      const strip = (text) =>
        String(text || '')
          .split(/(?<=[.!?])\s+/)
          .filter((sentence) => {
            if (PINTEREST_PROMO_LINE_RE.test(sentence)) {
              removedPromoText.push(sentence.trim());
              return false;
            }
            return true;
          })
          .join(' ')
          .trim();
      return {
        ...pin,
        promotionActive: false,
        title: strip(pin.title) || pin.title,
        description: strip(pin.description),
        removedPromoText,
      };
    });
    return { ...group, pins };
  });
  return { promoCode: PINTEREST_PROMO_CODE, promotion: status, adGroups };
}

function buildPinterestCampaignPlan(config, promo = null, nowMs = Date.now()) {
  const validation = validatePinterestCampaignConfig(config);
  const promoResult = applyPinterestPromoPolicy(config, promo, nowMs);
  const status = promoResult.promotion.eligible
    ? 'PROMO_ACTIVE'
    : 'PROMO_DISCONTINUED_OR_UNVERIFIED';
  return {
    platform: 'pinterest_ads',
    campaignName: config.account?.campaignName || PINTEREST_CAMPAIGN_NAME,
    status: 'PAUSED',
    livePublish: false,
    publishableWithoutCredentials: false,
    validation,
    promoStatus: status,
    promotion: promoResult.promotion,
    objectiveType: PINTEREST_OBJECTIVE,
    billingMode: 'CONVERSION_OPTIMIZED_BIDDING_NOT_PAY_PER_CONVERSION',
    bidStrategy: 'AUTOMATED_CONVERSION_BIDDING',
    bidStrategyNote:
      'Conversion-optimized bidding is prepared only after verified purchase conversion tracking; it is not pay-per-conversion billing.',
    budget: {
      mode: 'CENTRAL_SEQUENTIAL_ALLOCATOR',
      combinedDailyTargetCad: 2,
      combinedMonthlyCeilingCad: 61,
      dailyBudgetOnCampaign: null,
      lifetimeSpendCapMicros: null,
      note: 'No independent daily budget is activated locally; central allocator enforces combined CA$2/day and CA$61/month.',
    },
    targeting: {
      countries: [...(config.targeting?.countries || [])],
      languages: [...(config.targeting?.languages || [])],
      placements: [...(config.targeting?.placements || ['Pinterest'])],
      devices: [...(config.targeting?.devices || [])],
      mobileFirst: true,
    },
    tracking: {
      ...(config.tracking || {}),
      pinterestTag: {
        tagIdEnv: 'PINTEREST_TAG_ID',
        status: 'PAUSED_PENDING_VERIFICATION',
      },
      conversionsApi: {
        tokenEnv: 'PINTEREST_CAPI_TOKEN',
        serverSide: true,
        status: 'PAUSED_PENDING_VERIFICATION',
      },
      verifiedStripePurchaseSource: '/checkout-success + verified Stripe webhook',
      duplicateConversionPrevention: true,
      refundAndDisputeReconciliation: 'Stripe authoritative ledger',
    },
    adGroups: promoResult.adGroups.map((group) => ({
      id: group.id,
      name: group.name,
      language: group.language,
      status: 'PAUSED',
      destination: group.destination,
      audienceThemes: [...(group.audienceThemes || [])],
      pins: (group.pins || []).map((pin) => ({
        ...pin,
        status: 'PAUSED',
        pinCreationPlan: {
          title: pin.title,
          description: pin.description,
          link: pin.destination,
          boardSection: 'Resumora',
          status: 'PAUSED',
        },
      })),
    })),
    duplicatePrevention: {
      deterministicCampaignName: PINTEREST_CAMPAIGN_NAME,
      checkExistingCampaignNamesFirst: true,
      neverCreateDuplicateIfNameExists: true,
    },
    requiresAccountVerification: true,
    requiresOwnerApproval: true,
    googleAdsRequired: false,
    readyForSubmission: false,
    blockedByMissingCredentials: true,
  };
}

module.exports = {
  PINTEREST_CAMPAIGN_NAME,
  PINTEREST_OBJECTIVE,
  PINTEREST_CONVERSION_EVENT,
  PINTEREST_PROMO_CODE,
  DEFAULT_PINTEREST_CAMPAIGN_CONFIG,
  getDefaultPinterestCampaignConfig,
  validatePinterestCampaignConfig,
  applyPinterestPromoPolicy,
  buildPinterestCampaignPlan,
};

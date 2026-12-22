/**
 * Offline Microsoft Advertising (Bing Ads) search campaign planner.
 * Safe to import with no credentials; no live calls or mutations occur.
 * One combined Canada-only search campaign with EN/FR/ES responsive search ads,
 * high-intent resume/ATS keywords, shared negative keywords, UET purchase
 * tracking plan and conversion-optimized bidding (not pay-per-conversion).
 * All planned entities are PAUSED and must pass central eligibility first.
 */
'use strict';

const { isLaunchPromoEligible } = require('./googleAdsCampaign');

const BING_CAMPAIGN_NAME = 'Resumora_Launch_Bing_Search';
const BING_OBJECTIVE = 'PURCHASE_CONVERSIONS';
const BING_CONVERSION_GOAL_NAME = 'Resumora Purchase';
const BING_PROMO_CODE = 'LAUNCH20';
const BING_PROMO_LINE_RE =
  /LAUNCH20|20\s*%|20%\s*off|-20\s*%|first\s+20|20\s+premiers|primeros\s+20|20\s+off/i;
const BING_MATCH_TYPES = Object.freeze(['EXACT', 'PHRASE', 'BROAD']);

const BING_SHARED_NEGATIVES = Object.freeze([
  'free',
  'gratuit',
  'gratuite',
  'gratis',
  'template',
  'templates',
  'modele',
  'modèle',
  'plantilla',
  'modelo',
  'examples',
  'example',
  'exemple',
  'ejemplo',
  'jobs',
  'salary',
  'salaire',
  'sueldo',
  'download',
  'telecharger',
  'télécharger',
  'descargar',
  'crack',
  'internship',
  'government',
  'reddit',
  'pdf',
  'indeed',
  'glassdoor',
  'course',
  'cours',
  'curso',
]);

const DEFAULT_BING_CAMPAIGN_CONFIG = Object.freeze({
  version: 1,
  platform: 'microsoft_bing_ads',
  account: {
    businessName: 'Resumora',
    website: 'https://resumora.net',
    currency: 'CAD',
    geo: 'CA',
    campaignName: BING_CAMPAIGN_NAME,
    campaignType: 'Search',
    status: 'PAUSED',
    objective: BING_OBJECTIVE,
    billing: 'CONVERSION_OPTIMIZED_BIDDING_NOT_PAY_PER_CONVERSION',
    bidStrategy: 'TARGET_CPA',
    dailyBudgetMode: 'CENTRAL_SEQUENTIAL_ALLOCATOR',
    sharedBudget: true,
    mobileFirst: true,
    duplicatePreventionKey: BING_CAMPAIGN_NAME,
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
    promotionCode: BING_PROMO_CODE,
    promotionPolicy: 'active_only_while_valid',
  },
  tracking: {
    uetTagEnv: 'BING_UET_TAG_ID',
    conversionGoalName: BING_CONVERSION_GOAL_NAME,
    conversionGoalType: 'EVENT',
    conversionEvent: 'purchase',
    stripeAuthoritativeSource: 'checkout-success + verified Stripe webhook',
    destination:
      'https://resumora.net/pricing?utm_source=bing&utm_medium=cpc&utm_campaign=launch_first20&utm_content=bing_en',
    utm: { utm_source: 'bing', utm_medium: 'cpc', utm_campaign: 'launch_first20' },
    autoTagging: 'msclkid',
    purchaseDeduplicationKey: 'stripe_session_id',
    consentAware: true,
  },
  targeting: {
    countries: ['CA'],
    languages: ['EN', 'FR', 'ES'],
    languageCodes: ['English', 'French', 'Spanish'],
    network: 'Search',
    devices: ['Mobile', 'Desktop', 'Tablet'],
    mobileBidAdjustmentPct: 15,
  },
  sharedNegativeKeywords: [...BING_SHARED_NEGATIVES],
  adGroups: [
    {
      id: 'bing-en',
      name: 'Resumora_Bing_EN',
      language: 'EN',
      status: 'PAUSED',
      destination:
        'https://resumora.net/pricing?utm_source=bing&utm_medium=cpc&utm_campaign=launch_first20&utm_content=bing_en',
      keywords: [
        { text: 'resumora', matchType: 'EXACT' },
        { text: 'resumora.net', matchType: 'EXACT' },
        { text: 'ai resume tailor', matchType: 'PHRASE' },
        { text: 'tailor resume to job description', matchType: 'PHRASE' },
        { text: 'ats resume checker', matchType: 'PHRASE' },
        { text: 'resume tailoring tool', matchType: 'PHRASE' },
        { text: 'resume optimization service', matchType: 'PHRASE' },
        { text: 'ats friendly resume builder', matchType: 'PHRASE' },
        { text: 'job application resume tool', matchType: 'PHRASE' },
      ],
      negativeKeywords: [
        'free',
        'template',
        'jobs',
        'salary',
        'download',
        'course',
        'indeed',
        'glassdoor',
      ],
      headlines: [
        'Tailor Your Resume to Any Job',
        'ATS-Safe Resume Tailoring',
        'Fix Copy-Paste Resumes',
        'Resume Tailoring Tool',
        'Match the Job Description',
        'EN · FR · ES Resumes',
        '20% Off First 20 — LAUNCH20',
        'Try Resumora Today',
        'One-Time Pricing',
        'Secure Stripe Checkout',
      ],
      descriptions: [
        'Tailor your resume to the job in 3 steps. ATS-safe. 20% off first 20 — LAUNCH20.',
        'Stop copy-pasting the job posting. Resumora aligns your resume honestly.',
        'One-time pricing, no subscription. Secure checkout via Stripe.',
        'EN/FR/ES tailored resumes for job seekers in Canada.',
      ],
      finalUrl:
        'https://resumora.net/pricing?utm_source=bing&utm_medium=cpc&utm_campaign=launch_first20&utm_content=bing_en',
    },
    {
      id: 'bing-fr',
      name: 'Resumora_Bing_FR',
      language: 'FR',
      status: 'PAUSED',
      destination:
        'https://resumora.net/pricing?utm_source=bing&utm_medium=cpc&utm_campaign=launch_first20&utm_content=bing_fr',
      keywords: [
        { text: 'resumora', matchType: 'EXACT' },
        { text: 'adapter cv offre emploi', matchType: 'PHRASE' },
        { text: 'cv ats ia', matchType: 'PHRASE' },
        { text: 'optimiser cv offre emploi', matchType: 'PHRASE' },
        { text: 'logiciel cv ats', matchType: 'PHRASE' },
        { text: 'outil cv ats', matchType: 'PHRASE' },
        { text: 'cv compatible ats', matchType: 'PHRASE' },
      ],
      negativeKeywords: [
        'gratuit',
        'gratuite',
        'modèle',
        'modele',
        'emploi',
        'salaire',
        'télécharger',
        'cours',
      ],
      headlines: [
        "Adaptez votre CV à l'offre",
        'CV compatible ATS',
        "Ne copiez plus l'offre",
        "Outil d'adaptation CV",
        '-20 % pour les 20 premiers',
        'CV en FR · EN · ES',
        'Adaptez, ne copiez pas',
        'Paiement unique',
        'Paiement sécurisé Stripe',
      ],
      descriptions: [
        "Adaptez votre CV à l'offre en 3 étapes. Compatible ATS. -20 % avec LAUNCH20.",
        "Ne copiez plus l'offre d'emploi. Resumora aligne vos points honnêtement.",
        'Plan Pro : Basic + PDF premium. Paiement unique, sans abonnement.',
        'Paiement sécurisé Stripe. -20 % pour les 20 premiers.',
      ],
      finalUrl:
        'https://resumora.net/pricing?utm_source=bing&utm_medium=cpc&utm_campaign=launch_first20&utm_content=bing_fr',
    },
    {
      id: 'bing-es',
      name: 'Resumora_Bing_ES',
      language: 'ES',
      status: 'PAUSED',
      destination:
        'https://resumora.net/pricing?utm_source=bing&utm_medium=cpc&utm_campaign=launch_first20&utm_content=bing_es',
      keywords: [
        { text: 'resumora', matchType: 'EXACT' },
        { text: 'adaptar curriculum oferta empleo', matchType: 'PHRASE' },
        { text: 'cv ats ia', matchType: 'PHRASE' },
        { text: 'optimizar curriculum oferta empleo', matchType: 'PHRASE' },
        { text: 'herramienta cv ats', matchType: 'PHRASE' },
        { text: 'curriculum compatible ats', matchType: 'PHRASE' },
      ],
      negativeKeywords: ['gratis', 'plantilla', 'modelo', 'empleo', 'sueldo', 'descargar', 'curso'],
      headlines: [
        'Adapta tu CV a cada oferta',
        'CV apto para ATS',
        'Deja de copiar la oferta',
        'Herramienta de CV ATS',
        '-20 % para los primeros 20',
        'CV en ES · EN · FR',
        'Adapta, no copies',
        'Pago único',
        'Pago seguro con Stripe',
      ],
      descriptions: [
        'Adapta tu CV a la oferta en 3 pasos. Apto para ATS. -20 % con LAUNCH20.',
        'Deja de copiar la oferta de empleo. Resumora alinea tus logros.',
        'Plan Pro: Basic + PDF premium. Pago único, sin suscripción.',
        'Pago seguro con Stripe. -20 % para los primeros 20.',
      ],
      finalUrl:
        'https://resumora.net/pricing?utm_source=bing&utm_medium=cpc&utm_campaign=launch_first20&utm_content=bing_es',
    },
  ],
});

function getDefaultBingCampaignConfig() {
  return JSON.parse(JSON.stringify(DEFAULT_BING_CAMPAIGN_CONFIG));
}

function validateBingCampaignConfig(config) {
  const errors = [];
  const warnings = [];
  if (!config || typeof config !== 'object') {
    return { ok: false, errors: ['config_not_object'], warnings };
  }
  const account = config.account || {};
  if (account.campaignName !== BING_CAMPAIGN_NAME) {
    errors.push('campaign_name_must_be_Resumora_Launch_Bing_Search');
  }
  if (String(account.campaignType || '') !== 'Search') errors.push('campaign_type_must_be_Search');
  if (String(account.geo || '').toUpperCase() !== 'CA') errors.push('geo_must_be_Canada_only');
  if (String(account.currency || '').toUpperCase() !== 'CAD') errors.push('currency_must_be_CAD');
  if (String(account.status || '').toUpperCase() !== 'PAUSED') {
    errors.push('campaign_must_be_paused_offline');
  }
  if (account.objective !== BING_OBJECTIVE) errors.push('objective_must_be_purchase_conversions');
  if (account.sharedBudget !== true) errors.push('shared_campaign_budget_required');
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
  if (String(tracking.destination || '').indexOf('utm_source=bing') === -1) {
    errors.push('tracking_utm_source_must_be_bing');
  }
  if (!tracking.uetTagEnv && !tracking.uetTagId) errors.push('uet_tag_reference_required');

  const sharedNegatives = new Set(
    (Array.isArray(config.sharedNegativeKeywords) ? config.sharedNegativeKeywords : []).map((k) =>
      String(k).toLowerCase()
    )
  );
  for (const required of ['free', 'template', 'jobs', 'salary']) {
    if (!sharedNegatives.has(required)) errors.push(`missing_shared_negative_${required}`);
  }

  const groups = Array.isArray(config.adGroups) ? config.adGroups : [];
  const seenLanguages = new Set();
  const seenNames = new Set();
  for (const group of groups) {
    const label = group.id || group.name || '?';
    const lang = String(group.language || '').toUpperCase();
    if (!['EN', 'FR', 'ES'].includes(lang)) errors.push(`adgroup_${label}_invalid_language`);
    if (seenLanguages.has(lang)) errors.push(`duplicate_language_${lang}`);
    seenLanguages.add(lang);
    if (String(group.status || '').toUpperCase() !== 'PAUSED') {
      errors.push(`adgroup_${label}_must_be_paused_offline`);
    }
    if (seenNames.has(group.name)) errors.push(`duplicate_adgroup_name_${group.name}`);
    seenNames.add(group.name);
    const dest = String(group.destination || '');
    if (!dest.startsWith('https://resumora.net/') || dest.indexOf('utm_source=bing') === -1) {
      errors.push(`adgroup_${label}_destination_invalid`);
    }
    if (!Array.isArray(group.keywords) || group.keywords.length === 0) {
      errors.push(`adgroup_${label}_keywords_required`);
    } else {
      for (const kw of group.keywords) {
        if (!kw || !String(kw.text || '').trim()) errors.push(`adgroup_${label}_empty_keyword`);
        if (!BING_MATCH_TYPES.includes(String(kw.matchType || '').toUpperCase())) {
          errors.push(`adgroup_${label}_invalid_match_type`);
        }
      }
    }
    const headlines = Array.isArray(group.headlines) ? group.headlines : [];
    const descriptions = Array.isArray(group.descriptions) ? group.descriptions : [];
    if (headlines.length < 3 || headlines.length > 15) {
      errors.push(`adgroup_${label}_headlines_must_be_3_to_15`);
    }
    for (const h of headlines) {
      if (String(h).length > 30) errors.push(`adgroup_${label}_headline_exceeds_30_chars`);
    }
    if (descriptions.length < 2 || descriptions.length > 5) {
      errors.push(`adgroup_${label}_descriptions_must_be_2_to_5`);
    }
    for (const d of descriptions) {
      if (String(d).length > 90) errors.push(`adgroup_${label}_description_exceeds_90_chars`);
    }
  }
  if (!['EN', 'FR', 'ES'].every((l) => seenLanguages.has(l))) {
    errors.push('must_include_EN_FR_ES_ad_groups');
  }
  return { ok: errors.length === 0, errors, warnings };
}

function applyBingPromoPolicy(config, promo, nowMs = Date.now()) {
  const status = isLaunchPromoEligible(promo, nowMs);
  const adGroups = (config.adGroups || []).map((group) => {
    if (status.eligible) {
      return {
        ...group,
        promotionActive: true,
        headlines: [...(group.headlines || [])],
        descriptions: [...(group.descriptions || [])],
        removedPromoLines: [],
      };
    }
    const removedPromoLines = [];
    const filterLines = (lines) =>
      (lines || []).filter((line) => {
        if (BING_PROMO_LINE_RE.test(String(line))) {
          removedPromoLines.push(String(line));
          return false;
        }
        return true;
      });
    let headlines = filterLines(group.headlines);
    let descriptions = filterLines(group.descriptions);
    if (headlines.length < 3) {
      headlines = headlines
        .concat(['Resumora Resume Tool', 'Tailor Your Resume', 'ATS-Safe Resumes'])
        .slice(0, 15);
    }
    if (descriptions.length < 2) {
      descriptions = descriptions
        .concat([
          'Tailor your resume to the job with Resumora. ATS-safe and simple.',
          'One-time pricing with secure Stripe checkout.',
        ])
        .slice(0, 5);
    }
    return {
      ...group,
      promotionActive: false,
      headlines,
      descriptions,
      removedPromoLines,
    };
  });
  return { promoCode: BING_PROMO_CODE, promotion: status, adGroups };
}

function buildBingCampaignPlan(config, promo = null, nowMs = Date.now()) {
  const validation = validateBingCampaignConfig(config);
  const promoResult = applyBingPromoPolicy(config, promo, nowMs);
  const status = promoResult.promotion.eligible
    ? 'PROMO_ACTIVE'
    : 'PROMO_DISCONTINUED_OR_UNVERIFIED';
  return {
    platform: 'microsoft_bing_ads',
    campaignName: config.account?.campaignName || BING_CAMPAIGN_NAME,
    status: 'PAUSED',
    livePublish: false,
    publishableWithoutCredentials: false,
    validation,
    promoStatus: status,
    promotion: promoResult.promotion,
    objective: BING_OBJECTIVE,
    billingMode: 'CONVERSION_OPTIMIZED_BIDDING_NOT_PAY_PER_CONVERSION',
    bidStrategy: 'TARGET_CPA',
    bidStrategyNote:
      'Conversion-optimized bidding is prepared only after a verified purchase conversion goal exists; it is not pay-per-conversion billing.',
    budget: {
      mode: 'CENTRAL_SEQUENTIAL_ALLOCATOR',
      combinedDailyTargetCad: 2,
      combinedMonthlyCeilingCad: 61,
      dailyBudgetOnCampaign: null,
      note: 'No independent daily budget is activated locally; central allocator enforces combined CA$2/day and CA$61/month.',
    },
    targeting: {
      countries: [...(config.targeting?.countries || [])],
      languages: [...(config.targeting?.languages || [])],
      languageCodes: [...(config.targeting?.languageCodes || [])],
      network: config.targeting?.network || 'Search',
      devices: [...(config.targeting?.devices || [])],
      mobileBidAdjustmentPct: Number(config.targeting?.mobileBidAdjustmentPct) || 0,
    },
    tracking: {
      ...(config.tracking || {}),
      uetConversionGoal: {
        name: BING_CONVERSION_GOAL_NAME,
        type: 'EVENT',
        event: 'purchase',
        status: 'PAUSED_PENDING_VERIFICATION',
      },
      serverSideVerifiedStripePurchase: true,
      duplicateConversionPrevention: true,
      refundAndDisputeReconciliation: 'Stripe authoritative ledger',
    },
    sharedNegativeKeywords: [...(config.sharedNegativeKeywords || [])],
    adGroups: promoResult.adGroups.map((group) => ({
      id: group.id,
      name: group.name,
      language: group.language,
      status: 'PAUSED',
      destination: group.destination,
      keywords: (group.keywords || []).map((kw) => ({
        text: kw.text,
        matchType: String(kw.matchType).toUpperCase(),
      })),
      negativeKeywords: [...(group.negativeKeywords || [])],
      responsiveSearchAd: {
        type: 'ResponsiveSearchAd',
        status: 'PAUSED',
        finalUrls: [group.finalUrl || group.destination],
        headlines: (group.headlines || []).map((text) => ({ text })),
        descriptions: (group.descriptions || []).map((text) => ({ text })),
        path1: 'pricing',
      },
    })),
    duplicatePrevention: {
      deterministicCampaignName: BING_CAMPAIGN_NAME,
      checkExistingCampaignNamesFirst: true,
      neverCreateDuplicateIfNameExists: true,
    },
    requiresAccountVerification: true,
    requiresOwnerApproval: true,
    requiresMetaSafetyRelease: false,
    googleAdsRequired: false,
    readyForSubmission: false,
    blockedByMissingCredentials: true,
  };
}

module.exports = {
  BING_CAMPAIGN_NAME,
  BING_OBJECTIVE,
  BING_CONVERSION_GOAL_NAME,
  BING_PROMO_CODE,
  BING_SHARED_NEGATIVES,
  DEFAULT_BING_CAMPAIGN_CONFIG,
  getDefaultBingCampaignConfig,
  validateBingCampaignConfig,
  applyBingPromoPolicy,
  buildBingCampaignPlan,
};

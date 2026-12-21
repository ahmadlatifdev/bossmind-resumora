/**
 * Offline Google Ads campaign planning + LAUNCH20 promotion policy.
 * Pure helpers (no I/O) so the EN/FR/ES Canada-only config can be validated
 * and tested before live Google Ads API credentials exist.
 */
'use strict';

const PROMO_CODE = 'LAUNCH20';
const GOOGLE_ADS_PROMO_LINE_RE =
  /LAUNCH20|20\s*%|20%\s*off|-20\s*%|first\s+20|20\s+premiers|primeros\s+20|20\s+off/i;

/**
 * Evaluate Stripe/Google promo availability.
 * Accepts either snake_case Stripe promotion-code fields or camelCase snapshots.
 * Eligible only when active, coupon valid, not expired, and below redemption cap.
 * @param {object|null} promo
 * @param {number} [nowMs]
 */
function isLaunchPromoEligible(promo, nowMs = Date.now()) {
  if (!promo || typeof promo !== 'object') {
    return { eligible: false, reason: 'missing_promo_status' };
  }
  const active = promo.active === true;
  if (!active) return { eligible: false, reason: 'promotion_inactive' };

  const couponValid =
    promo.couponValid === undefined && promo.coupon_valid === undefined
      ? true
      : Boolean(promo.couponValid ?? promo.coupon_valid);
  if (!couponValid) return { eligible: false, reason: 'coupon_invalid' };

  const redef = promo.timesRedeemed ?? promo.times_redeemed ?? 0;
  const maxRaw = promo.maxRedemptions ?? promo.max_redemptions ?? null;
  const timesRedeemed = Math.max(0, Number(redef) || 0);
  const maxRedemptions = maxRaw === null || maxRaw === undefined ? null : Number(maxRaw);
  if (Number.isFinite(maxRedemptions) && maxRedemptions > 0 && timesRedeemed >= maxRedemptions) {
    return { eligible: false, reason: 'redemption_limit_reached' };
  }

  const expiresRaw = promo.expiresAt ?? promo.expires_at ?? null;
  let expiresMs = NaN;
  if (typeof expiresRaw === 'number' && Number.isFinite(expiresRaw)) {
    expiresMs = expiresRaw > 1e12 ? expiresRaw : expiresRaw * 1000;
  } else if (expiresRaw) {
    expiresMs = Date.parse(String(expiresRaw));
  }
  if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
    return { eligible: false, reason: 'promotion_expired' };
  }

  return {
    eligible: true,
    reason: 'active',
    timesRedeemed,
    maxRedemptions,
    remainingRedemptions:
      Number.isFinite(maxRedemptions) && maxRedemptions > 0
        ? Math.max(0, maxRedemptions - timesRedeemed)
        : null,
  };
}

/**
 * Apply promotion policy to an offline config: when LAUNCH20 is not eligible,
 * remove promotional headlines/descriptions so promo wording is discontinued.
 * @param {object} config campaign config JSON
 * @param {object|null} promo Stripe/Google promo status snapshot
 * @param {number} [nowMs]
 */
function applyPromoPolicy(config, promo, nowMs = Date.now()) {
  const status = isLaunchPromoEligible(promo, nowMs);
  const campaigns = (config.campaigns || []).map((campaign) => {
    if (status.eligible) {
      return {
        ...campaign,
        promotionActive: true,
        headlines: [...(campaign.headlines || [])],
        descriptions: [...(campaign.descriptions || [])],
        removedPromoLines: [],
      };
    }
    const removedPromoLines = [];
    const headlines = (campaign.headlines || []).filter((line) => {
      if (GOOGLE_ADS_PROMO_LINE_RE.test(String(line))) {
        removedPromoLines.push(String(line));
        return false;
      }
      return true;
    });
    const descriptions = (campaign.descriptions || []).filter((line) => {
      if (GOOGLE_ADS_PROMO_LINE_RE.test(String(line))) {
        removedPromoLines.push(String(line));
        return false;
      }
      return true;
    });
    return {
      ...campaign,
      promotionActive: false,
      headlines,
      descriptions,
      removedPromoLines,
    };
  });
  return {
    promoCode: PROMO_CODE,
    promotion: status,
    campaigns,
  };
}

/**
 * Validate offline Google Ads config (structure/geo/language/copy counts).
 * Length limits are warnings to preserve existing English copy verbatim.
 */
function validateGoogleAdsConfig(config) {
  const errors = [];
  const warnings = [];
  if (!config || typeof config !== 'object') {
    return { ok: false, errors: ['config_not_object'], warnings };
  }
  const account = config.account || {};
  if (String(account.customerId || '').replace(/\D/g, '') !== '9753489156') {
    errors.push('account.customerId_must_be_9753489156');
  }
  if (String(account.currency || '').toUpperCase() !== 'CAD') {
    errors.push('account.currency_must_be_CAD');
  }
  if (String(account.geo || '').toUpperCase() !== 'CA') {
    errors.push('account.geo_must_be_CA');
  }
  const campaigns = Array.isArray(config.campaigns) ? config.campaigns : [];
  if (campaigns.length < 1) errors.push('campaigns_missing');
  const seenLanguages = new Set();
  const seenIds = new Set();
  for (const c of campaigns) {
    const lang = String(c.language || '').toUpperCase();
    if (!['EN', 'FR', 'ES'].includes(lang)) errors.push(`campaign_${c.id || '?'}_invalid_language`);
    if (seenLanguages.has(lang)) errors.push(`campaign_duplicate_language_${lang}`);
    seenLanguages.add(lang);
    if (seenIds.has(c.id)) errors.push(`campaign_duplicate_id_${c.id}`);
    seenIds.add(c.id);
    if (String(c.geo || '').toUpperCase() !== 'CA') {
      errors.push(`campaign_${c.id || '?'}_must_be_canada_only`);
    }
    if (String(c.status || '').toUpperCase() !== 'PAUSED') {
      errors.push(`campaign_${c.id || '?'}_must_be_paused_offline`);
    }
    const headlines = Array.isArray(c.headlines) ? c.headlines : [];
    const descriptions = Array.isArray(c.descriptions) ? c.descriptions : [];
    if (headlines.length < 3 || headlines.length > 15) {
      errors.push(`campaign_${c.id || '?'}_headlines_count_invalid`);
    }
    if (descriptions.length < 2 || descriptions.length > 4) {
      errors.push(`campaign_${c.id || '?'}_descriptions_count_invalid`);
    }
    for (const h of headlines) {
      if (String(h).length > 30) warnings.push(`headline_over_30_chars:${lang}:${h}`);
    }
    for (const d of descriptions) {
      if (String(d).length > 90) warnings.push(`description_over_90_chars:${lang}:${d}`);
    }
  }
  if (!['EN', 'FR', 'ES'].every((l) => seenLanguages.has(l))) {
    errors.push('must_include_EN_FR_ES_campaigns');
  }
  const policy = config.policy || {};
  if (Number(policy.combinedDailyAverageBudgetCad) !== 2) {
    errors.push('combinedDailyAverageBudgetCad_must_be_2');
  }
  if (Number(policy.combinedMonthlyCeilingCad) !== 61) {
    errors.push('combinedMonthlyCeilingCad_must_be_61');
  }
  if (String(policy.fundingMode || '') !== 'net20') {
    errors.push('fundingMode_must_be_net20');
  }
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Build API-ready offline campaign plan (always PAUSED; no live publish).
 * Budgets come from the combined finance engine/language rotation.
 */
function buildGoogleAdsPlan(config, finance, promo, nowMs = Date.now()) {
  const promoApplied = applyPromoPolicy(config, promo, nowMs);
  const rotationByLang = new Map(
    (finance && finance.languageRotation && finance.languageRotation.budgets
      ? finance.languageRotation.budgets
      : []
    ).map((b) => [b.language, b])
  );
  const campaigns = promoApplied.campaigns.map((c) => {
    const lang = String(c.language || '').toUpperCase();
    const budget = rotationByLang.get(lang) || { active: false, dailyBudgetCad: 0 };
    const active = !finance.paused && budget.active === true;
    return {
      ...c,
      status: 'PAUSED',
      shouldActivate: active,
      dailyBudgetCad: active ? budget.dailyBudgetCad : 0,
      promotionActive: promoApplied.promotion.eligible,
    };
  });
  return {
    account: config.account,
    policy: config.policy,
    promoCode: PROMO_CODE,
    promotion: promoApplied.promotion,
    finance: {
      paused: finance.paused,
      pauseReason: finance.pauseReason,
      currency: finance.currency,
      dailyAverageBudgetCad: finance.dailyAverageBudgetCad,
      monthlyCeilingCad: finance.monthlyCeilingCad,
      effectiveDailyBudgetCad: finance.effectiveDailyBudgetCad,
      availableFundingCad: finance.availableFundingCad,
      totalFundingCad: finance.totalFundingCad,
      revenueFundingCad: finance.revenueFundingCad,
      promoCreditAvailableCad: finance.promoCreditAvailableCad,
      reserveCad: finance.reserveCad,
    },
    languageRotation: finance.languageRotation,
    campaigns,
  };
}

module.exports = {
  PROMO_CODE,
  GOOGLE_ADS_PROMO_LINE_RE,
  isLaunchPromoEligible,
  applyPromoPolicy,
  validateGoogleAdsConfig,
  buildGoogleAdsPlan,
};

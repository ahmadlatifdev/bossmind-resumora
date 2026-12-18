/**
 * Advanced-support routing (server-side mirror of src/config/supportTeam.js).
 *
 * Plan-id mapping (canonical ids):
 *   - "Business"   → planId 'professional'
 *   - "Enterprise" → planId 'advanced'
 *
 * Basic and Pro ('basic' / 'balanced') keep the standard FAQ + bossmind369@gmail.com.
 */
const ADVANCED_SUPPORT_ROUTING = {
  en: 'advanced-support-en@resumora.net',
  fr: 'advanced-support-fr@resumora.net',
  es: 'advanced-support-es@resumora.net',
};

/** Canonical plan ids that receive advanced (priority human) support. */
const ADVANCED_SUPPORT_PLAN_IDS = ['professional', 'advanced'];

const STANDARD_SUPPORT_EMAIL = 'bossmind369@gmail.com';

function normalizeLang(lang) {
  const raw = String(lang || 'en')
    .toLowerCase()
    .slice(0, 2);
  return raw === 'fr' || raw === 'es' ? raw : 'en';
}

/**
 * Resolve the support email for a user, honoring advanced routing.
 * @param {string} [planId]
 * @param {string} [lang]
 * @param {string} [fallback]
 * @returns {string}
 */
function resolveSupportEmail(planId, lang, fallback = STANDARD_SUPPORT_EMAIL) {
  if (ADVANCED_SUPPORT_PLAN_IDS.includes(String(planId || ''))) {
    return ADVANCED_SUPPORT_ROUTING[normalizeLang(lang)] || ADVANCED_SUPPORT_ROUTING.en;
  }
  return fallback;
}

module.exports = {
  ADVANCED_SUPPORT_ROUTING,
  ADVANCED_SUPPORT_PLAN_IDS,
  STANDARD_SUPPORT_EMAIL,
  resolveSupportEmail,
};

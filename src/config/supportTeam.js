/**
 * Advanced-support routing for Business + Enterprise plans.
 *
 * Plan-id mapping (canonical ids from src/lib/plans.js):
 *   - "Business"   → planId 'professional'
 *   - "Enterprise" → planId 'advanced'
 *
 * Basic and Pro ('basic' / 'balanced') keep the standard FAQ + bossmind369@gmail.com.
 * Fill the email values below with the real per-language support inboxes once assigned.
 */
export const ADVANCED_SUPPORT_ROUTING = {
  en: 'advanced-support-en@resumora.net',
  fr: 'advanced-support-fr@resumora.net',
  es: 'advanced-support-es@resumora.net',
};

/** Canonical plan ids that receive advanced (priority human) support. */
export const ADVANCED_SUPPORT_PLAN_IDS = ['professional', 'advanced'];

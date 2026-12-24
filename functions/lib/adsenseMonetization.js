/**
 * Google AdSense monetization policy, readiness and verified revenue import.
 *
 * Important: AdSense approval, delivery and revenue are NOT claimed unless
 * independently verified. Publisher ID is reused (never create another
 * account). AdSense is revenue-generating and financially separate from paid
 * Google Ads. No ad code is injected into sensitive/paid pages or child-directed
 * properties without the required safeguards.
 */
'use strict';

const { FieldValue } = require('firebase-admin/firestore');

const PUBLISHER = Object.freeze({
  id: 'pub-4012521753139352',
  caPubId: 'ca-pub-4012521753139352',
  accountReuseOnly: true,
  newAdSenseAccountAllowed: false,
  separateFromPaidGoogleAds: true,
});

const ADS_TXT_LINE = 'google.com, pub-4012521753139352, DIRECT, f08c47fec0942fa0';
const ADS_TXT_CONTENT = `${ADS_TXT_LINE}\n`;

const CONSENT_POLICY = Object.freeze({
  scriptLoadRequiresConsent: true,
  personalizedAdsRequireExplicitConsent: true,
  nonPersonalizedAllowedWithoutPersonalizationConsent: true,
  childrenPersonalizedAdsAllowed: false,
  requirements: [
    'Load the AdSense library only after advertising consent is granted where required.',
    'Use a Google-certified CMP or Google Consent Mode v2 for EEA/UK/Switzerland traffic.',
    'Honor PIPEDA and Quebec Law 25 transparency/consent expectations for Canadian visitors.',
    'Disclose Google/third-party advertising cookies in the site privacy policy.',
    'Never fire ads on checkout, payment, paid-customer, account, admin or other sensitive pages.',
  ],
});

const INVALID_TRAFFIC_POLICY = Object.freeze({
  automatedClicksAllowed: false,
  incentivizedClicksAllowed: false,
  artificialImpressionsAllowed: false,
  hiddenOrStackedAdsAllowed: false,
  excessiveAutoRefreshAllowed: false,
  duplicateAdSenseScriptAllowed: false,
  maxAdUnitsPerPage: 3,
  minimumAutoRefreshSeconds: 30,
  prohibitions: [
    'No clicking own ads or asking others to click.',
    'No automated/bot traffic, click farms or incentivized clicks.',
    'No hidden, stacked or misleading ad placements.',
    'No repeated AdSense script injection or duplicate ad unit IDs.',
    'No rapid auto-refresh that inflates impressions.',
  ],
});

const PROJECT_ADSENSE_POLICIES = Object.freeze([
  Object.freeze({
    projectId: 'elegancyart',
    divisionId: 'elegancyart',
    domains: Object.freeze(['elegancyart.com']),
    adsenseEligible: true,
    ownerApproved: true, // Owner directed AdSense completion for ElegancyArt.
    siteVerified: false,
    adsTxtPresent: false,
    publisherCodePresent: false,
    consentManagementVerified: false,
    revenueImportEnabled: true,
    personalizedAdsAllowed: true,
    childDirectedDefault: false,
    restriction: null,
    maxAdUnitsPerPage: 3,
    allowedPlacements: Object.freeze([
      'public_content_pages',
      'blog_articles',
      'public_catalog_listing_pages',
    ]),
    prohibitedPathPatterns: Object.freeze([
      'checkout',
      'checkout-success',
      'success',
      'payment',
      'billing',
      'account',
      'admin',
      'login',
      'signup',
      'settings',
    ]),
    notes:
      'Target site for existing publisher pub-4012521753139352. Requires reachable HTTPS site, ads.txt, publisher code, privacy/CMP and verified AdSense approval before ads are enabled.',
  }),
  Object.freeze({
    projectId: 'resumora',
    divisionId: 'resumora',
    domains: Object.freeze(['resumora.net']),
    adsenseEligible: true,
    ownerApproved: false,
    siteVerified: false,
    adsTxtPresent: false,
    publisherCodePresent: false,
    consentManagementVerified: false,
    revenueImportEnabled: false,
    personalizedAdsAllowed: true,
    childDirectedDefault: false,
    restriction: 'PUBLIC_MARKETING_ONLY_OWNER_APPROVAL_REQUIRED',
    maxAdUnitsPerPage: 2,
    allowedPlacements: Object.freeze(['public_marketing_and_blog_pages_only']),
    prohibitedPathPatterns: Object.freeze([
      'checkout',
      'checkout-success',
      'success',
      'studio',
      'workspace',
      'account',
      'admin',
      'login',
      'signup',
      'payment',
      'billing',
      'settings',
      'dashboard',
      'app',
    ]),
    notes:
      'Do not automatically insert advertisements into checkout, paid customer interfaces or sensitive application pages. Separate owner approval required before any ad insertion.',
  }),
  Object.freeze({
    projectId: 'koki-dodi',
    divisionId: 'koki-dodi',
    domains: Object.freeze([]),
    adsenseEligible: false,
    ownerApproved: false,
    siteVerified: false,
    adsTxtPresent: false,
    publisherCodePresent: false,
    consentManagementVerified: false,
    revenueImportEnabled: false,
    personalizedAdsAllowed: false,
    childDirectedDefault: true,
    restriction: 'CHILD_DIRECTED_NO_PERSONALIZED_ADS',
    maxAdUnitsPerPage: 0,
    allowedPlacements: Object.freeze([]),
    prohibitedPathPatterns: Object.freeze(['*']),
    notes:
      'Children-oriented production/content. No personalized advertising to children; COPPA/GDPR-K/Quebec child privacy restrictions and child-directed consent controls are mandatory before any future eligibility review.',
  }),
  Object.freeze({
    projectId: 'ai-video',
    divisionId: 'koki-dodi',
    domains: Object.freeze([]),
    adsenseEligible: false,
    ownerApproved: false,
    siteVerified: false,
    adsTxtPresent: false,
    publisherCodePresent: false,
    consentManagementVerified: false,
    revenueImportEnabled: false,
    personalizedAdsAllowed: false,
    childDirectedDefault: false,
    restriction: 'NO_VERIFIED_PUBLIC_ADSENSE_WEBSITE',
    maxAdUnitsPerPage: 0,
    allowedPlacements: Object.freeze([]),
    prohibitedPathPatterns: Object.freeze(['*']),
    notes: 'No verified public website eligible for AdSense; not configured.',
  }),
  Object.freeze({
    projectId: 'tiktok-ai',
    divisionId: 'tiktok',
    domains: Object.freeze([]),
    adsenseEligible: false,
    ownerApproved: false,
    siteVerified: false,
    adsTxtPresent: false,
    publisherCodePresent: false,
    consentManagementVerified: false,
    revenueImportEnabled: false,
    personalizedAdsAllowed: false,
    childDirectedDefault: false,
    restriction: 'NO_VERIFIED_PUBLIC_ADSENSE_WEBSITE',
    maxAdUnitsPerPage: 0,
    allowedPlacements: Object.freeze([]),
    prohibitedPathPatterns: Object.freeze(['*']),
    notes: 'TikTok content operations are not an AdSense website property; not configured.',
  }),
  Object.freeze({
    projectId: 'bossmind-capital',
    divisionId: 'bossmind-capital',
    domains: Object.freeze([]),
    adsenseEligible: false,
    ownerApproved: false,
    siteVerified: false,
    adsTxtPresent: false,
    publisherCodePresent: false,
    consentManagementVerified: false,
    revenueImportEnabled: false,
    personalizedAdsAllowed: false,
    childDirectedDefault: false,
    restriction: 'INVESTMENT_DIVISION_EXCLUDED_FROM_ADVERTISING',
    maxAdUnitsPerPage: 0,
    allowedPlacements: Object.freeze([]),
    prohibitedPathPatterns: Object.freeze(['*']),
    notes: 'Investment division excluded from advertising; ledgers remain isolated.',
  }),
  Object.freeze({
    projectId: 'global-stock',
    divisionId: 'bossmind-capital',
    domains: Object.freeze([]),
    adsenseEligible: false,
    ownerApproved: false,
    siteVerified: false,
    adsTxtPresent: false,
    publisherCodePresent: false,
    consentManagementVerified: false,
    revenueImportEnabled: false,
    personalizedAdsAllowed: false,
    childDirectedDefault: false,
    restriction: 'INVESTMENT_DIVISION_EXCLUDED_FROM_ADVERTISING',
    maxAdUnitsPerPage: 0,
    allowedPlacements: Object.freeze([]),
    prohibitedPathPatterns: Object.freeze(['*']),
    notes: 'Investment research division excluded from advertising; ledgers remain isolated.',
  }),
]);

const LIVE_EVIDENCE = Object.freeze({
  verifiedAt: '2026-12-24',
  googleAdsConsoleSession: 'LOGIN_REQUIRED',
  ownerReportedDashboard: Object.freeze({
    website: 'elegancyart.com',
    publisherId: 'pub-4012521753139352',
    paymentProfile: 'COMPLETE_OWNER_REPORTED',
    advertisingSettings: 'CONFIRMED_OWNER_REPORTED',
    websiteConnection: 'COMPLETED_OWNER_REPORTED',
    initialOnboarding: 'COMPLETED_OWNER_REPORTED',
    independentlyVerified: false,
  }),
  publicWebsite: Object.freeze({
    domain: 'elegancyart.com',
    apexDnsARecord: false,
    apexDnsEvidence: 'DNS query returned SOA only; no A/AAAA record for elegancyart.com.',
    apexHttpReachable: false,
    wwwCnameTarget: 'ysqmljqm.up.railway.app',
    wwwHttpStatus: 404,
    wwwRailwayFallback: true,
    wwwTlsCertificateValid: false,
    wwwTlsEvidence: 'HTTPS certificate principal mismatch (www.elegancyart.com vs railway origin).',
    adsTxtReachable: false,
    observedAt: '2026-12-24',
  }),
  sourcesInspected: Object.freeze([
    'D:\\BossMind\\bossmind-elegancyart',
    'D:\\BossMind\\elegancyart',
    'github.com/ahmadlatifdev/elegancyart-ai',
    'github.com/ahmadlatifdev/bossmind-elegancyart',
    'github.com/ahmadlatifdev/bossmind-elegancyart-app',
    'Secret Manager project resumora-live (no AdSense credential entries)',
    'Google AdSense console (redirected to accounts.google.com sign-in)',
  ]),
  codeSearchResult:
    'No pub-4012521753139352, adsbygoogle, pagead2.googlesyndication, or ads.txt present in accessible sources.',
});

const ADSENSE_LIVE_STATUS = Object.freeze({
  publisher: PUBLISHER,
  website: 'elegancyart.com',
  approvalStatus: 'UNVERIFIED_GOOGLE_LOGIN_REQUIRED',
  reviewStatus: 'UNVERIFIED_GOOGLE_LOGIN_REQUIRED',
  publisherOwnershipStatus: 'UNVERIFIED_GOOGLE_LOGIN_REQUIRED',
  onboardingStatus: 'OWNER_REPORTED_COMPLETE_NOT_INDEPENDENTLY_VERIFIED',
  websiteConnectionStatus: 'NOT_SERVING_PUBLIC_HTTPS',
  publisherCodeStatus: 'NOT_FOUND_IN_ACCESSIBLE_SOURCES',
  adsTxtStatus: 'MISSING_OR_UNREACHABLE',
  consentStatus: 'NOT_VERIFIED_NO_CMP_OR_ADVERTISING_DISCLOSURE_FOUND',
  adDeliveryStatus: 'NOT_OBSERVED_WEBSITE_UNREACHABLE',
  revenueReportingStatus: 'NOT_VERIFIED_NO_REPORT_IMPORTED',
  autoAdsEnabled: false,
  liveAdsEnabled: false,
  financialClassification: 'revenue_generating_service_separate_from_paid_google_ads',
  googleAdsPaidCampaignsTouched: false,
  evidence: LIVE_EVIDENCE,
  policyIssues: Object.freeze([
    'elegancyart.com apex has no A/AAAA record, so the site and /ads.txt are unreachable at the AdSense property root.',
    'www.elegancyart.com points to a Railway origin returning HTTP 404 fallback with a TLS certificate mismatch.',
    'AdSense publisher script is not present in any accessible ElegancyArt source or live page.',
    'ads.txt is missing/not served at https://elegancyart.com/ads.txt.',
    'No Google-certified consent management platform or advertising consent integration was found.',
    'Existing ElegancyArt privacy page mentions cookies generally but not Google/third-party advertising cookies or consent choices.',
    'AdSense approval/review, delivery and revenue could not be verified because the Google AdSense console requires sign-in.',
  ]),
  blockers: Object.freeze([
    'Website host/DNS/TLS must be restored before AdSense can crawl or approve elegancyart.com.',
    'Publisher script, ads.txt and privacy/CMP must be deployed to the approved ElegancyArt site.',
    'Google AdSense console approval/review and delivery need authenticated live verification.',
    'Verified AdSense revenue reports or AdSense Management API OAuth credentials are required to import real earnings.',
  ]),
  ownerActions: Object.freeze([
    'Restore public HTTPS serving for https://elegancyart.com and https://www.elegancyart.com (apex A/AAAA/ALIAS record plus valid TLS on the origin).',
    'Deploy https://elegancyart.com/ads.txt with: google.com, pub-4012521753139352, DIRECT, f08c47fec0942fa0',
    'Deploy the AdSense library only after consent: https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4012521753139352 (crossorigin="anonymous").',
    'Publish an updated privacy/cookie policy and Google-certified CMP/Consent Mode v2 before enabling personalized ads.',
    'Sign in at https://adsense.google.com/adsense/u/0/pub-4012521753139352/home to verify site approval/review status, delivery and revenue; authorize Management API or provide a verified revenue export for import.',
    'For any additional BossMind project, give explicit per-project owner approval before introducing ads; Koki & Dodi must remain non-personalized/child-directed compliant or ad-free.',
  ]),
});

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function getAdsenseMonetizationStatus() {
  return clone(ADSENSE_LIVE_STATUS);
}

function getProjectAdsensePolicy(projectId) {
  const id = String(projectId || '')
    .toLowerCase()
    .trim();
  return PROJECT_ADSENSE_POLICIES.find((p) => p.projectId === id) || null;
}

function normalizePublisherId(value) {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  if (!raw) return '';
  return raw.startsWith('ca-') ? raw.slice(3) : raw;
}

function normalizeDomain(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./, '')
    .replace(/\.$/, '');
}

function pathMatchesProhibited(path, patterns) {
  const clean = String(path || '/')
    .toLowerCase()
    .split('?')[0]
    .split('#')[0];
  return (patterns || []).some((pattern) => {
    const p = String(pattern || '').toLowerCase();
    if (p === '*') return true;
    return clean === `/${p}` || clean.includes(`/${p}`) || clean.includes(p);
  });
}

/**
 * Fail-closed placement evaluation. Live ad insertion requires project policy,
 * owner approval, verified site/ads.txt/publisher code/CMP, consent, non-sensitive
 * page, child-directed safeguards, duplicate controls and invalid-traffic safety.
 */
function evaluateAdsensePlacement({
  projectId,
  path = '/',
  config = {},
  consent = {},
  isPaidCustomer = false,
  isSensitivePage = false,
  childDirected = false,
  personalizedRequested = true,
  alreadyLoadedScript = false,
  existingAdUnitsOnPage = 0,
  existingAdUnitIds = [],
  proposedAdUnitIds = [],
  autoRefreshSeconds = null,
  incentivizedClicks = false,
  automatedTraffic = false,
} = {}) {
  const policy = getProjectAdsensePolicy(projectId);
  const reasons = [];
  if (!policy) {
    return {
      projectId: String(projectId || ''),
      allowed: false,
      injectAds: false,
      shouldLoadScript: false,
      personalizedAllowed: false,
      nonPersonalizedOnly: true,
      maxAdUnitsPerPage: 0,
      reasons: ['unknown_project'],
    };
  }

  const cfg = {
    ownerApproved: policy.ownerApproved === true,
    siteVerified: policy.siteVerified === true,
    adsTxtPresent: policy.adsTxtPresent === true,
    publisherCodePresent: policy.publisherCodePresent === true,
    consentManagementVerified: policy.consentManagementVerified === true,
    childDirectedPrivacyControlsVerified: false,
    ...config,
  };

  if (!policy.adsenseEligible) reasons.push(policy.restriction || 'project_not_adsense_eligible');
  if (!cfg.ownerApproved) reasons.push('owner_approval_required');
  if (!cfg.siteVerified) reasons.push('site_not_verified');
  if (!cfg.adsTxtPresent) reasons.push('ads_txt_required');
  if (!cfg.publisherCodePresent) reasons.push('publisher_code_required');
  if (!cfg.consentManagementVerified) reasons.push('consent_management_required');

  const childDirectedEffective = childDirected || policy.childDirectedDefault === true;
  const personalizedAllowedByPolicy =
    policy.personalizedAdsAllowed === true && childDirectedEffective === false;

  if (policy.childDirectedDefault || policy.restriction === 'CHILD_DIRECTED_NO_PERSONALIZED_ADS') {
    if (!cfg.childDirectedPrivacyControlsVerified) {
      reasons.push('child_directed_privacy_controls_required');
    }
  }

  if (
    isPaidCustomer ||
    isSensitivePage ||
    pathMatchesProhibited(path, policy.prohibitedPathPatterns)
  ) {
    reasons.push('sensitive_or_paid_page_prohibited');
  }

  const advertisingConsent = Boolean(
    consent && (consent.advertising === true || consent.ads === true)
  );
  if (!advertisingConsent) reasons.push('advertising_consent_required');
  const consentAllowsPersonalization =
    advertisingConsent && consent && consent.personalizedAds !== false;

  if (alreadyLoadedScript) reasons.push('duplicate_adsense_script_blocked');
  const existingCount = Math.max(0, Number(existingAdUnitsOnPage) || 0);
  const maxAds = Number(policy.maxAdUnitsPerPage) || 0;
  if (existingCount >= maxAds) reasons.push('max_ad_units_per_page_exceeded');

  const seenExisting = new Set((existingAdUnitIds || []).map((x) => String(x)));
  const seenProposed = new Set();
  for (const id of proposedAdUnitIds || []) {
    const key = String(id);
    if (seenExisting.has(key) || seenProposed.has(key)) {
      reasons.push('duplicate_ad_unit_ids_blocked');
      break;
    }
    seenProposed.add(key);
  }
  if ((proposedAdUnitIds || []).length + existingCount > maxAds) {
    reasons.push('max_ad_units_per_page_exceeded');
  }

  if (autoRefreshSeconds != null) {
    const sec = Number(autoRefreshSeconds);
    if (!Number.isFinite(sec) || sec < INVALID_TRAFFIC_POLICY.minimumAutoRefreshSeconds) {
      reasons.push('excessive_ad_refresh_blocked');
    }
  }
  if (incentivizedClicks) reasons.push('invalid_traffic_prohibited');
  if (automatedTraffic) reasons.push('invalid_traffic_prohibited');

  const uniqueReasons = [...new Set(reasons)];
  const allowed = uniqueReasons.length === 0;
  const personalizedAllowed =
    allowed && personalizedRequested && personalizedAllowedByPolicy && consentAllowsPersonalization;
  const nonPersonalizedOnly = !personalizedAllowed;

  return {
    projectId: policy.projectId,
    allowed,
    injectAds: allowed,
    shouldLoadScript: allowed && !alreadyLoadedScript && advertisingConsent,
    personalizedAllowed,
    nonPersonalizedOnly,
    maxAdUnitsPerPage: maxAds,
    childDirected: childDirectedEffective,
    tagForChildDirectedTreatment: childDirectedEffective,
    tagForUnderAgeOfConsent: childDirectedEffective,
    reasons: uniqueReasons,
  };
}

function validateIsoDate(date, now = new Date()) {
  const value = String(date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw Object.assign(new Error('Row date must be YYYY-MM-DD'), { statusCode: 400 });
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw Object.assign(new Error(`Invalid calendar date: ${value}`), { statusCode: 400 });
  }
  const today = new Date(now).toISOString().slice(0, 10);
  if (value > today) {
    throw Object.assign(new Error(`Future report date not allowed: ${value}`), {
      statusCode: 400,
    });
  }
  return value;
}

function normalizeCents(row) {
  let cents;
  if (row.earningsCents != null) {
    const n = Number(row.earningsCents);
    if (!Number.isFinite(n)) {
      throw Object.assign(new Error('Row earningsCents must be numeric'), { statusCode: 400 });
    }
    cents = Math.round(n);
  } else if (row.earnings != null) {
    const n = Number(row.earnings);
    if (!Number.isFinite(n)) {
      throw Object.assign(new Error('Row earnings must be numeric'), { statusCode: 400 });
    }
    cents = Math.round(n * 100);
  } else {
    throw Object.assign(new Error('Row requires earningsCents or earnings'), { statusCode: 400 });
  }
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > 1e11) {
    throw Object.assign(new Error('Row earnings out of accepted non-negative range'), {
      statusCode: 400,
    });
  }
  return cents;
}

const ALLOWED_REPORT_SOURCES = Object.freeze(['adsense_management_api', 'owner_verified_export']);

/**
 * Import verified AdSense earnings into independent project ledger rows.
 * Deterministic per project/date/currency doc IDs replace on re-import, so
 * duplicate reporting cannot double-count. Non-USD requires explicit FX metadata.
 */
async function importAdsenseRevenue(
  db,
  {
    projectId = 'elegancyart',
    rows,
    reportSource,
    verified = false,
    fx = null,
    importedBy = 'admin',
    now = new Date(),
  } = {}
) {
  const policy = getProjectAdsensePolicy(projectId);
  if (!policy || !policy.revenueImportEnabled) {
    throw Object.assign(
      new Error(`AdSense revenue import is not enabled for project "${projectId}"`),
      { statusCode: 400 }
    );
  }
  if (verified !== true) {
    throw Object.assign(new Error('Verified AdSense report confirmation is required'), {
      statusCode: 400,
    });
  }
  if (!ALLOWED_REPORT_SOURCES.includes(reportSource)) {
    throw Object.assign(
      new Error(`reportSource must be one of: ${ALLOWED_REPORT_SOURCES.join(', ')}`),
      { statusCode: 400 }
    );
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    throw Object.assign(new Error('rows array is required and must not be empty'), {
      statusCode: 400,
    });
  }

  const aggregated = new Map();
  const seenRowKeys = new Set();
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i] || {};
    const date = validateIsoDate(row.date, now);
    const domain = normalizeDomain(row.domain);
    if (!policy.domains.includes(domain)) {
      throw Object.assign(
        new Error(`Row ${i + 1} domain "${domain}" is not allowed for ${policy.projectId}`),
        { statusCode: 400 }
      );
    }
    const publisherId = normalizePublisherId(row.publisherId || PUBLISHER.id);
    if (publisherId !== PUBLISHER.id) {
      throw Object.assign(
        new Error(`Row ${i + 1} publisherId must match existing ${PUBLISHER.id}`),
        { statusCode: 400 }
      );
    }
    const currency = String(row.currency || '')
      .trim()
      .toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw Object.assign(new Error(`Row ${i + 1} requires 3-letter currency`), {
        statusCode: 400,
      });
    }
    if (row.rowKey != null) {
      const key = String(row.rowKey);
      if (seenRowKeys.has(key)) {
        throw Object.assign(new Error(`Duplicate report rowKey: ${key}`), { statusCode: 400 });
      }
      seenRowKeys.add(key);
    }
    const originalCents = normalizeCents(row);
    const mapKey = `${date}|${currency}`;
    const current = aggregated.get(mapKey) || {
      date,
      currency,
      originalCents: 0,
      impressions: 0,
      clicks: 0,
      rowCount: 0,
    };
    current.originalCents += originalCents;
    current.impressions += Math.max(0, Math.round(Number(row.impressions) || 0));
    current.clicks += Math.max(0, Math.round(Number(row.clicks) || 0));
    current.rowCount += 1;
    aggregated.set(mapKey, current);
  }

  const collection = db.collection('financials');
  const written = [];
  let totalCents = 0;
  for (const day of aggregated.values()) {
    let amountCents;
    let fxUsed = null;
    if (day.currency === 'USD') {
      amountCents = day.originalCents;
    } else {
      const rate = Number(fx && fx.rateToUsd);
      if (!fx || !Number.isFinite(rate) || rate <= 0 || !fx.source || !fx.asOf) {
        throw Object.assign(
          new Error(
            `Non-USD currency ${day.currency} requires verified fx {rateToUsd, source, asOf}`
          ),
          { statusCode: 400 }
        );
      }
      amountCents = Math.round(day.originalCents * rate);
      fxUsed = {
        rateToUsd: rate,
        source: String(fx.source),
        asOf: String(fx.asOf),
      };
    }
    if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
      throw Object.assign(new Error('Normalized amount invalid'), { statusCode: 400 });
    }
    const docId = `adsense-${policy.projectId}-${day.date}-${day.currency.toLowerCase()}`;
    const payload = {
      projectId: policy.projectId,
      type: 'revenue',
      category: 'adsense',
      amountCents,
      currency: 'USD',
      originalAmountCents: day.originalCents,
      originalCurrency: day.currency,
      fx: fxUsed,
      monthKey: day.date.slice(0, 7),
      dayKey: day.date,
      description: `Verified AdSense earnings ${domainFor(policy)} ${day.date}`,
      source: 'adsense_report',
      reportSource,
      publisherId: PUBLISHER.id,
      reportRowCount: day.rowCount,
      impressions: day.impressions,
      clicks: day.clicks,
      verified: true,
      importedBy: String(importedBy || 'admin').slice(0, 80),
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    };
    await collection.doc(docId).set(payload, { merge: true });
    totalCents += amountCents;
    written.push({
      id: docId,
      date: day.date,
      currency: 'USD',
      originalCurrency: day.currency,
      originalAmountCents: day.originalCents,
      amountCents,
      rowCount: day.rowCount,
    });
  }

  return {
    imported: true,
    projectId: policy.projectId,
    publisherId: PUBLISHER.id,
    reportSource,
    verified: true,
    rowsReceived: rows.length,
    daysWritten: written.length,
    totalCents,
    written,
  };
}

function domainFor(policy) {
  return policy.domains[0] || '';
}

function summarizeAdsenseRevenue(rows, projectId = 'elegancyart') {
  const entries = (rows || []).filter(
    (r) => r && r.projectId === projectId && r.type === 'revenue' && r.category === 'adsense'
  );
  const byMonth = {};
  const byDate = {};
  let totalCents = 0;
  let impressions = 0;
  let clicks = 0;
  for (const row of entries) {
    const cents = Math.round(Number(row.amountCents) || 0);
    const date = row.dayKey || (row.createdAt ? String(row.createdAt).slice(0, 10) : '');
    const mk = row.monthKey || (date ? date.slice(0, 7) : '');
    totalCents += cents;
    byMonth[mk] = (byMonth[mk] || 0) + cents;
    if (date) byDate[date] = (byDate[date] || 0) + cents;
    impressions += Math.max(0, Number(row.impressions) || 0);
    clicks += Math.max(0, Number(row.clicks) || 0);
  }
  const dates = Object.keys(byDate).sort();
  return {
    projectId,
    currency: 'USD',
    ledgerEntryCount: entries.length,
    totalCents,
    impressions,
    clicks,
    byMonth,
    byDate,
    firstDate: dates[0] || null,
    lastDate: dates[dates.length - 1] || null,
    verified: entries.length > 0 && entries.every((r) => r.verified === true),
  };
}

function buildAdsenseDashboard({ rows = [], generatedAt = new Date().toISOString() } = {}) {
  return {
    generatedAt,
    publisher: PUBLISHER,
    status: getAdsenseMonetizationStatus(),
    consentPolicy: CONSENT_POLICY,
    invalidTrafficPolicy: INVALID_TRAFFIC_POLICY,
    adsTxt: {
      expectedUrl: 'https://elegancyart.com/ads.txt',
      line: ADS_TXT_LINE,
      content: ADS_TXT_CONTENT,
      liveStatus: 'MISSING_OR_UNREACHABLE',
    },
    revenue: summarizeAdsenseRevenue(rows, 'elegancyart'),
    projects: PROJECT_ADSENSE_POLICIES.map((p) => ({
      projectId: p.projectId,
      divisionId: p.divisionId,
      domains: p.domains,
      adsenseEligible: p.adsenseEligible,
      ownerApproved: p.ownerApproved,
      siteVerified: p.siteVerified,
      adsTxtPresent: p.adsTxtPresent,
      publisherCodePresent: p.publisherCodePresent,
      consentManagementVerified: p.consentManagementVerified,
      revenueImportEnabled: p.revenueImportEnabled,
      personalizedAdsAllowed: p.personalizedAdsAllowed,
      restriction: p.restriction,
      allowedPlacements: p.allowedPlacements,
      prohibitedPathPatterns: p.prohibitedPathPatterns,
      notes: p.notes,
    })),
    integration: {
      centralLedgerConnected: true,
      ledgerCollection: 'financials',
      independentProjectLedger: true,
      consolidatedUnderUmbrella: 'BOSSMIND',
      revenueImportRequiresVerifiedReport: true,
      revenueImportEndpoint: 'POST /api/admin/adsense-revenue',
      statusEndpoint: 'GET /api/admin/adsense-status',
      financialClassification: 'revenue_generating_service_separate_from_paid_google_ads',
      paidGoogleAdsCampaignsTouched: false,
    },
  };
}

module.exports = {
  PUBLISHER,
  ADS_TXT_LINE,
  ADS_TXT_CONTENT,
  CONSENT_POLICY,
  INVALID_TRAFFIC_POLICY,
  PROJECT_ADSENSE_POLICIES,
  LIVE_EVIDENCE,
  ADSENSE_LIVE_STATUS,
  ALLOWED_REPORT_SOURCES,
  getAdsenseMonetizationStatus,
  getProjectAdsensePolicy,
  evaluateAdsensePlacement,
  importAdsenseRevenue,
  summarizeAdsenseRevenue,
  buildAdsenseDashboard,
  normalizePublisherId,
  normalizeDomain,
};

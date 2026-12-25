/**
 * BOSSMIND unified business umbrella policy/registry (pure data + helpers).
 *
 * Legal status: BOSSMIND is an owner-confirmed registered Ontario sole
 * proprietorship business name (BIN 1001859833, registered 2026-12-24). It is
 * unincorporated and a business name, not a corporation. Wording in this module
 * must never claim incorporation (Inc./Ltd./LLC/Corporation). This module is not
 * legal or tax advice; official sources are listed for verification.
 */
'use strict';

const BUSINESS = Object.freeze({
  name: 'BOSSMIND',
  displayName: 'BOSSMIND — Central Business',
  preferredStructure: 'one_ontario_sole_proprietorship_business_name',
  legalStructure: 'sole_proprietorship',
  incorporated: false,
  registered: true,
  registrationStatus: 'REGISTERED_OWNER_CONFIRMED',
  registrationType: 'Ontario business name registration (sole proprietorship; unincorporated)',
  businessIdentificationNumber: '1001859833',
  registrationDate: '2026-12-24',
  registrationEmail: 'bossmind369@gmail.com',
  industryCode: '5415',
  industryDescription: 'Computer Systems Design and Related Services',
  registrationVerificationBasis:
    'Owner-confirmed completed Ontario Business Registry registration details supplied 2026-12-24; automated independent certificate lookup not performed.',
  availabilityStatus: 'REGISTERED_NAME_CONFIRMED_BY_OWNER',
  expectedRenewalDate: '2031-12-24',
  renewalNote:
    'Ontario business-name registrations expire every 5 years; renew within 6 months before to 60 days after expiry (confirm the exact expiry date on the official registration record).',
  legalDisclaimer:
    'Preliminary compliance research only; not legal or tax advice. BOSSMIND is an Ontario registered sole proprietorship business name (unincorporated; not a corporation). Confirm structure, names, tax and securities obligations with a qualified Ontario lawyer/accountant.',
});

const LEGAL_SOURCES = Object.freeze({
  ontarioBusinessRegistryAllServices: {
    url: 'https://www.ontario.ca/page/ontario-business-registry-all-services',
    verified: [
      'Business Name Registration expires every 5 years and must be renewed within 6 months before to 60 days after expiry.',
      'Sole Proprietorship registration/renewal fee: CA$60 (General Partnership etc. CA$60; limited partnership CA$210).',
    ],
  },
  ontarioFees: {
    url: 'https://www.ontario.ca/page/cost-time-required-to-register-change-search-for-business-name-corporation-not-for-profit',
    verified: [
      'Business Names Act new registration/renewal: Immediate — CA$60 online; CA$60 by mail.',
      'Profile report CA$8; certificate of status CA$26; certificate of no match CA$26.',
      'Business corporation incorporation CA$300 (not required for sole proprietorship business-name registration).',
    ],
  },
  ontarioBusinessNamesAct: {
    url: 'https://www.ontario.ca/laws/statute/90b17',
    verified: [
      'Business Names Act restricts carrying on business or identifying to the public under a name other than the person/corporation legal name unless the name is registered, subject to the Act.',
      'Registered-name contracts/invoices requirements are set out in the Act; additional operating-name registration may be required depending on how a name is used.',
    ],
  },
  ontarioBusinessNameSearch: {
    url: 'https://www.appmybizaccount.gov.on.ca/onbis/master/entry.pub?applicationCode=onbis-master&businessService=registerItemSearch',
    note: 'Official OBR public basic search; automated access was blocked by a security CAPTCHA during audit, so name availability is not confirmed.',
  },
  craGstHst: {
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/when-register-charge.html',
    verified: [
      'Most businesses are small suppliers and do not have to register for GST/HST until exceeding CA$30,000 in taxable supplies over four consecutive calendar quarters or in a single calendar quarter.',
      'Registration may be voluntary; registration/collection rules depend on taxable supplies and place of supply.',
    ],
  },
  craSoleProprietorship: {
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/small-businesses-self-employed-income/setting-your-business/sole-proprietorship.html',
    verified: [
      'A sole proprietorship is unincorporated, owned by one individual, with no separate legal status; the owner assumes business risks including personal assets.',
      'Business net income is reported on the owner’s T1 return; Form T2125 reports business/professional income and expenses; GST/HST registration may be required.',
    ],
  },
  craReportBusinessIncome: {
    url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/sole-proprietorships-partnerships/report-business-income-expenses.html',
    verified: ['Form T2125 is used to report business or professional income and expenses.'],
  },
  oscGettingRegistered: {
    url: 'https://www.osc.ca/en/industry/registration-and-compliance/getting-registered',
    verified: [
      'Any business advising on or trading in securities, or managing investment funds in Ontario must be registered under the Ontario Securities Act unless an exemption applies.',
    ],
  },
  oscExemptMarket: {
    url: 'https://www.osc.ca/en/industry/companies/selling-securities-ontario/exempt-market',
    verified: [
      'The exempt market allows securities to be offered under prospectus exemptions; exemptions depend on the specific distribution and investor circumstances.',
    ],
  },
});

const REGISTRATION_ASSESSMENT = Object.freeze({
  preferredPath:
    'Ontario sole proprietorship business name registration completed for BOSSMIND (owner-confirmed 2026-12-24; BIN 1001859833; CA$60 / 5 years).',
  mandatoryOntarioFeeCad: 60,
  validityYears: 5,
  renewalWindow: '6 months before to 60 days after expiry (official OBR guide).',
  nameAvailability:
    'Registered 2026-12-24 as BOSSMIND (Ontario BIN 1001859833); owner-confirmed after successful Ontario filing. Earlier automated CAPTCHA-blocked search is no longer outstanding.',
  registrationStatus: 'REGISTERED_OWNER_CONFIRMED',
  registrationDate: '2026-12-24',
  businessIdentificationNumber: '1001859833',
  registrationEmail: 'bossmind369@gmail.com',
  industryCode: '5415',
  industryDescription: 'Computer Systems Design and Related Services',
  legalStructure: 'sole_proprietorship',
  incorporated: false,
  projectsEligibleUnderUmbrella: [
    'Resumora.net — product/brand division; contracts/invoices should identify the Ontario registered BOSSMIND business name (BIN 1001859833) after owner review.',
    'Koki & Dodi — production/brand division; confirm whether any public-facing contracting uses the division name.',
    'ElegancyArt — brand/creative-products division; confirm whether separate operating-name registration is required.',
    'TikTok operations — managed content/distribution division; commercial monetization review required.',
    'BossMind Capital — internal investment division; strict fund isolation; separate securities review required.',
  ],
  separateRegistrationTriggers: [
    'Carrying on business or identifying to the public under a business name other than the registered BOSSMIND name (Ontario Business Names Act).',
    'Any project that contracts, invoices, hires, or opens a separate business bank/merchant account in a different name.',
    'Any securities offering/advising/managing third-party funds under BossMind Capital without registration or an available exemption.',
    'International tax/GST/HST/import/export or digital-services obligations identified by an accountant.',
  ],
  additionalFeesKnown: [
    'Business name registration/renewal CA$60 (5 years) — registration completed per owner confirmation 2026-12-24 (BIN 1001859833); renewal fee may apply at renewal.',
    'Optional profile report CA$8 / certificate of status CA$26 — not mandatory for basic business-name registration.',
    'No separate Ontario registration fee is confirmed as mandatory for each brand/product division; counsel/accountant should confirm based on actual contracts and public-facing name use.',
    'Securities registration/exemption costs for BossMind Capital are separate and not quoted here; obtain professional advice before any third-party investment activity.',
  ],
  notes: [
    'Adding “by BOSSMIND” does not automatically eliminate registration requirements for every project or name.',
    'BOSSMIND registration is complete per owner confirmation (Ontario BIN 1001859833, registered 2026-12-24). Never claim BOSSMIND is a corporation or incorporated (no Inc./Ltd./LLC/Corporation).',
    'Registration was completed and paid by the owner; this automation did not file or pay the CA$60 fee.',
  ],
});

const DIVISIONS = Object.freeze([
  {
    id: 'resumora',
    divisionName: 'Resumora.net',
    ownershipLabel: 'Resumora — A product by BOSSMIND',
    shortDisclosure: 'A product by BOSSMIND',
    type: 'product',
    projectIds: ['resumora'],
    operatingStatus: 'active',
    commercial: true,
    advertisingEligible: true,
    advertisingConfigured: true,
    investmentFundsIsolated: false,
    advertisingPolicy: {
      fundingMode: 'net20',
      maxVerifiedNetRevenuePct: 20,
      maxInitialLifetimeCad: 10,
      combinedDailyTargetCad: 2,
      combinedMonthlyCeilingCad: 61,
      projectIndependentBudget: true,
      crossProjectTransfersAllowed: false,
      autoRecharge: false,
      autoRenew: false,
      personalFundingAllowed: false,
      emergencyStopRequired: true,
    },
    legalAssessment:
      'Likely eligible as a product/brand of BOSSMIND if customer contracts, invoices and receipts identify BOSSMIND appropriately; confirm with counsel/accountant.',
  },
  {
    id: 'koki-dodi',
    divisionName: 'Koki & Dodi',
    ownershipLabel: 'Koki & Dodi — A production by BOSSMIND',
    shortDisclosure: 'A production by BOSSMIND',
    type: 'production',
    projectIds: ['koki-dodi', 'ai-video'],
    operatingStatus: 'building',
    commercial: true,
    advertisingEligible: true,
    advertisingConfigured: false,
    investmentFundsIsolated: false,
    advertisingPolicy: {
      fundingMode: 'net20',
      maxVerifiedNetRevenuePct: 20,
      projectIndependentBudget: true,
      crossProjectTransfersAllowed: false,
      autoRecharge: false,
      autoRenew: false,
      personalFundingAllowed: false,
      emergencyStopRequired: true,
      configured: false,
      note: 'No published advertising budget authorized; must be configured separately after verified revenue.',
    },
    legalAssessment:
      'Production/brand use under BOSSMIND may be eligible; if it carries on business publicly under a separate name, confirm whether Ontario business-name registration is required.',
  },
  {
    id: 'elegancyart',
    divisionName: 'ElegancyArt',
    ownershipLabel: 'ElegancyArt — A brand by BOSSMIND',
    shortDisclosure: 'A brand by BOSSMIND',
    type: 'brand',
    projectIds: ['elegancyart'],
    operatingStatus: 'paused',
    commercial: true,
    advertisingEligible: true,
    advertisingConfigured: false,
    investmentFundsIsolated: false,
    advertisingPolicy: {
      fundingMode: 'net20',
      maxVerifiedNetRevenuePct: 20,
      projectIndependentBudget: true,
      crossProjectTransfersAllowed: false,
      autoRecharge: false,
      autoRenew: false,
      personalFundingAllowed: false,
      emergencyStopRequired: true,
      configured: false,
      note: 'Catalog/paused; checkout only if configured; no ad budget authorized.',
    },
    legalAssessment:
      'Brand use under BOSSMIND may be eligible without separate registration if only a product/brand line; confirm contracting, invoices and marketplace business-verification name requirements.',
  },
  {
    id: 'bossmind-capital',
    divisionName: 'BossMind Capital',
    ownershipLabel: 'BossMind Capital — An investment division of BOSSMIND',
    shortDisclosure: 'An investment division of BOSSMIND',
    type: 'investment_division',
    projectIds: ['bossmind-capital', 'global-stock'],
    operatingStatus: 'paused',
    commercial: false,
    advertisingEligible: false,
    advertisingConfigured: false,
    investmentFundsIsolated: true,
    advertisingPolicy: {
      fundingMode: 'none',
      eligible: false,
      reason: 'investment_division_excluded_from_advertising',
      projectIndependentBudget: true,
      crossProjectTransfersAllowed: false,
      note: 'Investment funds strictly isolated from operating funds; no advertising spend.',
    },
    legalAssessment:
      'Securities review required separately. Advising/trading in securities or managing investment funds may require OSC registration or an exemption; internal own-fund research must remain separated from client/operating funds.',
  },
  {
    id: 'tiktok',
    divisionName: 'TikTok operations',
    ownershipLabel: 'TikTok operations — Managed by BOSSMIND',
    shortDisclosure: 'Managed by BOSSMIND',
    type: 'content_monetization',
    projectIds: ['tiktok-ai'],
    operatingStatus: 'paused',
    commercial: true,
    advertisingEligible: false,
    advertisingConfigured: false,
    investmentFundsIsolated: false,
    advertisingPolicy: {
      fundingMode: 'net20',
      maxVerifiedNetRevenuePct: 20,
      projectIndependentBudget: true,
      crossProjectTransfersAllowed: false,
      autoRecharge: false,
      autoRenew: false,
      personalFundingAllowed: false,
      emergencyStopRequired: true,
      configured: false,
      note: 'Content/distribution/monetization only; no paid ad budget authorized.',
    },
    legalAssessment:
      'Managed operations division; preserve existing platform identities/assets; platform business verification may require BOSSMIND registration documents once confirmed.',
  },
  {
    id: 'future',
    divisionName: 'Future BossMind projects',
    ownershipLabel: 'A BossMind division',
    shortDisclosure: 'A BossMind division',
    type: 'umbrella_placeholder',
    projectIds: [],
    operatingStatus: 'planned',
    commercial: false,
    advertisingEligible: false,
    advertisingConfigured: false,
    investmentFundsIsolated: false,
    advertisingPolicy: {
      fundingMode: 'net20',
      maxVerifiedNetRevenuePct: 20,
      projectIndependentBudget: true,
      crossProjectTransfersAllowed: false,
      autoRecharge: false,
      autoRenew: false,
      personalFundingAllowed: false,
      emergencyStopRequired: true,
      configured: false,
    },
    legalAssessment:
      'Evaluate registration and compliance requirements before launch and before adding any paid advertising.',
  },
]);

const ADVERTISING_FUND_POLICY = Object.freeze({
  globalMaxVerifiedEligibleNetRevenuePct: 20,
  netRevenueExclusions: ['applicable_taxes', 'payment_processing_fees', 'refunds', 'disputes'],
  independentProjectBudgets: true,
  crossProjectTransfersAllowed: false,
  automaticPersonalFundingAllowed: false,
  unauthorizedCardChargesAllowed: false,
  automaticRechargeAllowed: false,
  automaticBudgetIncreaseAllowed: false,
  automaticSuspensionWhenFundsExhausted: true,
  emergencyStopProtectionsRequired: true,
  googleAdsPausedUntouched: true,
  resumora: Object.freeze({
    maxInitialLifetimeCad: 10,
    combinedDailyTargetCad: 2,
    combinedMonthlyCeilingCad: 61,
  }),
  excludedProjectIds: Object.freeze(['bossmind-capital', 'global-stock']),
});

const EXISTING_PROJECT_INVENTORY = Object.freeze([
  {
    projectId: 'resumora',
    name: 'Resumora',
    divisionId: 'resumora',
    classification: 'active_product',
  },
  {
    projectId: 'koki-dodi',
    name: 'Koki & Dodi',
    divisionId: 'koki-dodi',
    classification: 'production_division',
  },
  {
    projectId: 'elegancyart',
    name: 'ElegancyArt',
    divisionId: 'elegancyart',
    classification: 'brand_paused',
  },
  {
    projectId: 'ai-video',
    name: 'AI Video Generator',
    divisionId: 'koki-dodi',
    classification: 'production_tool_building',
  },
  {
    projectId: 'tiktok-ai',
    name: 'TikTok AI',
    divisionId: 'tiktok',
    classification: 'content_monetization_paused',
  },
  {
    projectId: 'bossmind-capital',
    name: 'BossMind Capital',
    divisionId: 'bossmind-capital',
    classification: 'investment_division_paused',
  },
  {
    projectId: 'global-stock',
    name: 'Global Stock Trade',
    divisionId: 'bossmind-capital',
    classification: 'financial_research_paused',
  },
]);

const OWNERSHIP_DISCLOSURES = Object.freeze([
  {
    divisionId: 'resumora',
    identity: 'Resumora — A product by BOSSMIND',
    footer: 'Resumora — A product by BOSSMIND',
    legalPolicy:
      'Resumora is a product operated under the BOSSMIND business umbrella. BOSSMIND is an Ontario registered sole proprietorship business name (BIN 1001859833, registered 2026-12-24).',
    invoice:
      'Product: Resumora | Operated by BOSSMIND — Ontario registered business name, BIN 1001859833',
    receipt: 'Resumora — A product by BOSSMIND',
    paymentPage: 'Resumora — A product by BOSSMIND. Payments processed by Stripe.',
    socialBio: 'Resumora — A product by BOSSMIND',
    status: 'READY_FOR_OWNER_REVIEW_REGISTERED',
  },
  {
    divisionId: 'koki-dodi',
    identity: 'Koki & Dodi — A production by BOSSMIND',
    footer: 'Koki & Dodi — A production by BOSSMIND',
    legalPolicy:
      'Koki & Dodi is a production division under the BOSSMIND business umbrella. BOSSMIND is an Ontario registered sole proprietorship business name (BIN 1001859833, registered 2026-12-24).',
    invoice:
      'Production: Koki & Dodi | Operated by BOSSMIND — Ontario registered business name, BIN 1001859833',
    receipt: 'Koki & Dodi — A production by BOSSMIND',
    paymentPage: 'Koki & Dodi — A production by BOSSMIND',
    socialBio: 'Koki & Dodi — A production by BOSSMIND',
    status: 'READY_FOR_OWNER_REVIEW_REGISTERED',
  },
  {
    divisionId: 'elegancyart',
    identity: 'ElegancyArt — A brand by BOSSMIND',
    footer: 'ElegancyArt — A brand by BOSSMIND',
    legalPolicy:
      'ElegancyArt is a brand division under the BOSSMIND business umbrella. BOSSMIND is an Ontario registered sole proprietorship business name (BIN 1001859833, registered 2026-12-24).',
    invoice:
      'Brand: ElegancyArt | Operated by BOSSMIND — Ontario registered business name, BIN 1001859833',
    receipt: 'ElegancyArt — A brand by BOSSMIND',
    paymentPage: 'ElegancyArt — A brand by BOSSMIND',
    socialBio: 'ElegancyArt — A brand by BOSSMIND',
    status: 'READY_FOR_OWNER_REVIEW_REGISTERED',
  },
  {
    divisionId: 'bossmind-capital',
    identity: 'BossMind Capital — An investment division of BOSSMIND',
    footer: 'BossMind Capital — An investment division of BOSSMIND',
    legalPolicy:
      'BossMind Capital is an internal investment division of BOSSMIND (Ontario registered sole proprietorship business name, BIN 1001859833); investment funds are isolated from operating funds. Securities-registration/exemption review pending professional advice.',
    invoice:
      'Not for third-party investment solicitation until securities compliance review is complete.',
    receipt: 'BossMind Capital — An investment division of BOSSMIND',
    paymentPage: 'BossMind Capital — An investment division of BOSSMIND',
    socialBio: 'BossMind Capital — An investment division of BOSSMIND',
    status: 'PENDING_SECURITIES_LEGAL_REVIEW',
  },
  {
    divisionId: 'tiktok',
    identity: 'TikTok operations — Managed by BOSSMIND',
    footer: 'TikTok operations — Managed by BOSSMIND',
    legalPolicy:
      'TikTok content and monetization operations are managed by BOSSMIND. BOSSMIND is an Ontario registered sole proprietorship business name (BIN 1001859833, registered 2026-12-24).',
    invoice:
      'TikTok operations | Managed by BOSSMIND — Ontario registered business name, BIN 1001859833',
    receipt: 'TikTok operations — Managed by BOSSMIND',
    paymentPage: 'TikTok operations — Managed by BOSSMIND',
    socialBio: 'TikTok operations — Managed by BOSSMIND',
    status: 'READY_FOR_OWNER_REVIEW_REGISTERED',
  },
]);

const FORBIDDEN_UNVERIFIED_CLAIMS = Object.freeze([
  /\bBossMind\s+(Inc\.?|Ltd\.?|LLC|Corporation|Corp\.?)\b/i,
  /\bregistered\s+BossMind\b/i,
  /\bBossMind\s+is\s+(a\s+)?registered\b/i,
  /\bBossMind\s+(is\s+)?incorporated\b/i,
]);

function getDivisionById(divisionId) {
  const id = String(divisionId || '')
    .toLowerCase()
    .trim();
  return DIVISIONS.find((d) => d.id === id && id !== 'future') || DIVISIONS[DIVISIONS.length - 1];
}

function getDivisionForProject(projectId) {
  const id = String(projectId || '')
    .toLowerCase()
    .trim();
  return (
    DIVISIONS.find((d) => d.projectIds.includes(id)) || DIVISIONS.find((d) => d.id === 'future')
  );
}

function getProjectRegistryMetadata(projectId) {
  const division = getDivisionForProject(projectId);
  return {
    divisionId: division.id,
    divisionName: division.divisionName,
    ownershipLabel: division.ownershipLabel,
    shortDisclosure: division.shortDisclosure,
    divisionType: division.type,
    commercial: division.commercial === true,
    advertisingEligible: division.advertisingEligible === true,
    advertisingConfigured: division.advertisingConfigured === true,
    investmentFundsIsolated: division.investmentFundsIsolated === true,
  };
}

function getOwnershipDisclosure(divisionId) {
  return OWNERSHIP_DISCLOSURES.find((d) => d.divisionId === divisionId) || null;
}

function hasUnverifiedRegisteredClaim(text) {
  const value = String(text || '');
  return FORBIDDEN_UNVERIFIED_CLAIMS.some((re) => re.test(value));
}

/**
 * Evaluate umbrella advertising funding policy for any project. Independent
 * project budgets; never transfers funds; excludes investment division.
 */
function evaluateProjectAdvertisingPolicy({
  projectId,
  verifiedEligibleNetRevenueUsd = 0,
  requestedBudgetUsd = 0,
  explicitOwnerApproval = false,
  projectConfigured = null,
} = {}) {
  const division = getDivisionForProject(projectId);
  const project = String(projectId || '')
    .toLowerCase()
    .trim();
  const net = Number(verifiedEligibleNetRevenueUsd);
  const eligibleNet = Number.isFinite(net) && net > 0 ? net : 0;
  const maxBy20PctUsd = Math.floor(eligibleNet * 0.2 * 100 + 1e-9) / 100;
  const requested =
    Number.isFinite(Number(requestedBudgetUsd)) && Number(requestedBudgetUsd) > 0
      ? Number(requestedBudgetUsd)
      : 0;
  const base = {
    projectId: project,
    divisionId: division.id,
    divisionName: division.divisionName,
    ownershipLabel: division.ownershipLabel,
    advertisingEligible: division.advertisingEligible === true,
    advertisingConfigured:
      projectConfigured === null
        ? division.advertisingConfigured === true
        : projectConfigured === true,
    independentBudget: true,
    crossProjectTransfersAllowed: false,
    autoRecharge: false,
    autoRenew: false,
    personalFundingAllowed: false,
    eligibleNetRevenueUsd: eligibleNet,
    maxBy20PctUsd,
    requestedBudgetUsd: requested,
    explicitOwnerApproval: explicitOwnerApproval === true,
  };
  if (
    ADVERTISING_FUND_POLICY.excludedProjectIds.includes(project) ||
    division.advertisingEligible === false
  ) {
    return {
      ...base,
      allowedSpendUsd: 0,
      allowedDailyCad: 0,
      decision: 'BLOCKED',
      reason: division.investmentFundsIsolated
        ? 'investment_division_excluded_from_advertising'
        : 'project_advertising_not_configured_or_not_eligible',
    };
  }
  const allowed = Math.min(requested, maxBy20PctUsd);
  if (division.id === 'resumora') {
    // USD/CAD conversion and live caps are enforced in the existing central
    // advertising fund; expose the CAD policy here for dashboard/documentation.
    base.resumoraCapsCad = ADVERTISING_FUND_POLICY.resumora;
  }
  if (!base.advertisingConfigured) {
    return {
      ...base,
      allowedSpendUsd: 0,
      allowedDailyCad: 0,
      decision: 'BLOCKED',
      reason: 'project_advertising_not_configured',
    };
  }
  if (maxBy20PctUsd <= 0 || requested <= 0) {
    return {
      ...base,
      allowedSpendUsd: 0,
      allowedDailyCad: 0,
      decision: 'BLOCKED',
      reason: 'no_verified_eligible_net_revenue_or_zero_request',
    };
  }
  if (!base.explicitOwnerApproval) {
    return {
      ...base,
      allowedSpendUsd: Math.round(allowed * 100) / 100,
      allowedDailyCad: division.id === 'resumora' ? Math.min(allowed, 2) : null,
      decision: 'BLOCKED',
      reason: 'owner_approval_required_for_exact_expenditure',
    };
  }
  return {
    ...base,
    allowedSpendUsd: Math.round(allowed * 100) / 100,
    allowedDailyCad: division.id === 'resumora' ? Math.min(allowed, 2) : null,
    decision: allowed > 0 ? 'ELIGIBLE_OWNER_APPROVAL_PRESENT' : 'BLOCKED',
    reason:
      allowed > 0
        ? 'within_20pct_verified_net_revenue'
        : 'no_verified_eligible_net_revenue_or_zero_request',
  };
}

function getUmbrellaStatus() {
  return {
    business: BUSINESS,
    registration: REGISTRATION_ASSESSMENT,
    divisions: DIVISIONS,
    ownershipDisclosures: OWNERSHIP_DISCLOSURES,
    advertisingFundPolicy: ADVERTISING_FUND_POLICY,
    existingProjectInventory: EXISTING_PROJECT_INVENTORY,
    legalSources: LEGAL_SOURCES,
    generatedAt: new Date().toISOString(),
  };
}

module.exports = {
  BUSINESS,
  LEGAL_SOURCES,
  REGISTRATION_ASSESSMENT,
  DIVISIONS,
  ADVERTISING_FUND_POLICY,
  EXISTING_PROJECT_INVENTORY,
  OWNERSHIP_DISCLOSURES,
  FORBIDDEN_UNVERIFIED_CLAIMS,
  getDivisionById,
  getDivisionForProject,
  getProjectRegistryMetadata,
  getOwnershipDisclosure,
  hasUnverifiedRegisteredClaim,
  evaluateProjectAdvertisingPolicy,
  getUmbrellaStatus,
};

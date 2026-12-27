/**
 * resumePlans — single source of truth for server-side plan capabilities.
 * Mirrors src/lib/plans.js TIER_LIMITS (downloads/edits/luxury PDFs) and adds
 * career-guide / interview-training / formatting tiers.
 *
 * Enforced everywhere resume endpoints resolve a plan: parseResumeUpload
 * (edits) and generateResumePDF (downloads + luxury templates + guides).
 * Counters are lifetime (users/{uid}.editsUsed / downloadsUsed) and are never
 * reset on reload.
 */
'use strict';

const { canonicalPlanId } = require('./editAllowance');

const PLAN_CAPABILITIES = Object.freeze({
  basic: Object.freeze({
    label: 'Basic',
    downloads: 3,
    edits: 1,
    luxuryPdfs: false,
    careerGuides: false,
    interviewTraining: false,
    jobAssistant: false,
    careerServices: false,
    formatting: 'basic', // ATS-safe plain template
  }),
  balanced: Object.freeze({
    label: 'Pro',
    downloads: 5,
    edits: 2,
    luxuryPdfs: true,
    careerGuides: true,
    interviewTraining: true,
    jobAssistant: true,
    careerServices: false,
    formatting: 'luxury',
  }),
  professional: Object.freeze({
    label: 'Business',
    downloads: Infinity,
    edits: 3,
    luxuryPdfs: true,
    careerGuides: true,
    interviewTraining: true,
    jobAssistant: true,
    careerServices: true,
    formatting: 'luxury',
  }),
  advanced: Object.freeze({
    label: 'Enterprise',
    downloads: 5,
    edits: 3,
    luxuryPdfs: true,
    careerGuides: true,
    interviewTraining: true,
    jobAssistant: true,
    careerServices: true,
    formatting: 'luxury',
  }),
});

const NEXT_TIER = Object.freeze({
  basic: 'balanced',
  balanced: 'professional',
  professional: null,
  advanced: null,
});

// The three plan-gated luxury PDF assets (Pro/Business only).
// File names match the client list in src/lib/luxuryPdf.js and the bundled
// copies in functions/assets/luxury-pdfs/ (storage is primary; bundled is the
// guaranteed fallback so downloads always work).
const LUXURY_PDF_ASSETS = Object.freeze([
  Object.freeze({ fileName: 'luxury-resume-templates.pdf', title: 'Luxury Resume Templates' }),
  Object.freeze({ fileName: 'luxury-cover-letter-guide.pdf', title: 'Luxury Cover Letter Guide' }),
  Object.freeze({ fileName: 'luxury-career-guide.pdf', title: 'Luxury Career Guide' }),
]);

/** Whitelist validation for luxury PDF downloads (never a user-provided path). */
function validateLuxuryAsset(fileName) {
  const asset = LUXURY_PDF_ASSETS.find((a) => a.fileName === String(fileName));
  return asset ? { ok: true, asset } : { ok: false, error: 'Invalid fileName' };
}

function getPlanCapabilities(planId) {
  const plan = canonicalPlanId(planId) || 'basic';
  return PLAN_CAPABILITIES[plan] || PLAN_CAPABILITIES.basic;
}

/**
 * Download allowance decision (never mutates state — caller persists increment).
 * Returns the exact next tier for upgrade messages.
 */
function evaluateDownloads(planId, used = 0) {
  const plan = canonicalPlanId(planId) || 'basic';
  const caps = getPlanCapabilities(plan);
  const limit = caps.downloads;
  const usedNum = Math.max(0, Number(used) || 0);
  const allowed = limit === Infinity ? true : usedNum < limit;
  const next = NEXT_TIER[plan];
  return {
    allowed,
    plan,
    label: caps.label,
    limit,
    used: usedNum,
    remaining: limit === Infinity ? Infinity : Math.max(0, limit - usedNum),
    nextPlan: next
      ? {
          id: next,
          label: getPlanCapabilities(next).label,
          downloads: getPlanCapabilities(next).downloads,
        }
      : null,
  };
}

/** Plan-gated entitlements for responses (no counters). */
function planSummary(planId, downloadsUsed = 0) {
  const plan = canonicalPlanId(planId) || 'basic';
  const caps = getPlanCapabilities(plan);
  const d = evaluateDownloads(plan, downloadsUsed);
  return {
    id: plan,
    label: caps.label,
    capabilities: {
      downloadsLimit: caps.downloads,
      downloadsUsed: d.used,
      downloadsRemaining: d.remaining,
      luxuryPdfs: caps.luxuryPdfs,
      careerGuides: caps.careerGuides,
      interviewTraining: caps.interviewTraining,
      jobAssistant: caps.jobAssistant,
      careerServices: caps.careerServices,
      formatting: caps.formatting,
      editsLimit: caps.edits,
    },
  };
}

module.exports = {
  PLAN_CAPABILITIES,
  NEXT_TIER,
  LUXURY_PDF_ASSETS,
  validateLuxuryAsset,
  getPlanCapabilities,
  evaluateDownloads,
  planSummary,
};

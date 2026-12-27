'use strict';

/**
 * Independent entitlement matrix verification — Basic / Pro / Business / Enterprise.
 * Asserts every cell of the plan-entitlement matrix directly against the
 * single source of truth (resumePlans + editAllowance). No production access.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PLAN_CAPABILITIES,
  getPlanCapabilities,
  evaluateDownloads,
  planSummary,
} = require('../lib/resumePlans');
const {
  evaluateEditAllowance,
  resolveEditDecision,
  editConsumption,
} = require('../lib/editAllowance');

const CASES = [
  {
    plan: 'basic',
    label: 'Basic',
    downloads: 3,
    edits: 1,
    luxuryPdfs: false,
    careerGuides: false,
    interviewTraining: false,
    jobAssistant: false,
    careerServices: false,
    formatting: 'basic',
  },
  {
    plan: 'balanced',
    label: 'Pro',
    downloads: 5,
    edits: 2,
    luxuryPdfs: true,
    careerGuides: true,
    interviewTraining: true,
    jobAssistant: true,
    careerServices: false,
    formatting: 'luxury',
  },
  {
    plan: 'professional',
    label: 'Business',
    downloads: Infinity,
    edits: 3,
    luxuryPdfs: true,
    careerGuides: true,
    interviewTraining: true,
    jobAssistant: true,
    careerServices: true,
    formatting: 'luxury',
  },
  {
    plan: 'advanced',
    label: 'Enterprise',
    downloads: 5,
    edits: 3,
    luxuryPdfs: true,
    careerGuides: true,
    interviewTraining: true,
    jobAssistant: true,
    careerServices: true,
    formatting: 'luxury',
  },
];

test('entitlement matrix: every capability cell per plan', () => {
  for (const c of CASES) {
    const caps = PLAN_CAPABILITIES[c.plan];
    assert.equal(caps.label, c.label, `${c.plan} label`);
    assert.equal(caps.downloads, c.downloads, `${c.plan} downloads`);
    assert.equal(caps.edits, c.edits, `${c.plan} edits`);
    assert.equal(caps.luxuryPdfs, c.luxuryPdfs, `${c.plan} luxuryPdfs`);
    assert.equal(caps.careerGuides, c.careerGuides, `${c.plan} careerGuides`);
    assert.equal(caps.interviewTraining, c.interviewTraining, `${c.plan} interviewTraining`);
    assert.equal(caps.jobAssistant, c.jobAssistant, `${c.plan} jobAssistant`);
    assert.equal(caps.careerServices, c.careerServices, `${c.plan} careerServices`);
    assert.equal(caps.formatting, c.formatting, `${c.plan} formatting`);
    assert.deepEqual(getPlanCapabilities(c.plan), caps, `${c.plan} getPlanCapabilities`);
  }
});

test('edit allowance matrix: Basic 1 / Pro 2 / Business 3 (lifetime, block beyond)', () => {
  assert.equal(evaluateEditAllowance('basic', 0).allowed, true);
  assert.equal(evaluateEditAllowance('basic', 1).allowed, false);
  assert.equal(evaluateEditAllowance('balanced', 1).allowed, true);
  assert.equal(evaluateEditAllowance('balanced', 2).allowed, false);
  assert.equal(evaluateEditAllowance('professional', 2).allowed, true);
  assert.equal(evaluateEditAllowance('professional', 3).allowed, false);
});

test('download allowance matrix: Basic 3 / Pro 5 / Business unlimited', () => {
  assert.equal(evaluateDownloads('basic', 2).allowed, true);
  assert.equal(evaluateDownloads('basic', 3).allowed, false);
  assert.equal(evaluateDownloads('balanced', 4).allowed, true);
  assert.equal(evaluateDownloads('balanced', 5).allowed, false);
  assert.equal(evaluateDownloads('professional', 1000000).allowed, true);
  assert.equal(planSummary('basic', 0).capabilities.downloadsRemaining, 3);
  assert.equal(planSummary('balanced', 2).capabilities.downloadsRemaining, 3);
  assert.equal(planSummary('professional', 7).capabilities.downloadsRemaining, Infinity);
});

test('edit consumption matrix: creation free, modification consumes, gate only on modification', () => {
  for (const c of CASES) {
    const limit = c.edits;
    assert.deepEqual(
      editConsumption(false, evaluateEditAllowance(c.plan, limit + 5)),
      { gated: false, consumed: false },
      `${c.plan} creation is free even past the limit`
    );
    assert.deepEqual(
      editConsumption(true, evaluateEditAllowance(c.plan, 0)),
      { gated: false, consumed: true },
      `${c.plan} modification consumes`
    );
    assert.deepEqual(
      editConsumption(true, evaluateEditAllowance(c.plan, limit)),
      { gated: true, consumed: false },
      `${c.plan} modification gated at limit`
    );
  }
});

test('duplicate protection matrix: dedup/unchanged honored at exhausted allowance for every plan', () => {
  for (const c of CASES) {
    const exhausted = evaluateEditAllowance(c.plan, c.edits + 3);
    assert.equal(
      resolveEditDecision({
        requestId: 'dup',
        lastRequestId: 'dup',
        recentRequestIds: ['dup'],
        unchanged: false,
        hasDraft: true,
        allowance: exhausted,
      }),
      'dedupe',
      `${c.plan} delayed retry deduped`
    );
    assert.equal(
      resolveEditDecision({
        requestId: 'new',
        lastRequestId: 'other',
        recentRequestIds: [],
        unchanged: true,
        hasDraft: true,
        allowance: exhausted,
      }),
      'unchanged',
      `${c.plan} unchanged honored`
    );
  }
});

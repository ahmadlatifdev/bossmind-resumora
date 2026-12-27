'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { TIER_MAX_EDITS, evaluateEditAllowance, canonicalPlanId } = require('../lib/editAllowance');

test('edit allowance values: Basic 1, Pro 2, Business 3', () => {
  assert.equal(TIER_MAX_EDITS.basic, 1);
  assert.equal(TIER_MAX_EDITS.balanced, 2);
  assert.equal(TIER_MAX_EDITS.professional, 3);
  assert.equal(TIER_MAX_EDITS.advanced, 3);
});

test('canonicalPlanId maps aliases to the four canonical tiers', () => {
  assert.equal(canonicalPlanId('basic'), 'basic');
  assert.equal(canonicalPlanId('pro'), 'balanced');
  assert.equal(canonicalPlanId('balanced'), 'balanced');
  assert.equal(canonicalPlanId('business'), 'professional');
  assert.equal(canonicalPlanId('professional'), 'professional');
  assert.equal(canonicalPlanId('enterprise'), 'advanced');
  assert.equal(canonicalPlanId(''), '');
});

test('evaluateEditAllowance allows edits under the limit and blocks beyond it', () => {
  // Basic: 1 edit.
  assert.equal(evaluateEditAllowance('basic', 0).allowed, true);
  assert.equal(evaluateEditAllowance('basic', 0).remaining, 1);
  assert.equal(evaluateEditAllowance('basic', 1).allowed, false);
  assert.equal(evaluateEditAllowance('basic', 2).allowed, false);
  // Pro: 2 edits.
  assert.equal(evaluateEditAllowance('pro', 1).allowed, true);
  assert.equal(evaluateEditAllowance('pro', 2).allowed, false);
  // Business: 3 edits.
  assert.equal(evaluateEditAllowance('business', 2).allowed, true);
  assert.equal(evaluateEditAllowance('business', 3).allowed, false);
});

test('upgrade path: higher tiers grant more edits', () => {
  // 1 edit is exhausted for Basic but still allowed for Pro/Business.
  assert.equal(evaluateEditAllowance('basic', 1).allowed, false);
  assert.equal(evaluateEditAllowance('balanced', 1).allowed, true);
  assert.equal(evaluateEditAllowance('professional', 1).allowed, true);
  // 2 edits are exhausted for Pro but allowed for Business.
  assert.equal(evaluateEditAllowance('balanced', 2).allowed, false);
  assert.equal(evaluateEditAllowance('professional', 2).allowed, true);
});

test('edit allowance does not interfere with download limits', () => {
  // Download limits live in functions/index.js TIER_MAX_DOWNLOADS and are
  // unrelated to edits. Verify editAllowance only concerns edits.
  const basic = evaluateEditAllowance('basic', 0);
  assert.equal(basic.limit, 1);
  assert.ok(!('maxDownloads' in basic));
  assert.ok(!('downloads' in basic));
});

test('unknown plan falls back to the Basic allowance (1 edit)', () => {
  const r = evaluateEditAllowance('unknown-plan', 0);
  assert.equal(r.plan, 'basic');
  assert.equal(r.limit, 1);
  assert.equal(r.allowed, true);
  assert.equal(evaluateEditAllowance('unknown-plan', 1).allowed, false);
});

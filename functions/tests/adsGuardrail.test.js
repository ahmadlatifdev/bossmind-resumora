'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  percent20,
  computeNetEarnings,
  computeGuardrail,
  HARD_CEILING_USD,
} = require('../lib/adsGuardrail');

test('20% of net is floored to whole dollars and never negative', () => {
  assert.equal(percent20(100), 20); // net $100 => $20/day
  assert.equal(percent20(101), 20); // floor(20.2) = 20
  assert.equal(percent20(0), 0);
  assert.equal(percent20(-5), 0); // negative => 0
  assert.equal(percent20(49.9), 9); // floor(9.98) = 9
});

test('net earnings = gross - fees - refunds - disputes - tax', () => {
  const n = computeNetEarnings({
    grossUsd: 100,
    feesUsd: 3.2,
    refundsUsd: 10,
    disputesUsd: 0,
    taxUsd: 5,
  });
  assert.equal(n.grossUsd, 100);
  assert.equal(n.netUsd, 81.8);
});

test('net $100 => cap $20/day, split Meta/Google', () => {
  const g = computeGuardrail({
    netUsd: 100,
    weeklyNetUsd: 700,
    metaConfiguredUsd: 5,
    googleConfiguredUsd: 5,
  });
  assert.equal(g.dailyCap, 20);
  assert.equal(g.weeklyCap, 140);
  assert.equal(g.ceiling, 10); // hard ceiling $10 wins (min(10, 20))
  assert.equal(g.paused, false);
  assert.equal(g.metaEffective + g.googleEffective, 10);
  assert.equal(g.metaEffective, 5);
  assert.equal(g.googleEffective, 5);
});

test('net $0 => cap $0 and paused', () => {
  const g = computeGuardrail({ netUsd: 0, weeklyNetUsd: 0 });
  assert.equal(g.ceiling, 0);
  assert.equal(g.paused, true);
  assert.equal(g.totalEffective, 0);
});

test('net -$5 => cap $0 and paused', () => {
  const g = computeGuardrail({ netUsd: -5, weeklyNetUsd: 0 });
  assert.equal(g.ceiling, 0);
  assert.equal(g.paused, true);
});

test('weekly cap acts as a second ceiling', () => {
  // dailyCap 20, weeklyCap 2 (7-day net $10 => 20% = $2), so guardrail = 2.
  const g = computeGuardrail({ netUsd: 100, weeklyNetUsd: 10 });
  assert.equal(g.dailyCap, 20);
  assert.equal(g.weeklyCap, 2);
  assert.equal(g.ceiling, 2);
  assert.equal(g.totalEffective, 2);
});

test('hard ceiling $10 caps even when 20% is higher', () => {
  const g = computeGuardrail({ netUsd: 500, weeklyNetUsd: 3500 }); // daily 100, weekly 700
  assert.equal(g.ceiling, HARD_CEILING_USD); // min(10, 100) = 10
  assert.equal(g.totalEffective, 10);
});

test('does not auto-scale above cap; configured budgets only shrink to ceiling', () => {
  const g = computeGuardrail({ netUsd: 30, weeklyNetUsd: 210 }); // daily 6, weekly 42 => guardrail 6
  assert.equal(g.ceiling, 6);
  assert.equal(g.totalEffective, 6); // shrunk from $10 configured to $6
});

test('custom hard ceiling honored (owner override)', () => {
  const g = computeGuardrail({ netUsd: 1000, weeklyNetUsd: 7000, hardCeilingUsd: 50 });
  assert.equal(g.ceiling, 50);
  assert.equal(g.totalEffective, 50);
});

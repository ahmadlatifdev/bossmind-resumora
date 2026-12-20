'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  percent20,
  computeNetEarnings,
  computeGuardrail,
  computeChannelSplit,
  computeThreeChannelSplit,
  computeKillRules,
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

test('net $100 => cap $20/day, default 60/40 Google/Meta when LinkedIn disabled', () => {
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
  assert.equal(g.metaEffective + g.googleEffective + g.linkedinEffective, 10);
  assert.equal(g.googleEffective, 6);
  assert.equal(g.metaEffective, 4);
  assert.equal(g.linkedinEffective, 0);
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

test('channel split defaults 60/40 Google/Meta', () => {
  const s = computeChannelSplit(10, 0.6);
  assert.equal(s.googleEffective, 6);
  assert.equal(s.metaEffective, 4);
  assert.equal(s.total, 10);
});

test('channel split floors to whole dollars and never exceeds ceiling', () => {
  const s = computeChannelSplit(9, 0.6); // 5.4 -> google 5, meta 4
  assert.equal(s.googleEffective, 5);
  assert.equal(s.metaEffective, 4);
  assert.equal(s.total, 9);
});

test('kill rules: 0 purchases after $70 => pause', () => {
  const k = computeKillRules({
    spendUsd: 70,
    purchases: 0,
    roas: 0,
    cpaUsd: 0,
    planPriceUsd: 39.2,
  });
  assert.equal(k.pause, true);
  assert.ok(k.reasons.some((r) => r.includes('no_purchases')));
});

test('kill rules: CPA > plan price => pause', () => {
  const k = computeKillRules({
    spendUsd: 80,
    purchases: 2,
    roas: 1,
    cpaUsd: 40,
    planPriceUsd: 39.2,
  });
  assert.equal(k.pause, true);
});

test('kill rules: ROAS < 2.5x => pause', () => {
  const k = computeKillRules({
    spendUsd: 40,
    purchases: 1,
    roas: 1.2,
    cpaUsd: 40,
    planPriceUsd: 39.2,
  });
  assert.equal(k.pause, true);
});

test('kill rules: healthy (CPA < price, ROAS >= 2.5) => no pause', () => {
  const k = computeKillRules({
    spendUsd: 100,
    purchases: 4,
    roas: 3,
    cpaUsd: 25,
    planPriceUsd: 39.2,
  });
  assert.equal(k.pause, false);
});

test('3-channel split default 40% Google / 35% Meta / 25% LinkedIn', () => {
  const s = computeThreeChannelSplit(20); // 8 / 7 / 5
  assert.equal(s.googleEffective, 8);
  assert.equal(s.metaEffective, 7);
  assert.equal(s.linkedinEffective, 5);
  assert.equal(s.total, 20);
});

test('3-channel split always sums to ceiling (whole-dollar floor + remainder)', () => {
  for (const cap of [1, 5, 7, 10, 13, 25, 40]) {
    const s = computeThreeChannelSplit(cap);
    assert.equal(s.googleEffective + s.metaEffective + s.linkedinEffective, cap, `cap ${cap}`);
    assert.equal(s.total, cap);
  }
});

test('LinkedIn enabled in net20 mode uses 3-channel split', () => {
  const g = computeGuardrail({
    netUsd: 1000,
    weeklyNetUsd: 7000,
    hardCeilingUsd: 20,
    linkedinEnabled: true,
  });
  assert.equal(g.fundingMode, 'net20');
  assert.equal(g.ceiling, 20);
  assert.equal(g.googleEffective, 8);
  assert.equal(g.metaEffective, 7);
  assert.equal(g.linkedinEffective, 5);
  assert.equal(g.paused, false);
});

test('net20: net <= 0 => $0 effective and paused (default preserved)', () => {
  const g = computeGuardrail({
    netUsd: 0,
    weeklyNetUsd: 0,
    fundingMode: 'net20',
    linkedinEnabled: true,
  });
  assert.equal(g.fundingMode, 'net20');
  assert.equal(g.ceiling, 0);
  assert.equal(g.googleEffective, 0);
  assert.equal(g.metaEffective, 0);
  assert.equal(g.linkedinEffective, 0);
  assert.equal(g.totalEffective, 0);
  assert.equal(g.paused, true);
});

test('owner_funded: funds ads at net $0 up to externalDailyBudgetUsd', () => {
  const g = computeGuardrail({
    netUsd: 0,
    weeklyNetUsd: 0,
    fundingMode: 'owner_funded',
    externalDailyBudgetUsd: 40,
    hardCeilingUsd: 40,
  });
  assert.equal(g.fundingMode, 'owner_funded');
  assert.equal(g.paused, false);
  assert.equal(g.ceiling, 40);
  assert.equal(g.googleEffective, 16);
  assert.equal(g.metaEffective, 14);
  assert.equal(g.linkedinEffective, 10);
  assert.equal(g.totalEffective, 40);
  assert.equal(g.netUsd, 0); // net income still tracked
  assert.equal(g.guardrailCap, 0);
});

test('owner_funded: never exceeds hardCeilingUsd', () => {
  const g = computeGuardrail({
    netUsd: 1000,
    weeklyNetUsd: 7000,
    fundingMode: 'owner_funded',
    externalDailyBudgetUsd: 50,
    hardCeilingUsd: 10,
  });
  assert.equal(g.ceiling, 10);
  assert.equal(g.totalEffective, 10);
  assert.equal(g.paused, false);
});

test('owner_funded: external budget $0 => paused + $0', () => {
  const g = computeGuardrail({
    netUsd: 1000,
    weeklyNetUsd: 7000,
    fundingMode: 'owner_funded',
    externalDailyBudgetUsd: 0,
    hardCeilingUsd: 40,
  });
  assert.equal(g.ceiling, 0);
  assert.equal(g.totalEffective, 0);
  assert.equal(g.paused, true);
});

test('owner_funded: explicit pause=true => paused + $0', () => {
  const g = computeGuardrail({
    netUsd: 1000,
    weeklyNetUsd: 7000,
    fundingMode: 'owner_funded',
    externalDailyBudgetUsd: 30,
    hardCeilingUsd: 30,
    explicitPause: true,
  });
  assert.equal(g.paused, true);
  assert.equal(g.totalEffective, 0);
});

test('no auto-scale: owner_funded capped at min(external, hardCeiling)', () => {
  const g = computeGuardrail({
    netUsd: 10000,
    weeklyNetUsd: 70000,
    fundingMode: 'owner_funded',
    externalDailyBudgetUsd: 25,
    hardCeilingUsd: 30,
  });
  assert.equal(g.ceiling, 25); // external wins; does not scale to 20% of $10k
  assert.equal(g.totalEffective, 25);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  isLaunchPromoEligible,
  applyPromoPolicy,
  validateGoogleAdsConfig,
  buildGoogleAdsPlan,
} = require('../lib/googleAdsCampaign');
const { computeGoogleAdsFinance } = require('../lib/adsGuardrail');

const CONFIG_PATH = path.join(
  __dirname,
  '..',
  '..',
  'docs',
  'campaigns',
  'google-ads-campaign-config.json'
);
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));

test('offline Google Ads config validates: Canada-only EN/FR/ES, PAUSED, CA$2/CA$61 net20', () => {
  const r = validateGoogleAdsConfig(config);
  assert.equal(r.ok, true, r.errors.join(', '));
  assert.equal(config.campaigns.length, 3);
  assert.deepEqual(
    config.campaigns.map((c) => c.language),
    ['EN', 'FR', 'ES']
  );
  for (const c of config.campaigns) {
    assert.equal(c.geo, 'CA');
    assert.equal(c.status, 'PAUSED');
  }
  // existing English RSA copy preserved
  assert.equal(config.campaigns[0].headlines.length, 15);
  assert.ok(config.campaigns[0].headlines.includes('20% Off First 20 — LAUNCH20'));
});

test('validation rejects non-Canada campaign / Free-offer free keywords? (free keywords are negatives only)', () => {
  const bad = JSON.parse(JSON.stringify(config));
  bad.campaigns[1].geo = 'FR';
  const r = validateGoogleAdsConfig(bad);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('canada_only')));
  for (const c of config.campaigns) {
    for (const k of c.keywords) {
      assert.ok(
        !/\bfree\b|gratuit|gratis/i.test(k.text),
        `paid-intent keyword should not target free: ${k.text}`
      );
    }
  }
});

test('LAUNCH20 promo eligible while active with 0/20 redemptions and no expiry', () => {
  const p = isLaunchPromoEligible({
    active: true,
    coupon_valid: true,
    times_redeemed: 0,
    max_redemptions: 20,
    expires_at: null,
  });
  assert.equal(p.eligible, true);
  assert.equal(p.remainingRedemptions, 20);
});

test('LAUNCH20 promo discontinues at 20 redemptions, deactivation, invalid coupon, or expiry', () => {
  assert.equal(
    isLaunchPromoEligible({ active: true, times_redeemed: 20, max_redemptions: 20 }).reason,
    'redemption_limit_reached'
  );
  assert.equal(
    isLaunchPromoEligible({ active: false, times_redeemed: 0, max_redemptions: 20 }).reason,
    'promotion_inactive'
  );
  assert.equal(
    isLaunchPromoEligible({
      active: true,
      coupon_valid: false,
      times_redeemed: 0,
      max_redemptions: 20,
    }).reason,
    'coupon_invalid'
  );
  assert.equal(
    isLaunchPromoEligible(
      { active: true, times_redeemed: 0, max_redemptions: 20, expires_at: 1700000000 },
      Date.parse('2026-12-21T00:00:00Z')
    ).reason,
    'promotion_expired'
  );
});

test('promo policy keeps promo lines when active and removes them when discontinued', () => {
  const active = applyPromoPolicy(
    config,
    { active: true, coupon_valid: true, times_redeemed: 0, max_redemptions: 20 },
    Date.parse('2026-12-21T00:00:00Z')
  );
  assert.equal(active.promotion.eligible, true);
  assert.ok(active.campaigns[0].headlines.includes('20% Off First 20 — LAUNCH20'));

  const inactive = applyPromoPolicy(
    config,
    { active: true, coupon_valid: true, times_redeemed: 20, max_redemptions: 20 },
    Date.parse('2026-12-21T00:00:00Z')
  );
  assert.equal(inactive.promotion.eligible, false);
  for (const c of inactive.campaigns) {
    assert.equal(c.promotionActive, false);
    assert.ok(c.removedPromoLines.length > 0);
    assert.ok(
      c.headlines.every(
        (h) => !/LAUNCH20|20\s*%|-20\s*%|first\s+20|20\s+premiers|primeros\s+20/i.test(h)
      )
    );
    assert.ok(
      c.descriptions.every(
        (d) => !/LAUNCH20|20\s*%|-20\s*%|first\s+20|20\s+premiers|primeros\s+20/i.test(d)
      )
    );
    assert.ok(c.headlines.length >= 3);
    assert.ok(c.descriptions.length >= 2);
  }
  // non-promo English copy preserved
  assert.ok(inactive.campaigns[0].headlines.includes('Tailor Your Resume to Any Job'));
});

test('plan stays PAUSED with $0 when funding is zero (net $0, no verified credit)', () => {
  const finance = computeGoogleAdsFinance({ netUsd: 0, usdCadRate: 1.4, dayKey: '2026-12-21' });
  const plan = buildGoogleAdsPlan(
    config,
    finance,
    { active: true, coupon_valid: true, times_redeemed: 0, max_redemptions: 20 },
    Date.parse('2026-12-21T00:00:00Z')
  );
  assert.equal(plan.finance.paused, true);
  assert.ok(
    plan.campaigns.every(
      (c) => c.status === 'PAUSED' && c.shouldActivate === false && c.dailyBudgetCad === 0
    )
  );
});

test('plan uses combined CA$2 budget and rotates languages without exceeding cap when funded', () => {
  const finance = computeGoogleAdsFinance({
    netUsd: 0,
    usdCadRate: 1.4,
    promoCredit: { verified: true, status: 'available', currency: 'CAD', remainingAmount: 100 },
    dayKey: '2026-12-21',
  });
  const plan = buildGoogleAdsPlan(
    config,
    finance,
    { active: true, coupon_valid: true, times_redeemed: 0, max_redemptions: 20 },
    Date.parse('2026-12-21T00:00:00Z')
  );
  assert.equal(plan.finance.effectiveDailyBudgetCad, 2);
  assert.equal(plan.campaigns.filter((c) => c.shouldActivate).length, 2);
  const total = plan.campaigns.reduce((s, c) => s + c.dailyBudgetCad, 0);
  assert.equal(total, 2);
  assert.ok(plan.campaigns.every((c) => c.status === 'PAUSED')); // never auto-published
});

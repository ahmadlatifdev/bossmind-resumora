#!/usr/bin/env node
/**
 * Stripe launch promo — inspect Payment Links + create LAUNCH20 promo code.
 * Read-only by default; pass --apply to create/update (never prints secrets).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function gcloudToken() {
  return readFileSync(join(process.env.TEMP || '/tmp', 'gtok.txt'), 'utf8').trim();
}

async function getStripeSecret() {
  const H = { Authorization: 'Bearer ' + gcloudToken() };
  const r = await fetch(
    'https://secretmanager.googleapis.com/v1/projects/resumora-live/secrets/STRIPE_SECRET_KEY/versions/latest:access',
    { headers: H }
  );
  const j = await r.json();
  return Buffer.from(j.payload.data, 'base64').toString('utf8').trim();
}

async function stripe(method, path, body) {
  const key = await getStripeSecret();
  const headers = {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  const opts = { method, headers };
  if (body) opts.body = new URLSearchParams(body).toString();
  const r = await fetch(`https://api.stripe.com/v1/${path}`, opts);
  const json = await r.json().catch(() => ({}));
  return { status: r.status, json };
}

const PLAN_URLS = {
  basic: 'https://buy.stripe.com/3cI00k6Pn6ih6FweXyg7e05',
  balanced: 'https://buy.stripe.com/5kQeVec9H7ml2pg16Ig7e00',
  professional: 'https://buy.stripe.com/fZu6oIa1z7m17JA3eQg7e06',
};

async function main() {
  const apply = process.argv.includes('--apply');
  const list = await stripe('GET', 'payment_links?limit=100');
  const links = list.json.data || [];
  console.log(`Payment Links total: ${links.length}`);
  const active = links.filter((l) => l.active);
  const matched = {};
  for (const [plan, url] of Object.entries(PLAN_URLS)) {
    const link = links.find((l) => l.url === url);
    if (link) {
      matched[plan] = link;
      console.log(`  ${plan}: ${link.url} active=${link.active} promoCodes=${link.allow_promotion_codes}`);
    } else {
      console.log(`  ${plan}: NOT FOUND by url ${url}`);
    }
  }

  if (!apply) {
    console.log('\nDRY RUN — no changes. Re-run with --apply.');
    return;
  }

  // 1. Create 20%-off once coupon.
  const coupon = await stripe('POST', 'coupons', { percent_off: '20', duration: 'once' });
  if (!coupon.json.id) {
    console.log(`coupon create FAILED: ${coupon.status} ${JSON.stringify(coupon.json).slice(0, 300)}`);
    return;
  }
  console.log(`\ncoupon created: ${coupon.json.id} (20% off, once)`);

  // 2. Create LAUNCH20 promo code (max 20 redemptions).
  const promo = await stripe('POST', 'promotion_codes', {
    coupon: coupon.json.id,
    code: 'LAUNCH20',
    max_redemptions: '20',
  });
  if (promo.json.id) {
    console.log(`promo code created: ${promo.json.code} (id=${promo.json.id}, max=20)`);
  } else if (promo.status === 400 && String(promo.json.error && promo.json.error.code) === 'resource_already_exists') {
    console.log('promo code LAUNCH20 already exists');
  } else {
    console.log(`promo code create: ${promo.status} ${JSON.stringify(promo.json).slice(0, 300)}`);
  }

  // 3. Enable promo codes on each active link (idempotent).
  for (const [plan, link] of Object.entries(matched)) {
    if (!link.active) continue;
    if (link.allow_promotion_codes) {
      console.log(`  ${plan}: promo codes already enabled`);
      continue;
    }
    const up = await stripe('POST', `payment_links/${link.id}`, { allow_promotion_codes: 'true' });
    console.log(`  ${plan}: enable promo codes -> ${up.status} ${up.json.error ? up.json.error.message : 'ok'}`);
  }
}

main().catch((e) => {
  console.error('ERROR: ' + (e && e.message ? e.message : e));
  process.exit(1);
});

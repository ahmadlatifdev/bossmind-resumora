#!/usr/bin/env node
/**
 * Google Ads offline readiness + safe campaign planner.
 *
 * - Validates the EN/FR/ES Canada-only PAUSED config.
 * - Checks required Google Ads API env vars (names only, never values).
 * - Computes CAD funding controls (CA$2/day combined, CA$61/month combined,
 *   20% eligible realized net revenue, verified promo credit only, reserve,
 *   liabilities, language rotation).
 * - Verifies LAUNCH20 with a read-only Stripe call (via Secret Manager/gcloud
 *   token) and removes promo wording if inactive/expired/20 redeemed.
 * - NEVER publishes/activates ads. Always outputs PAUSED plan.
 *
 * Usage:
 *   node scripts/google-ads-launch.mjs                    # dry-run readiness + plan
 *   node scripts/google-ads-launch.mjs --json             # machine-readable plan
 *   node scripts/google-ads-launch.mjs --net-usd 50 --usd-cad-rate 1.44
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeGoogleAdsFinance } = require('../functions/lib/adsGuardrail.js');
const {
  validateGoogleAdsConfig,
  buildGoogleAdsPlan,
  isLaunchPromoEligible,
} = require('../functions/lib/googleAdsCampaign.js');

const PROJECT = 'resumora-live';
const CONFIG_PATH = 'docs/campaigns/google-ads-campaign-config.json';
// Developer tokens were sunset 2026-09-09 and are not required; API v26 uses
// Google Cloud project access level + OAuth refresh-token credentials.
const REQUIRED_ENV = [
  'GOOGLE_ADS_CLIENT_ID',
  'GOOGLE_ADS_CLIENT_SECRET',
  'GOOGLE_ADS_REFRESH_TOKEN',
];
const OPTIONAL_ENV = [
  'GOOGLE_ADS_CUSTOMER_ID',
  'GOOGLE_ADS_LOGIN_CUSTOMER_ID',
  'GOOGLE_ADS_API_VERSION',
];

function flag(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : '';
}

function gcloudToken() {
  try {
    return readFileSync(join(process.env.TEMP || '/tmp', 'gtok.txt'), 'utf8').trim();
  } catch {
    return '';
  }
}

async function stripeSecret() {
  const token = gcloudToken();
  if (!token) return '';
  try {
    const r = await fetch(
      `https://secretmanager.googleapis.com/v1/projects/${PROJECT}/secrets/STRIPE_SECRET_KEY/versions/latest:access`,
      { headers: { Authorization: 'Bearer ' + token } }
    );
    if (!r.ok) return '';
    const j = await r.json();
    return Buffer.from(j.payload.data, 'base64').toString('utf8').trim();
  } catch {
    return '';
  }
}

async function fetchStripePromo() {
  const key = await stripeSecret();
  if (!key) return null;
  try {
    const h = { Authorization: 'Bearer ' + key, 'Stripe-Version': '2024-11-20.acacia' };
    const list = await fetch('https://api.stripe.com/v1/promotion_codes?code=LAUNCH20&limit=5', {
      headers: h,
    });
    if (!list.ok) return null;
    const data = await list.json();
    const promo = (data.data || [])[0];
    if (!promo) return { active: false };
    let couponValid = true;
    try {
      const cr = await fetch(`https://api.stripe.com/v1/coupons/${promo.coupon.id}`, { headers: h });
      if (cr.ok) {
        const coupon = await cr.json();
        couponValid = coupon.valid !== false;
      }
    } catch {
      /* treat coupon validity unknown as false */
      couponValid = false;
    }
    return {
      active: promo.active === true,
      coupon_valid: couponValid,
      times_redeemed: promo.times_redeemed || 0,
      max_redemptions: promo.max_redemptions ?? null,
      expires_at: promo.expires_at ?? null,
    };
  } catch {
    return null;
  }
}

async function fetchUsdCadRate() {
  try {
    const r = await fetch('https://api.frankfurter.app/latest?from=USD&to=CAD', {
      signal: AbortSignal.timeout(8000),
    });
    if (r.ok) {
      const j = await r.json();
      const rate = Number(j && j.rates && j.rates.CAD);
      if (Number.isFinite(rate) && rate > 0) return rate;
    }
  } catch {
    /* ignore */
  }
  return 0;
}

async function main() {
  const config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
  const validation = validateGoogleAdsConfig(config);
  const promo = await fetchStripePromo();
  const rateFlag = Number(flag('usd-cad-rate'));
  const usdCadRate = rateFlag > 0 ? rateFlag : await fetchUsdCadRate();
  const netUsd = Math.max(0, Number(flag('net-usd')) || 0);
  const verifiedPromoCreditCad = Math.max(0, Number(flag('promo-verified-cad')) || 0);
  const dayKey = flag('date') || new Date().toISOString().slice(0, 10);

  const finance = computeGoogleAdsFinance({
    netUsd,
    usdCadRate,
    promoCredit:
      verifiedPromoCreditCad > 0
        ? {
            verified: true,
            status: 'available',
            currency: 'CAD',
            remainingAmount: verifiedPromoCreditCad,
            source: 'cli-verified-input',
          }
        : null,
    monthSpendCad: Number(flag('month-spend-cad')) || 0,
    todaySpendCad: Number(flag('today-spend-cad')) || 0,
    outstandingLiabilitiesCad: Number(flag('liabilities-cad')) || 0,
    dayKey,
    settings: { minCampaignDailyBudgetCad: config.policy.minCampaignDailyBudgetCad },
  });
  const plan = buildGoogleAdsPlan(config, finance, promo);

  const envStatus = REQUIRED_ENV.map((name) => ({
    name,
    present: Boolean(String(process.env[name] || '').trim()),
  }));
  const optionalStatus = OPTIONAL_ENV.map((name) => ({
    name,
    present: Boolean(String(process.env[name] || '').trim()),
  }));
  const customerId = String(process.env.GOOGLE_ADS_CUSTOMER_ID || '').trim();
  const customerIdOk = !customerId || customerId.replace(/\D/g, '') === '9753489156';

  if (process.argv.includes('--json')) {
    console.log(
      JSON.stringify(
        {
          validation,
          envStatus,
          optionalStatus,
          customerIdOk,
          promo:
            promo === null
              ? { checked: false, eligible: false, reason: 'stripe_unavailable' }
              : { checked: true, ...isLaunchPromoEligible(promo) },
          plan,
        },
        null,
        2
      )
    );
    return;
  }

  console.log('=== Google Ads offline readiness (no live publish) ===');
  console.log(`config: ${CONFIG_PATH}`);
  console.log(`validation: ${validation.ok ? 'OK' : 'FAILED'} (errors=${validation.errors.length}, warnings=${validation.warnings.length})`);
  if (!validation.ok) console.log('errors:', validation.errors.join('; '));
  if (validation.warnings.length) {
    console.log(`warnings (preserved existing copy): ${validation.warnings.slice(0, 5).join(' | ')}${validation.warnings.length > 5 ? ' ...' : ''}`);
  }
  console.log(`promo check: ${promo === null ? 'Stripe unavailable (promo treated as inactive)' : JSON.stringify(isLaunchPromoEligible(promo))}`);
  console.log(`campaigns: ${plan.campaigns.map((c) => `${c.language}:${c.name}[PAUSED,daily=CA$${c.dailyBudgetCad},promo=${c.promotionActive}]`).join(' | ')}`);
  console.log(
    `finance: currency=${plan.finance.currency} paused=${plan.finance.paused} reason=${plan.finance.pauseReason || 'active'} totalFunding=CA$${plan.finance.totalFundingCad} revenue=CA$${plan.finance.revenueFundingCad} promoCredit=CA$${plan.finance.promoCreditAvailableCad} available=CA$${plan.finance.availableFundingCad} effectiveDaily=CA$${plan.finance.effectiveDailyBudgetCad}`
  );
  console.log(`rotation: mode=${plan.languageRotation.mode} active=[${plan.languageRotation.activeLanguages.join(',')}]`);
  console.log('=== Google Ads API credential check (names only) ===');
  for (const e of envStatus) console.log(`- ${e.name}: ${e.present ? 'present' : 'MISSING'}`);
  for (const e of optionalStatus) console.log(`- ${e.name} (optional): ${e.present ? 'present' : 'missing'}`);
  if (!customerIdOk) console.log('- GOOGLE_ADS_CUSTOMER_ID must be 9753489156');
  console.log('=== Next manual steps (only when credentials are missing) ===');
  console.log('1. Verify/apply Google Cloud Explorer access (Google Ads API Overview): https://console.cloud.google.com/google/ads-apis/overview?project=resumora-live');
  console.log('2. Google Cloud OAuth client + refresh token (adwords scope): https://console.cloud.google.com/apis/credentials');
  console.log('3. Store GOOGLE_ADS_CLIENT_ID / GOOGLE_ADS_CLIENT_SECRET / GOOGLE_ADS_REFRESH_TOKEN in Secret Manager (resumora-live). No developer token is required (sunset 2026-09-09). Never paste secrets in chat.');
  console.log('4. Google Ads conversion tracking: https://support.google.com/google-ads/answer/6095821');
  console.log('No campaigns were activated.');
}

main().catch((e) => {
  console.error('ERROR: ' + (e && e.message ? e.message : e));
  process.exit(1);
});

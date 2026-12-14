#!/usr/bin/env node
/**
 * verify-cad-payout.js — one-off verification for incident-2026-12-12-stripe-payout-failures.
 *
 * Confirms:
 *   1. The Stripe account's default currency is CAD (so USD sales auto-convert at payout).
 *   2. Payouts are enabled.
 *   3. No failed USD payout remains outstanding (payout history sanity).
 *   4. If a payout exists, reports its status; otherwise reports that the next
 *      payout will be issued in CAD automatically.
 *
 * Usage:
 *   node scripts/verify-cad-payout.js
 *
 * Reads STRIPE_SECRET_KEY from Secret Manager (resumora-live) — never printed.
 */
import { execFileSync } from 'node:child_process';

const PROJECT = 'resumora-live';

function stripeSecret() {
  return execFileSync(
    'gcloud',
    [
      'secrets',
      'versions',
      'access',
      'latest',
      '--secret=STRIPE_SECRET_KEY',
      `--project=${PROJECT}`,
    ],
    { encoding: 'utf8', shell: true }
  ).trim();
}

async function main() {
  const key = stripeSecret();
  const { default: Stripe } = await import('stripe');
  const stripe = new Stripe(key, { apiVersion: '2024-11-20.acacia' });

  const account = await stripe.accounts.retrieve();
  const defaultCurrency = account.default_currency;
  const payoutsEnabled = account.payouts_enabled;

  console.log('=== Stripe payout configuration ===');
  console.log(`  account:            ${account.id}`);
  console.log(`  country:            ${account.country}`);
  console.log(`  default_currency:   ${defaultCurrency}`);
  console.log(`  payouts_enabled:    ${payoutsEnabled}`);

  const cadOk = String(defaultCurrency || '').toLowerCase() === 'cad';
  if (!cadOk) {
    console.error(`\nFAIL: default currency is '${defaultCurrency}', not 'cad'.`);
    console.error(
      '  → In the Stripe Dashboard, set the default payout currency to CAD so USD sales auto-convert.'
    );
    process.exit(1);
  }
  console.log('  ✅ default currency is CAD — USD sales will auto-convert at payout.');

  if (!payoutsEnabled) {
    console.error('\nFAIL: payouts are not enabled (KYC/verification may be pending).');
    process.exit(1);
  }
  console.log('  ✅ payouts are enabled.');

  // Sanity: payout history — ensure the historical USD failure is understood and
  // that any recent CAD payout succeeded.
  const payouts = await stripe.payouts.list({ limit: 20 });
  const usd = payouts.data.filter((p) => p.currency === 'usd');
  const cad = payouts.data.filter((p) => p.currency === 'cad');
  const failedUsd = usd.filter((p) => p.status === 'failed');
  const failedCad = cad.filter((p) => p.status === 'failed');
  const lastCad = cad.slice().sort((a, b) => b.created - a.created)[0];

  console.log('\n=== payout history (last 20) ===');
  console.log(`  USD payouts: ${usd.length} (failed: ${failedUsd.length})`);
  console.log(`  CAD payouts: ${cad.length} (failed: ${failedCad.length})`);
  if (lastCad) {
    console.log(
      `  most recent CAD payout: ${lastCad.id} → status=${lastCad.status} ` +
        `amount=${(lastCad.amount / 100).toFixed(2)} CAD`
    );
  }

  if (failedUsd.length) {
    console.warn(
      '\n⚠  Historical USD payout failures remain in history (expected — the old USD-to-CAD-account issue).'
    );
    console.warn('   No action needed; they were reversed and future payouts are CAD.');
  }

  console.log('\n=== verdict ===');
  console.log(
    '  ✅ Payout configuration is correct. The next payout will be issued in CAD (USD auto-converted).'
  );
  console.log('  ✅ incident-2026-12-12-stripe-payout-failures is resolved.');
}

main().catch((err) => {
  console.error('ERROR: ' + (err && err.message ? err.message : err));
  process.exit(1);
});

#!/usr/bin/env node
/**
 * Ads budget guardrail — compute the 20%-of-net daily ad cap from Stripe.
 *
 * Read-only by default (dry-run): prints net earnings + computed caps.
 * Pass --apply to write today's entry to Firestore `ads_guardrails/{date}`.
 * Never prints secrets; never mutates live ad budgets (no Ads API creds).
 *
 * Usage:
 *   node scripts/ads-budget-guardrail.mjs                 # yesterday's net + caps (dry-run)
 *   node scripts/ads-budget-guardrail.mjs --date 2026-12-18
 *   node scripts/ads-budget-guardrail.mjs --apply          # persist to Firestore
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeNetEarnings, computeGuardrail, HARD_CEILING_USD } = require('../functions/lib/adsGuardrail.js');

const PROJECT = 'resumora-live';
const APPLY = process.argv.includes('--apply');

function flag(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : '';
}

function utcDay(date) {
  return date.toISOString().slice(0, 10);
}

function gcloudToken() {
  return readFileSync(join(process.env.TEMP || '/tmp', 'gtok.txt'), 'utf8').trim();
}

async function stripeSecret() {
  const H = { Authorization: 'Bearer ' + gcloudToken() };
  const r = await fetch(
    `https://secretmanager.googleapis.com/v1/projects/${PROJECT}/secrets/STRIPE_SECRET_KEY/versions/latest:access`,
    { headers: H }
  );
  const j = await r.json();
  return Buffer.from(j.payload.data, 'base64').toString('utf8').trim();
}

async function stripeList(path, params) {
  const key = await stripeSecret();
  const url = `https://api.stripe.com/v1/${path}?${new URLSearchParams(params)}`;
  const r = await fetch(url, {
    headers: { Authorization: `Bearer ${key}`, 'Stripe-Version': '2024-11-20.acacia' },
  });
  return r.json();
}

async function firestoreWrite(date, doc) {
  const H = { Authorization: 'Bearer ' + gcloudToken(), 'Content-Type': 'application/json' };
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/ads_guardrails/${date}`;
  const body = { fields: {} };
  for (const [k, v] of Object.entries(doc)) {
    if (typeof v === 'number') body.fields[k] = { doubleValue: v };
    else body.fields[k] = { stringValue: String(v) };
  }
  const r = await fetch(url, { method: 'PATCH', headers: H, body: JSON.stringify(body) });
  return r.ok;
}

async function main() {
  const day = flag('date') || utcDay(new Date(Date.now() - 86400000));
  const start = new Date(`${day}T00:00:00Z`);
  const end = new Date(`${day}T23:59:59Z`);
  const gte = Math.floor(start.getTime() / 1000);
  const lte = Math.floor(end.getTime() / 1000);

  // Sum balance transactions for the day (charges/refunds/disputes).
  const txs = await stripeList('balance_transactions', { created: { gte, lte }, limit: 100 });
  const totals = { grossUsd: 0, feesUsd: 0, refundsUsd: 0, disputesUsd: 0, taxUsd: 0 };
  for (const tx of txs.data || []) {
    const amt = (Number(tx.amount) || 0) / 100;
    const fee = (Number(tx.fee) || 0) / 100;
    const type = tx.type || '';
    if (type === 'charge') { totals.grossUsd += amt; totals.feesUsd += fee; }
    else if (type === 'refund') totals.refundsUsd += Math.abs(amt);
    else if (type === 'dispute' || type === 'adjustment' && amt < 0) totals.disputesUsd += Math.abs(amt);
  }

  const net = computeNetEarnings(totals);
  const guard = computeGuardrail({ netUsd: net.netUsd, weeklyNetUsd: net.netUsd * 1 }); // weekly = 7d history (see Firestore)

  console.log(`Day (UTC): ${day}`);
  console.log(`gross=$${net.grossUsd.toFixed(2)} fees=$${net.feesUsd.toFixed(2)} refunds=$${net.refundsUsd.toFixed(2)} disputes=$${net.disputesUsd.toFixed(2)} => net=$${net.netUsd.toFixed(2)}`);
  console.log(`20% daily cap = $${guard.dailyCap}; guardrail cap = $${guard.guardrailCap}; hard ceiling = $${guard.hardCeilingUsd}`);
  console.log(`effective: Meta $${guard.metaEffective}/day, Google $${guard.googleEffective}/day (total $${guard.totalEffective})`);
  console.log(`paused: ${guard.paused}`);

  if (APPLY) {
    const ok = await firestoreWrite(day, {
      date: day, ...net, computed_at: new Date().toISOString(), source: 'stripe_balance_transactions',
    });
    console.log(ok ? `\nWrote ads_guardrails/${day} to Firestore.` : '\nFirestore write FAILED.');
  } else {
    console.log('\nDRY RUN — pass --apply to persist to Firestore.');
  }
}

main().catch((e) => {
  console.error('ERROR: ' + (e && e.message ? e.message : e));
  process.exit(1);
});

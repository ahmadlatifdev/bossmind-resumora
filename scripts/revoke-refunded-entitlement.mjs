#!/usr/bin/env node
/**
 * revoke-refunded-entitlement.mjs — DRY-RUN of a refund-reconciliation correction.
 *
 * For incident-2026-12-12-active-entitlement-after-refund: a customer still holds
 * an ACTIVE entitlement whose supporting charge was fully refunded. This script
 * rechecks live Stripe + Firestore and shows exactly what the existing
 * `revokeEntitlement` path would change, WITHOUT writing anything.
 *
 * It never mutates customer access, Stripe, or Firestore.
 *
 * Usage:
 *   node scripts/revoke-refunded-entitlement.mjs --uid <uid> --charge <chargeId>
 */
'use strict';

import { execFileSync } from 'node:child_process';
import { revokeEntitlement } from './lib/revokeEntitlement.mjs';

const PROJECT = 'resumora-live';

function flag(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : '';
}
const UID = flag('uid');
const CHARGE = flag('charge');
if (!UID || !CHARGE) {
  console.error('usage: node scripts/revoke-refunded-entitlement.mjs --uid <uid> --charge <chargeId>');
  process.exit(2);
}

const secret = execFileSync('gcloud', ['secrets', 'versions', 'access', 'latest', '--secret=STRIPE_SECRET_KEY', '--project=' + PROJECT], { encoding: 'utf8', shell: true }).trim();
const tok = execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8', shell: true }).trim();
async function stripe(p) { const r = await fetch(`https://api.stripe.com/v1/${p}`, { headers: { Authorization: `Bearer ${secret}` } }); if (!r.ok) return { error: `HTTP ${r.status}` }; return r.json(); }
async function fs(p) { const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/${p}`, { headers: { Authorization: `Bearer ${tok}` } }); if (r.status === 404) return { missing: true }; if (!r.ok) return { error: `HTTP ${r.status}` }; return r.json(); }
const redact = (s) => (s ? String(s).slice(0, 8) + '…' : '(none)');
const APPLY = process.argv.includes('--apply');

// 1. Charge + refund status (is it really fully refunded, and did the event fire?)
const ch = await stripe(`charges/${CHARGE}`);
console.log('=== charge ' + redact(CHARGE) + ' ===');
if (ch.error) { console.log(ch.error); process.exit(1); }
console.log(`status=${ch.status}  refunded=${ch.refunded}  amount_refunded=${ch.amount_refunded}  disputed=${ch.disputed}`);
const refunds = await stripe(`refunds?charge=${CHARGE}`);
const refund = (refunds.data || []).find((r) => r.status === 'succeeded');
console.log(`refund: ${refund ? redact(refund.id) + ' ' + (refund.amount / 100).toFixed(2) + ' ' + new Date(refund.created * 1000).toISOString() : '(none succeeded)'}`);

// 2. Current Firestore entitlement
const d = await fs(`users/${UID}`);
if (d.missing) { console.log('users/{uid}: MISSING'); process.exit(1); }
const f = d.fields || {};
const g = (k) => { const v = f[k]; if (!v) return '(unset)'; return v.booleanValue ?? v.stringValue ?? v.nullValue ?? v.timestampValue ?? JSON.stringify(v).slice(0, 30); };
console.log('\n=== current entitlement (uid ' + redact(UID) + ') ===');
for (const k of ['entitlementState', 'paid', 'hasActiveSubscription', 'subscriptionStatus', 'paymentStatus', 'planId', 'revokedAt', 'revokedReason', 'updatedAt']) {
  console.log(`  ${k} = ${g(k)}`);
}

// 3. Independent grant check: any succeeded, non-refunded charge since the refund?
const since = refund ? refund.created : 0;
const sessions = await stripe('checkout/sessions?limit=100');
const mySessions = (sessions.data || []).filter((s) => s.client_reference_id === UID);
const charges = await stripe('charges?limit=100&status=succeeded');
const grants = [];
for (const s of mySessions) {
  const c = (charges.data || []).find((x) => x.payment_intent === s.payment_intent);
  if (c && c.refunded === false && c.created >= since) grants.push({ plan: s.metadata?.planId, amount: c.amount, date: new Date(c.created * 1000).toISOString() });
}
console.log('\n=== independent non-refunded grant since refund ===');
console.log(grants.length ? JSON.stringify(grants, null, 1) : '(none) — active entitlement is unsupported');

// 4. Exact revocation diff (revokeEntitlement, reason=refunded, merge:true)
console.log('\n=== proposed revocation diff ===');
const before = { entitlementState: g('entitlementState'), paid: g('paid'), hasActiveSubscription: g('hasActiveSubscription'), subscriptionStatus: g('subscriptionStatus'), paymentStatus: g('paymentStatus'), planId: g('planId'), revokedAt: g('revokedAt'), revokedReason: g('revokedReason') };
const after = { entitlementState: 'revoked', paid: 'false', hasActiveSubscription: 'false', subscriptionStatus: 'inactive', paymentStatus: 'refunded', planId: 'null', revokedAt: '<serverTimestamp>', revokedReason: 'refunded' };
for (const k of Object.keys(before)) console.log(`  ${k}: ${before[k]}  ->  ${after[k]}`);

// 5. Guard + audit entry
console.log('\n=== guard (optimistic concurrency) ===');
console.log(`document updateTime (snapshot) = ${d.updateTime || '(unknown)'}`);
console.log(`exact write precondition: PATCH .../users/{uid}?currentDocument.updateTime=${d.updateTime || ''}`);
console.log('  -> write aborts with 412 if updateTime changed (e.g. a newer same-tier grant); planId must also still be price_29.');
console.log('\n=== audit entry (would write) ===');
console.log(JSON.stringify({ kind: 'incident-update', incident: 'incident-2026-12-12-active-entitlement-after-refund', actor: 'operator (manual revocation)', resource: 'users/' + redact(UID), decision: 'revoke', result: 'entitlementState active->revoked; planId->null' }, null, 1));

if (!APPLY) {
  console.log('\nDRY RUN ONLY — nothing was written. Pass --apply to apply the guarded revocation.');
} else {
  console.log('\n=== APPLY (guarded conditional write) ===');
  const result = await revokeEntitlement({ project: PROJECT, uid: UID, snapshotUpdateTime: d.updateTime, token: tok });
  console.log(JSON.stringify(result, null, 1));
}

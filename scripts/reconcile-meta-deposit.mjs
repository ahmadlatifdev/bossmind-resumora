#!/usr/bin/env node
/**
 * Reconcile the owner-confirmed US$40.00 Resumora Ads deposit (GST/HST CA$0.00,
 * 2026-12-22, FUNDED) into the central advertising fund metadata.
 * This does NOT count personal funding as business revenue, does NOT authorize
 * campaign spend above CA$10, does NOT approve expenditure, and never touches
 * Meta billing/payment settings.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PROJECT = 'resumora-live';
const token =
  String(process.env.GCLOUD_ACCESS_TOKEN || process.env.FIREBASE_ACCESS_TOKEN || '').trim() ||
  readFileSync(join(process.env.TEMP || '/tmp', 'gtok.txt'), 'utf8').trim();
if (!token) {
  console.error('Missing access token');
  process.exit(1);
}
const now = new Date().toISOString();
const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const str = (v) => ({ stringValue: String(v) });
const num = (v) => ({ doubleValue: Number(v) });
const bool = (v) => ({ booleanValue: Boolean(v) });

async function getDoc(path) {
  const r = await fetch(`${base}/${path}`, { headers });
  if (r.status === 404) return { fields: {} };
  if (!r.ok) throw new Error(`GET ${path} failed ${r.status}`);
  const d = await r.json();
  return { ...d, fields: d.fields || {} };
}
async function patchDoc(path, fields) {
  const r = await fetch(`${base}/${path}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ fields }),
  });
  if (!r.ok) throw new Error(`PATCH ${path} failed ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

const startup = await getDoc('ads_guardrails/meta_startup_funding');
const s = startup.fields;
Object.assign(s, {
  paymentVerified: bool(true),
  fundingVerified: bool(true),
  depositStatus: str('FUNDED'),
  depositConfirmed: bool(true),
  accountDepositUsd: num(40),
  accountDepositCurrency: str('USD'),
  depositDate: str('2026-12-22'),
  fundingDate: str('2026-12-22'),
  gstHstCad: num(0),
  taxesAndFeesCad: num(0),
  taxesAndFeesVerified: bool(true),
  campaignLimitCad: num(10),
  maxInitialDepositCad: num(10),
  approvedByOwner: bool(false),
  ownerApproved: bool(false),
  authorizedAmountCad: num(0),
  autoRenew: bool(false),
  autoRecharge: bool(false),
  additionalPersonalFundingAllowed: bool(false),
  source: str('owner_confirmed_payment_details'),
  updatedBy: str('system'),
  updatedAtIso: str(now),
});
await patchDoc('ads_guardrails/meta_startup_funding', s);
console.log('Reconciled US$40 deposit metadata; campaign limit CA$10 retained pending explicit approval.');

const accounting = await getDoc('ads_guardrails/meta_ads_accounting');
const a = accounting.fields;
Object.assign(a, {
  taxesAndFeesCad: num(0),
  taxesAndFeesVerified: bool(true),
  gstHstCad: num(0),
  depositAmountUsd: num(40),
  depositCurrency: str('USD'),
  depositStatus: str('FUNDED'),
  depositDate: str('2026-12-22'),
  source: str('owner_confirmed_payment_details'),
  updatedBy: str('system'),
  updatedAtIso: str(now),
});
await patchDoc('ads_guardrails/meta_ads_accounting', a);
console.log('Recorded tax/fee verification (GST/HST CA$0.00) in meta_ads_accounting.');

await patchDoc('admin_audit/meta_deposit_reconciliation_20261222', {
  actorLevel: str('system'),
  endpoint: str('meta_deposit_reconciliation'),
  action: str('RECONCILE_OWNER_DEPOSIT'),
  targetId: str('Resumora Ads'),
  summary: str(
    'Owner-confirmed Resumora Ads deposit US$40.00 (GST/HST CA$0.00, payment date 2026-12-22, status FUNDED) reconciled as one-time non-revenue startup funding metadata. Original CA$10 initial campaign limit retained; spending authorization remains CA$0 pending explicit owner expenditure approval and safety release. No Meta billing/payment settings changed.'
  ),
  success: bool(true),
  createdAt: str(now),
});
console.log('Audit written. No billing or payment settings changed.');

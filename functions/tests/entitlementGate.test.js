'use strict';

/**
 * Active-entitlement decision tests — unpaid / paid / refunded / revoked /
 * complimentary states (single source of truth: functions/lib/entitlementGate.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateEntitlementState } = require('../lib/entitlementGate');

test('entitlement gate: unpaid account is inactive even with a stale planId', () => {
  assert.deepEqual(evaluateEntitlementState({ planId: 'balanced' }), {
    active: false,
    plan: 'balanced',
    complimentary: false,
    reason: 'unpaid',
  });
});

test('entitlement gate: paid account is active with its plan', () => {
  const r = evaluateEntitlementState({ planId: 'balanced', paid: true });
  assert.equal(r.active, true);
  assert.equal(r.plan, 'balanced');
  assert.equal(r.reason, 'paid');
});

test('entitlement gate: refunded account is inactive even with paid=true and a plan', () => {
  const r = evaluateEntitlementState({ planId: 'balanced', paid: true, paymentStatus: 'refunded' });
  assert.equal(r.active, false);
  assert.equal(r.reason, 'revoked');
  // A bare historical refundedAt with NO new active purchase is still revoked.
  const r2 = evaluateEntitlementState({
    planId: 'professional',
    paid: false,
    refundedAt: '2026-01-01',
  });
  assert.equal(r2.active, false);
  assert.equal(r2.reason, 'revoked');
});

test('entitlement gate: a NEW verified purchase supersedes a stale refundedAt marker', () => {
  // Owner re-purchase incident 2026-12-27: paid=true + paymentStatus=paid +
  // entitlementState=active coexist with a stale refundedAt from an OLD refund.
  const r = evaluateEntitlementState({
    planId: 'balanced',
    paid: true,
    paymentStatus: 'paid',
    entitlementState: 'active',
    subscriptionStatus: 'active',
    refundedAt: '2026-11-08T15:55:57Z',
    revokedReason: 'client_refund',
  });
  assert.equal(r.active, true);
  assert.equal(r.plan, 'balanced');
  assert.equal(r.reason, 'paid');
});

test('entitlement gate: refund revoked markers still beat refundedAt alone when unrefunded state is absent', () => {
  const r = evaluateEntitlementState({
    planId: 'professional',
    paid: true,
    paymentStatus: 'paid',
    entitlementState: 'revoked',
    refundedAt: '2026-01-01',
  });
  assert.equal(r.active, false);
  assert.equal(r.reason, 'revoked');
});

test('entitlement gate: revoked entitlementState is inactive', () => {
  const r = evaluateEntitlementState({
    planId: 'professional',
    paid: true,
    subscriptionStatus: 'active',
    entitlementState: 'revoked',
  });
  assert.equal(r.active, false);
  assert.equal(r.reason, 'revoked');
});

test('entitlement gate: authorized complimentary access (advanced) is preserved', () => {
  const r = evaluateEntitlementState({ planId: 'advanced', complimentaryAccess: true });
  assert.equal(r.active, true);
  assert.equal(r.complimentary, true);
  assert.equal(r.reason, 'complimentary');
  const r2 = evaluateEntitlementState({ planId: 'advanced', entitlementState: 'complimentary' });
  assert.equal(r2.active, true);
  assert.equal(r2.complimentary, true);
});

test('entitlement gate: planId advanced WITHOUT explicit authorization is NOT complimentary', () => {
  const r = evaluateEntitlementState({ planId: 'advanced' });
  assert.equal(r.active, false);
  assert.equal(r.complimentary, false);
  assert.equal(r.reason, 'unpaid');
});

test('entitlement gate: subscription active state counts as paid', () => {
  const r = evaluateEntitlementState({ planId: 'basic', subscriptionStatus: 'active' });
  assert.equal(r.active, true);
  assert.equal(r.reason, 'paid');
});

test('webhook grant clears stale refund markers on a new purchase (static guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'stripeEventProcessor.js'), 'utf8');
  assert.ok(
    src.includes('refundedAt: FieldValue.delete()'),
    'new purchase deletes stale refundedAt'
  );
  assert.ok(
    src.includes('revokedReason: FieldValue.delete()'),
    'new purchase deletes stale revokedReason'
  );
});

test('payment history endpoint is server-resolved with receipts (static guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'billingEndpoints.js'), 'utf8');
  assert.ok(src.includes('exports.listPaymentHistory'), 'payment history endpoint exists');
  assert.ok(src.includes('masked_reference'), 'masked transaction references returned');
  assert.ok(src.includes('receipt_url'), 'receipts returned');
  assert.ok(
    src.includes('verified.planId !== canonicalizePlanId(userData.planId)'),
    'the verified checkout plan must match the authenticated account plan'
  );
});

test('resume sync: empty-overwrite guard + version history (static guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'resumeIngest.js'), 'utf8');
  const draftBlock = src.slice(
    src.indexOf('exports.getResumeDraft'),
    src.indexOf('exports.generateResumePDF')
  );
  assert.ok(
    draftBlock.includes("req.method !== 'GET' && req.method !== 'POST'"),
    'draft endpoint accepts GET (read) + POST (sync)'
  );
  assert.ok(draftBlock.includes("'EMPTY_DRAFT'"), 'empty sync rejected');
  assert.ok(draftBlock.includes('versions_'), 'previous versions are backed up before overwrite');
  assert.ok(draftBlock.includes('pruneVersions'), 'version history is bounded');
  assert.ok(draftBlock.includes('backedUpAt'), 'version timestamps recorded');
});

test('resume draft endpoints: server-side retrieval + PDF fallback (static guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'resumeIngest.js'), 'utf8');
  assert.ok(src.includes('exports.getResumeDraft'), 'draft retrieval endpoint exists');
  assert.ok(
    src.includes("collection('resumeDrafts').doc('latest')"),
    'draft is read from server-side users/{uid}/resumeDrafts/latest'
  );
  assert.ok(
    src.includes('Never consumes a free edit') || src.includes('never consumes'),
    'draft retrieval never consumes an edit'
  );
  const pdfBlock = src.slice(
    src.indexOf('exports.generateResumePDF'),
    src.indexOf('exports.generateLuxuryPdf')
  );
  assert.ok(
    pdfBlock.includes("collection('resumeDrafts').doc('latest')"),
    'PDF generation falls back to the saved server draft'
  );
});

test('resume storage: canonical shape, sync conflict guard, self-report (static guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ingest = fs.readFileSync(path.join(__dirname, '..', 'resumeIngest.js'), 'utf8');
  assert.ok(ingest.includes('function canonicalDraftDoc'), 'canonical draft shape helper exists');
  assert.ok(
    ingest.includes('function normalizeDraftDoc'),
    'legacy flat shape is normalized on read'
  );
  assert.ok(ingest.includes("'SYNC_CONFLICT'"), 'conflicting sync is rejected, never overwritten');
  assert.ok(ingest.includes('unchanged: true'), 'identical content sync is a verified no-op');
  const billing = fs.readFileSync(path.join(__dirname, '..', 'billingEndpoints.js'), 'utf8');
  assert.ok(
    billing.includes('exports.reportClientIssue'),
    'client issues flow into shared error memory'
  );
  const api = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'lib', 'resumeApi.js'),
    'utf8'
  );
  const queue = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'lib', 'syncQueue.mjs'),
    'utf8'
  );
  assert.ok(
    api.includes("from './syncQueue.mjs'") && api.includes('queueStorageKey'),
    'offline sync queue persists drafts'
  );
  assert.ok(queue.includes('resumora_sync_queue_v1:'), 'per-user queue storage key defined');
  assert.ok(api.includes('flushSyncQueue'), 'queued drafts retry on the next visit');
});

test('ownership + edit enforcement: client identities never trusted; sync never touches editsUsed', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ingest = fs.readFileSync(path.join(__dirname, '..', 'resumeIngest.js'), 'utf8');
  const draftBlock = ingest.slice(
    ingest.indexOf('exports.getResumeDraft'),
    ingest.indexOf('exports.generateResumePDF')
  );
  assert.ok(
    draftBlock.includes('decoded.uid') && draftBlock.includes('doc(String(decoded.uid))'),
    'draft is resolved from the authenticated uid only (no client-supplied identity)'
  );
  assert.ok(
    !/(editsUsed\s*[:=]\s*(FieldValue|[0-9])|editsUsed\s*\+)/.test(draftBlock),
    'the sync/read path never WRITES editsUsed (read-only display is fine; consumption stays in the server transaction)'
  );
  const billing = fs.readFileSync(path.join(__dirname, '..', 'billingEndpoints.js'), 'utf8');
  const paymentBlock = billing.slice(
    billing.indexOf('async function buildPaymentHistory'),
    billing.indexOf('function registerBillingEndpoints')
  );
  assert.ok(
    paymentBlock.includes('userData.stripeCustomerId') &&
      paymentBlock.includes('userData.lastPaymentIntentId'),
    'payment history resolves from the authenticated user record only'
  );
  assert.ok(
    !/body\.customerId/.test(paymentBlock),
    'payment history never accepts a client-supplied customer id'
  );
});

test('deploy workflow: invoker status is READ-ONLY; failures use real exit codes (regression)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', '.github', 'workflows', 'deploy-prod.yml'),
    'utf8'
  );
  assert.ok(
    src.includes('gcloud run services get-iam-policy'),
    'workflow reads the policy instead of mutating it'
  );
  assert.ok(!src.includes('add-iam-policy-binding'), 'no automatic allUsers grant attempts remain');
  assert.ok(
    src.includes('STATUS=$?') || src.includes('$? -ne 0'),
    'failure determined by actual exit code'
  );
  assert.ok(
    src.includes('PRIVATE (owner decision required') &&
      src.includes('PUBLIC (handler auth enforces access)'),
    'per-function status reported honestly'
  );
});

test('payment gateway: Stripe secret declared + unconditional auth (regression)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const billing = fs.readFileSync(path.join(__dirname, '..', 'billingEndpoints.js'), 'utf8');
  const refundsBlock = billing.slice(
    billing.indexOf('exports.listRefundsHttp'),
    billing.indexOf('exports.processClientRefund')
  );
  assert.ok(
    refundsBlock.includes('secrets: stripeApiSecrets'),
    'the refunds service declares the Stripe secret (payment gateway needs it)'
  );
  assert.ok(
    refundsBlock.includes('UNCONDITIONALLY') &&
      !/ALLOW_UNAUTH_BILLING/.test(
        refundsBlock.slice(
          refundsBlock.indexOf("mode || ''"),
          refundsBlock.indexOf('buildPaymentHistory')
        )
      ),
    'payment history auth is unconditional — no environment flag can expose it'
  );
  const selfHeal = fs.readFileSync(path.join(__dirname, '..', 'selfHeal.js'), 'utf8');
  assert.ok(
    selfHeal.includes('legacy_optional'),
    'absent legacy price env vars are reconciled (no false env_price_drift)'
  );
});

test('refund accounting: remaining refundable cents uses the Charge amount_refunded', () => {
  const { remainingRefundableCents } = require('../lib/refundEngine');
  assert.equal(remainingRefundableCents({ amount: 4900, amount_refunded: 0 }), 4900);
  assert.equal(remainingRefundableCents({ amount: 4900, amount_refunded: 1617 }), 3283);
  assert.equal(remainingRefundableCents({ amount: 4900, amount_refunded: 4900 }), 0);
  assert.equal(remainingRefundableCents({ amount: 0 }), 0);
  // Captured amounts are authoritative when present (Stripe partial capture).
  assert.equal(
    remainingRefundableCents({ amount: 4900, amount_captured: 3200, amount_refunded: 0 }),
    3200
  );
  assert.equal(
    remainingRefundableCents({ amount: 4900, amount_captured: 3200, amount_refunded: 1000 }),
    2200
  );
  // Explicit zero capture is authoritative — never substitute the authorized amount.
  assert.equal(
    remainingRefundableCents({ amount: 4900, amount_captured: 0, amount_refunded: 0 }),
    0
  );
});

test('refund submissions require an approved expected amount (static guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'billingEndpoints.js'), 'utf8');
  assert.ok(src.includes('EXPECTED_REFUND_REQUIRED'), 'missing approved amount is rejected');
  assert.ok(src.includes('REFUND_AMOUNT_CHANGED'), 'drifted amount is rejected');
  assert.ok(src.includes('REFUND_PURCHASE_MISMATCH'), 'purchase identity mismatch is rejected');
  assert.ok(
    src.includes('REFUND_PURCHASE_IDENTITY_REQUIRED'),
    'missing purchase identity is rejected'
  );
  assert.ok(
    src.includes('resolveRefundablePurchase'),
    'preview and processing share one purchase resolver'
  );
  const v2Start = src.indexOf('exports.getRefundPreviewV2 =');
  const v2End = src.indexOf('exports.getRevenueAnalytics =');
  const v2Block = src.slice(v2Start, v2End);
  assert.ok(
    v2Block.includes('refundPreviewHandler(buildRefundPreviewV2)') &&
      src.includes('refundPreviewHandler(buildRefundPreview)') &&
      src.includes('await resolveRefundablePurchaseForAccount(stripe, db, uid, userData)'),
    'V2 uses the single-purchase resolver (no aggregation)'
  );
  assert.ok(
    !/\.reduce\(\(s, c\) => s \+ Number\(c\.amount/.test(v2Block),
    'V2 no longer aggregates charges'
  );
});

test('both refund submit paths require a verified preview (client static guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'pages', 'AccountPage.tsx'),
    'utf8'
  );
  assert.ok(
    src.includes('expectedRefundCents: Number(refundPreview.refund_cents)'),
    'refund modal sends the approved amount'
  );
  assert.ok(src.includes('openRefundModal'), 'refund modal fetches the verified preview first');
  assert.ok(
    src
      .replace(/\s/g, '')
      .includes(
        'disabled={!refundPreview?.charge_id||!refundPreview?.currency||!(Number(refundPreview.refund_cents)>0)||!!refundPreview.verification_unavailable}'
      ),
    'confirm disabled without a verified preview'
  );
  // Cancellation path must send the SAME identifiers as the refund modal.
  assert.ok(src.includes("chargeId: preview.charge_id || ''"), 'cancel path submits the charge id');
  assert.ok(
    src.includes("currency: preview.currency || 'usd'"),
    'cancel path submits the currency'
  );
});

/**
 * Billing endpoints: refund preview, cancel+refund, service events, refund history.
 */
const path = require('path');
const { onRequest } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const {
  recordServiceEvent,
  listRefunds,
  ensurePlansSeeded,
  saveRefundRecord,
  getServiceProgress,
  calculateRefundAmount,
} = require('./lib/serviceDelivery');
const {
  buildRefundPreview,
  cancelSubscriptionWithRefund,
  remainingRefundableCents,
} = require('./lib/refundEngine');
const { buildVerifiedPurchase, resolveSessionOwner } = require('./lib/checkoutVerification');
const { APPROVED_PLANS, canonicalizePlanId } = require('./lib/checkoutPricing');
const { buildRefundPreviewV2 } = require('./lib/refundEngineV2');
const { computeRevenueAnalytics, predictChurnRisk } = require('./lib/analyticsEngine');
const { stripeApiSecrets, getStripeClient } = require('./lib/stripeSecrets');

// The ONLY refund calculation is the approved service-delivery policy in
// ./lib/serviceDelivery (calculateRefundAmount) — shared by the preview and
// the processing endpoints. No separate rates, no hardcoded percentages.

// Remaining refundable cents live in ./lib/refundEngine (charge-level, capture-aware).

/**
 * Validate the purchase identity submitted with a refund confirmation.
 * chargeId and currency are REQUIRED and must match the server-resolved
 * purchase exactly. Returns { ok:true } or { ok:false, code, error }.
 */
function validateRefundIdentity({ clientChargeId, clientCurrency, purchase }) {
  const chargeId = String(clientChargeId || '').trim();
  const currency = String(clientCurrency || '')
    .trim()
    .toLowerCase();
  if (!chargeId || !currency) {
    return {
      ok: false,
      code: 'REFUND_PURCHASE_IDENTITY_REQUIRED',
      error: 'The confirmed purchase identity (charge and currency) is required.',
    };
  }
  if (chargeId !== purchase.chargeId || currency !== purchase.currency) {
    return {
      ok: false,
      code: 'REFUND_PURCHASE_MISMATCH',
      error: 'The purchase you confirmed no longer matches. Please refresh the preview.',
    };
  }
  return { ok: true };
}

/**
 * Duplicate-submission guard shared by the refund processing endpoint:
 * a processed refund for this customer is terminal — never create a second
 * financial transaction.
 */
function isRefundAlreadyProcessed(userData = {}) {
  return Boolean(
    String(userData.paymentStatus || '') === 'refunded' ||
    userData.refundedAt ||
    userData.entitlementState === 'revoked'
  );
}

/**
 * Resolve the SINGLE verified, eligible purchase shared by the refund preview
 * AND the refund processing endpoint (so the previewed amount always equals
 * the processed amount for the same purchase).
 *
 * Order: the customer's own stored PaymentIntent → its latest_charge (Stripe
 * docs) → the most recent eligible Charge. Never trusts client ids; excludes
 * refunded charges; accounts for partial refunds via the Charge's
 * amount_refunded.
 */
async function resolveRefundablePurchase(stripe, userData) {
  const customerId = String(userData.stripeCustomerId || '').trim();
  const storedIntent = String(
    userData.lastPaymentIntentId || userData.payment_intent_id || ''
  ).trim();

  let charge = null;
  let paymentIntentId = storedIntent;

  if (storedIntent) {
    try {
      const pi = await stripe.paymentIntents.retrieve(storedIntent);
      if (pi && pi.status === 'succeeded') {
        if (pi.latest_charge) {
          const c = await stripe.charges.retrieve(String(pi.latest_charge));
          if (c && c.paid) charge = c;
        } else {
          const list = await stripe.charges.list({ payment_intent: storedIntent, limit: 5 });
          charge = list.data.find((c) => c.paid) || null;
        }
        if (charge) paymentIntentId = String(charge.payment_intent || storedIntent);
      }
    } catch (_) {
      /* fall through to customer charge lookup */
    }
  }

  if (!charge && customerId) {
    const list = await stripe.charges.list({ customer: customerId, limit: 20 });
    charge =
      list.data.find((c) => c.paid && !c.refunded && remainingRefundableCents(c) > 0) || null;
    if (charge) paymentIntentId = String(charge.payment_intent || '');
  }

  if (
    !charge ||
    !charge.id ||
    charge.refunded ||
    charge.disputed ||
    !charge.currency ||
    !paymentIntentId ||
    !charge.payment_intent
  )
    return null;
  const remaining = remainingRefundableCents(charge);
  if (!Number.isSafeInteger(remaining) || remaining <= 0) return null;
  return {
    paymentIntentId,
    chargeId: String(charge.id),
    currency: String(charge.currency || 'usd').toLowerCase(),
    remainingCents: remaining,
    previouslyRefundedCents: Number(charge.amount_refunded || 0),
    chargedAt: charge.created ? new Date(Number(charge.created) * 1000).toISOString() : null,
  };
}

function loadEnvFiles() {
  try {
    require('dotenv').config({ path: path.join(__dirname, '.env') });
  } catch (_) {
    /* optional */
  }
}

loadEnvFiles();

function cors(res, req) {
  const origin = String((req && req.get && req.get('origin')) || '');
  const allowed = new Set([
    'https://resumora.net',
    'https://www.resumora.net',
    'https://client-resumora-live.web.app',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:3000',
    'http://localhost:3005',
  ]);
  const allow = allowed.has(origin) ? origin : 'https://resumora.net';
  res.set('Access-Control-Allow-Origin', allow);
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.set('Vary', 'Origin');
}

function parseBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch (_) {
      body = {};
    }
  }
  return body || {};
}

let stripeClient = null;
function getStripe() {
  if (!stripeClient) stripeClient = getStripeClient();
  return stripeClient;
}

async function verifyFirebaseUser(req) {
  const header = String(req.get('authorization') || req.get('Authorization') || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  try {
    return await getAuth().verifyIdToken(match[1]);
  } catch {
    return null;
  }
}

async function resolveCustomerContext(req, body = {}) {
  const decoded = await verifyFirebaseUser(req);
  const stripe = getStripe();
  let customerId = String(body.customerId || body.customer_id || '').trim();
  let subscriptionId = String(body.subscriptionId || body.subscription_id || '').trim();
  let email = String(body.email || decoded?.email || '').trim();
  let planId = String(body.planId || body.plan_id || 'basic').trim();
  const userId = decoded?.uid || body.userId || null;

  if (stripe && email && !customerId) {
    const found = await stripe.customers.list({ email, limit: 1 });
    if (found.data[0]) customerId = found.data[0].id;
  }

  if (stripe && customerId && !subscriptionId) {
    const subs = await stripe.subscriptions.list({
      customer: customerId,
      status: 'all',
      limit: 10,
    });
    const active =
      subs.data.find((s) => s.status === 'active' || s.status === 'trialing') || subs.data[0];
    if (active) {
      subscriptionId = active.id;
      planId = active.metadata?.planId || planId;
    }
  }

  return { decoded, customerId, subscriptionId, email, planId, userId, stripe };
}

/**
 * Payment history resolved from the authenticated user's OWN record only —
 * never from client-supplied identifiers. Shared by listPaymentHistory and
 * the listRefundsHttp gateway (mode=payments).
 */
async function buildPaymentHistory(stripe, db, uid) {
  if (!stripe) throw new Error('STRIPE_SECRET_KEY not configured');
  const userSnap = await db.collection('users').doc(String(uid)).get();
  const userData = userSnap.exists ? userSnap.data() || {} : {};
  const stripeCustomerId = String(userData.stripeCustomerId || '').trim();
  const lastPaymentIntentId = String(userData.lastPaymentIntentId || '').trim();

  let charges = [];
  if (stripeCustomerId) {
    const list = await stripe.charges.list({ customer: stripeCustomerId, limit: 50 });
    charges = list.data || [];
  }
  if (charges.length === 0 && lastPaymentIntentId) {
    const list = await stripe.charges.list({
      payment_intent: lastPaymentIntentId,
      limit: 10,
    });
    charges = list.data || [];
  }

  return charges
    .filter((c) => c.status === 'succeeded')
    .map((c) => ({
      id: c.id,
      masked_reference: `${String(c.id).slice(0, 5)}…${String(c.id).slice(-4)}`,
      amount: Number(c.amount || 0),
      amount_refunded: Number(c.amount_refunded || 0),
      currency: String(c.currency || 'usd').toLowerCase(),
      status: c.refunded
        ? 'refunded'
        : Number(c.amount_refunded) > 0
          ? 'partial_refund'
          : 'succeeded',
      created: c.created ? new Date(Number(c.created) * 1000).toISOString() : null,
      brand:
        (c.payment_method_details &&
          c.payment_method_details.card &&
          c.payment_method_details.card.brand) ||
        null,
      last4:
        (c.payment_method_details &&
          c.payment_method_details.card &&
          c.payment_method_details.card.last4) ||
        null,
      receipt_url: c.receipt_url || null,
    }));
}

// A profile can be edited by its owner. Neither its payment IDs nor an email
// match prove who owns a charge. Recheck Stripe on preview AND confirmation.
async function resolveRefundablePurchaseForAccount(stripe, db, uid, userData) {
  if (userData.paymentStatus !== 'paid' && userData.paid !== true) return null;
  const ref = await db.collection('stripe_current_checkouts').doc(uid).get();
  let session;
  if (ref.exists) {
    const sessionId = ref.data()?.sessionId;
    if (!sessionId) return null;
    session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session?.id !== sessionId) return null;
  } else {
    // Older one-time checkouts can have neither a Customer nor a stored intent.
    // Stripe lists newest first. Select by UID before checking the balance so a
    // refunded or mismatched current purchase cannot expose an older payment.
    const matchesAccount = (item) =>
      resolveSessionOwner(item) === uid &&
      (item.metadata?.projectId || 'resumora') === 'resumora' &&
      item.payment_status === 'paid';
    const recent = await stripe.checkout.sessions.list({ status: 'complete', limit: 100 });
    session = recent.data.find(matchesAccount);
    // A profile reference may narrow a search beyond the recent window.
    // It must never substitute for Stripe's checkout owner and current plan.
    if (!session && recent.has_more) {
      const intent = userData.lastPaymentIntentId || userData.payment_intent_id;
      const customer = userData.stripeCustomerId;
      const filter =
        typeof customer === 'string' && /^cus_[A-Za-z0-9]+$/.test(customer)
          ? { customer }
          : typeof intent === 'string' && /^pi_[A-Za-z0-9]+$/.test(intent)
            ? { payment_intent: intent }
            : null;
      if (filter) {
        const older = await stripe.checkout.sessions.list({
          status: 'complete',
          limit: 100,
          ...filter,
        });
        session = older.data.find(matchesAccount);
      }
    }
  }

  const verified = buildVerifiedPurchase(session, { uid });
  if (
    !verified.verified ||
    verified.mode !== 'payment' ||
    verified.paymentStatus !== 'paid' ||
    session.status !== 'complete' ||
    (session.metadata?.projectId || 'resumora') !== 'resumora' ||
    (session.metadata?.firebaseUid && session.metadata.firebaseUid !== uid) ||
    !Object.hasOwn(APPROVED_PLANS, verified.planId) ||
    verified.planId !== canonicalizePlanId(userData.planId) ||
    verified.currency !== 'USD' ||
    typeof session.payment_intent !== 'string' ||
    !session.payment_intent
  )
    return null;

  // Never list unrelated customer charges when this specific intent fails.
  const purchase = await resolveRefundablePurchase(stripe, {
    lastPaymentIntentId: session.payment_intent,
  });
  if (
    !purchase ||
    purchase.paymentIntentId !== session.payment_intent ||
    purchase.currency !== verified.currency.toLowerCase() ||
    purchase.remainingCents > verified.amountCents
  )
    return null;

  return { ...purchase, planId: verified.planId, customerId: session.customer || '' };
}

function refundPreviewHandler(buildPreview) {
  return async (req, res) => {
    cors(res, req);
    res.set('Cache-Control', 'private, no-store');
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'GET' && req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }
    const decoded = await verifyFirebaseUser(req);
    if (!decoded?.uid) return res.status(401).json({ error: 'Authentication required' });
    try {
      const uid = String(decoded.uid);
      const stripe = getStripe();
      if (!stripe) return res.status(503).json({ error: 'Refund verification unavailable' });
      const db = getFirestore();
      const snap = await db.collection('users').doc(uid).get();
      const userData = snap.exists ? snap.data() || {} : {};
      const purchase = isRefundAlreadyProcessed(userData)
        ? null
        : await resolveRefundablePurchaseForAccount(stripe, db, uid, userData);
      if (!purchase) {
        return res.status(200).json({
          ok: true,
          verification_unavailable: true,
          total_paid_cents: 0,
          refund_cents: 0,
          total_paid_formatted: null,
          refund_formatted: null,
          reason: 'no_verified_payment',
        });
      }
      const preview = await buildPreview({
        customerId: purchase.customerId || uid,
        subscriptionId: '',
        planId: purchase.planId,
        totalPaidCents: purchase.remainingCents,
      });
      return res.status(200).json({
        ok: true,
        customer_id: purchase.customerId,
        subscription_id: '',
        plan_id: purchase.planId,
        payment_intent_id: purchase.paymentIntentId,
        charge_id: purchase.chargeId,
        currency: purchase.currency,
        charged_at: purchase.chargedAt,
        ...preview,
        original_paid_cents: purchase.remainingCents + purchase.previouslyRefundedCents,
        previously_refunded_cents: purchase.previouslyRefundedCents,
      });
    } catch (err) {
      console.error('[refund-preview] verification failed', err?.type || err?.name);
      return res.status(503).json({ error: 'Refund verification unavailable' });
    }
  };
}

function registerBillingEndpoints(exports) {
  ensurePlansSeeded().catch(() => {});

  exports.getRefundPreview = onRequest(
    {
      region: 'us-central1',
      cors: false,
      timeoutSeconds: 30,
      memory: '256MiB',
      secrets: stripeApiSecrets,
    },
    refundPreviewHandler(buildRefundPreview)
  );

  exports.cancelSubscription = onRequest(
    {
      region: 'us-central1',
      cors: false,
      timeoutSeconds: 60,
      memory: '512MiB',
      secrets: stripeApiSecrets,
    },
    async (req, res) => {
      cors(res, req);
      if (req.method === 'OPTIONS') return res.status(204).send('');
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

      try {
        const body = parseBody(req);
        const ctx = await resolveCustomerContext(req, body);
        if (!ctx.decoded && process.env.ALLOW_UNAUTH_BILLING !== 'true') {
          return res.status(401).json({ error: 'Authentication required' });
        }
        if (!ctx.stripe) {
          return res.status(500).json({ error: 'STRIPE_SECRET_KEY not configured' });
        }
        if (!ctx.subscriptionId) {
          return res.status(400).json({ error: 'No active subscription found' });
        }

        const result = await cancelSubscriptionWithRefund(ctx.stripe, {
          customerId: ctx.customerId,
          subscriptionId: ctx.subscriptionId,
          planId: ctx.planId,
          userId: ctx.userId,
          email: ctx.email,
          cancelAtPeriodEnd: Boolean(body.cancelAtPeriodEnd),
          totalPaidCents: body.totalPaidCents,
        });

        return res.status(200).json(result);
      } catch (err) {
        const code = err.code === 'BAD_REQUEST' || err.code === 'NO_CHARGE' ? 400 : 500;
        return res.status(code).json({ error: err.message || 'Cancellation failed' });
      }
    }
  );

  exports.recordServiceEventHttp = onRequest(
    { region: 'us-central1', cors: false, timeoutSeconds: 20, memory: '256MiB' },
    async (req, res) => {
      cors(res, req);
      if (req.method === 'OPTIONS') return res.status(204).send('');
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

      try {
        const body = parseBody(req);
        const decoded = await verifyFirebaseUser(req);
        const event = await recordServiceEvent({
          customerId: body.customerId || body.customer_id || decoded?.uid,
          subscriptionId: body.subscriptionId || body.subscription_id || '',
          eventType: body.eventType || body.event_type,
          metadata: body.metadata || {},
          userId: decoded?.uid || body.userId || null,
        });
        return res.status(200).json({ ok: true, event });
      } catch (err) {
        const code = err.code === 'BAD_REQUEST' ? 400 : 500;
        return res.status(code).json({ error: err.message || 'Record failed' });
      }
    }
  );

  exports.listRefundsHttp = onRequest(
    {
      region: 'us-central1',
      cors: false,
      timeoutSeconds: 20,
      memory: '256MiB',
      // The mode=payments gateway reads Stripe charges for the authenticated
      // user — the function MUST declare the Stripe secret to receive it.
      secrets: stripeApiSecrets,
    },
    async (req, res) => {
      cors(res, req);
      if (req.method === 'OPTIONS') return res.status(204).send('');
      if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

      try {
        const decoded = await verifyFirebaseUser(req);
        // Payment history is authenticated UNCONDITIONALLY — never exposed by
        // any environment flag.
        if (!decoded) return res.status(401).json({ error: 'Authentication required' });
        // SECURE GATEWAY: this service is publicly invocable and auth-gated.
        // mode=payments serves the payment-history read through it so the
        // newer private listPaymentHistory service is not required by clients.
        if (String(req.query.mode || '') === 'payments') {
          const payments = await buildPaymentHistory(
            getStripe(),
            getFirestore(),
            String(decoded.uid)
          );
          return res.status(200).json({ ok: true, payments });
        }
        const customerId = String(req.query.customerId || '').trim();
        const refunds = await listRefunds(customerId, decoded?.uid);
        return res.status(200).json({ ok: true, refunds });
      } catch (err) {
        return res.status(500).json({ error: err.message || 'List failed' });
      }
    }
  );

  exports.reportClientIssue = onRequest(
    {
      region: 'us-central1',
      cors: false,
      timeoutSeconds: 20,
      memory: '256MiB',
    },
    async (req, res) => {
      cors(res, req);
      if (req.method === 'OPTIONS') return res.status(204).send('');
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
      try {
        const decoded = await verifyFirebaseUser(req);
        if (!decoded) return res.status(401).json({ error: 'Authentication required' });
        const body = parseBody(req);
        const service = String(body.service || 'client').slice(0, 60);
        const classification = String(body.classification || 'unclassified').slice(0, 80);
        const detail = String(body.detail || '').slice(0, 500);
        const { recordIncident } = require('./lib/sharedMemory');
        const db = getFirestore();
        const result = await recordIncident(db, {
          project: 'resumora',
          service,
          classification,
          severity: String(body.severity || 'low').slice(0, 20),
          rootCause: detail ? `client-reported: ${detail}` : null,
          deploymentVersion: null,
        });
        return res.status(200).json({ ok: true, incidentId: result.id });
      } catch (err) {
        return res.status(500).json({ error: err.message || 'Self-report failed' });
      }
    }
  );

  exports.listPaymentHistory = onRequest(
    {
      region: 'us-central1',
      cors: false,
      timeoutSeconds: 30,
      memory: '256MiB',
      secrets: stripeApiSecrets,
    },
    async (req, res) => {
      cors(res, req);
      if (req.method === 'OPTIONS') return res.status(204).send('');
      if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

      try {
        const decoded = await verifyFirebaseUser(req);
        if (!decoded) return res.status(401).json({ error: 'Authentication required' });
        const uid = String(decoded.uid);
        const stripe = getStripe();
        if (!stripe) return res.status(500).json({ error: 'STRIPE_SECRET_KEY not configured' });

        // Payment history is resolved from the authenticated user's own record
        // only — never from client-supplied identifiers.
        const payments = await buildPaymentHistory(stripe, getFirestore(), uid);
        return res.status(200).json({ ok: true, payments });
      } catch (err) {
        return res.status(500).json({ error: err.message || 'Payment history failed' });
      }
    }
  );

  exports.processClientRefund = onRequest(
    {
      region: 'us-central1',
      cors: false,
      timeoutSeconds: 60,
      memory: '512MiB',
      secrets: stripeApiSecrets,
    },
    async (req, res) => {
      cors(res, req);
      if (req.method === 'OPTIONS') return res.status(204).send('');
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

      try {
        const decoded = await verifyFirebaseUser(req);
        if (!decoded?.uid) return res.status(401).json({ error: 'Authentication required' });
        const uid = String(decoded.uid);

        const stripe = getStripe();
        if (!stripe) return res.status(500).json({ error: 'STRIPE_SECRET_KEY not configured' });

        // SECURITY: never trust a payment id from the client. Resolve the
        // SAME single verified purchase used by the preview endpoint, from Stripe
        // using only the authenticated account's checkout.
        const db = getFirestore();
        const userSnap = await db.collection('users').doc(uid).get();
        const userData = userSnap.exists ? userSnap.data() || {} : {};

        const purchase = await resolveRefundablePurchaseForAccount(stripe, db, uid, userData);
        if (!purchase) {
          return res.status(400).json({ error: 'No eligible payment found to refund' });
        }
        const { paymentIntentId, remainingCents, chargedAt, chargeId } = purchase;

        // Duplicate-submission guard: a processed refund for this customer is
        // terminal — never create a second financial transaction.
        if (isRefundAlreadyProcessed(userData)) {
          return res.status(409).json({
            error: 'A refund has already been processed for this account.',
            code: 'REFUND_ALREADY_PROCESSED',
          });
        }

        // ONE authoritative refund calculation — the approved service-delivery
        // policy, identical to the preview endpoint, on the SAME purchase.
        const stripeCustomerId = purchase.customerId;
        const progress = await getServiceProgress(stripeCustomerId || uid, '', purchase.planId);
        const calc = calculateRefundAmount(progress, remainingCents);
        const refundAmount = Math.max(0, Math.floor(Number(calc.refundCents) || 0));
        if (refundAmount <= 0) {
          return res.status(400).json({ error: 'No refundable balance under the refund policy' });
        }

        // REQUIRED: the exact amount the customer approved. Missing or drifted
        // amounts are rejected — confirmation must always match processing.
        const body = parseBody(req);
        const expectedCents = Number(body.expectedRefundCents);
        if (!Number.isFinite(expectedCents) || expectedCents <= 0) {
          return res.status(400).json({
            error: 'expectedRefundCents is required — refresh the refund preview first.',
            code: 'EXPECTED_REFUND_REQUIRED',
          });
        }
        if (expectedCents !== refundAmount) {
          return res.status(409).json({
            error: 'The refund amount changed since you reviewed it. Please refresh the preview.',
            code: 'REFUND_AMOUNT_CHANGED',
            currentRefundCents: refundAmount,
          });
        }

        // REQUIRED purchase identity: the charge and currency from the approved
        // preview must match the server-resolved purchase exactly. Missing or
        // mismatched identifiers are rejected (client values are validated,
        // never used as the source).
        const identity = validateRefundIdentity({
          clientChargeId: String(body.chargeId || ''),
          clientCurrency: String(body.currency || ''),
          purchase,
        });
        if (!identity.ok) {
          return res
            .status(identity.code === 'REFUND_PURCHASE_IDENTITY_REQUIRED' ? 400 : 409)
            .json({ error: identity.error, code: identity.code });
        }

        const stripeRefund = await stripe.refunds.create(
          {
            payment_intent: paymentIntentId,
            amount: refundAmount,
            reason: 'requested_by_customer',
            metadata: { source: 'client_self_service', uid },
          },
          {
            // Idempotency bound to the exact approved charge + amount: concurrent
            // duplicate requests resolve to ONE Stripe refund; a changed amount
            // produces a different key and is rejected by the amount check above.
            idempotencyKey: `client_refund_${uid}_${chargeId}_${refundAmount}`,
          }
        );

        // Revoke entitlement immediately after a successful refund.
        await db.collection('users').doc(uid).set(
          {
            hasActiveSubscription: false,
            entitlementState: 'revoked',
            paid: false,
            subscriptionStatus: 'inactive',
            paymentStatus: 'refunded',
            refundedAt: FieldValue.serverTimestamp(),
            revokedReason: 'client_refund',
          },
          { merge: true }
        );

        await saveRefundRecord({
          refund_id: stripeRefund.id,
          stripe_refund_id: stripeRefund.id,
          customer_id: stripeCustomerId || `uid_${uid}`,
          user_id: uid,
          amount: refundAmount,
          status: stripeRefund.status === 'succeeded' ? 'completed' : 'pending',
          reason: 'prorated_client_refund',
          charge_id: chargeId,
        });

        return res.status(200).json({
          ok: true,
          refund: {
            id: stripeRefund.id,
            amount: refundAmount,
            amount_formatted: `$${(refundAmount / 100).toFixed(2)}`,
            status: stripeRefund.status,
          },
          entitlement_revoked: true,
          charged_at: chargedAt,
        });
      } catch (err) {
        console.error('[processClientRefund] failed', err && err.message ? err.message : err);
        return res.status(500).json({ error: err.message || 'Refund failed' });
      }
    }
  );

  exports.getRefundPreviewV2 = onRequest(
    {
      region: 'us-central1',
      cors: false,
      timeoutSeconds: 30,
      memory: '256MiB',
      secrets: stripeApiSecrets,
    },
    refundPreviewHandler(buildRefundPreviewV2)
  );

  exports.getRevenueAnalytics = onRequest(
    { region: 'us-central1', cors: false, timeoutSeconds: 30, memory: '256MiB' },
    async (req, res) => {
      cors(res, req);
      if (req.method === 'OPTIONS') return res.status(204).send('');
      if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
      try {
        const days = Number(req.query.days || 30);
        const rollup = await computeRevenueAnalytics({ days });
        return res.status(200).json({ ok: true, analytics: rollup });
      } catch (err) {
        return res.status(500).json({ error: err.message || 'Analytics failed' });
      }
    }
  );

  exports.getChurnPrediction = onRequest(
    { region: 'us-central1', cors: false, timeoutSeconds: 20, memory: '256MiB' },
    async (req, res) => {
      cors(res, req);
      if (req.method === 'OPTIONS') return res.status(204).send('');
      if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
      try {
        const body = req.query;
        const churn = await predictChurnRisk({
          customerId: String(body.customerId || ''),
          subscriptionId: String(body.subscriptionId || ''),
          planId: String(body.planId || 'basic'),
          serviceStatus: String(body.serviceStatus || 'NONE'),
        });
        return res.status(200).json({ ok: true, churn });
      } catch (err) {
        return res.status(500).json({ error: err.message || 'Churn prediction failed' });
      }
    }
  );
}

module.exports = {
  registerBillingEndpoints,
  resolveRefundablePurchase,
  validateRefundIdentity,
  isRefundAlreadyProcessed,
  buildPaymentHistory,
};

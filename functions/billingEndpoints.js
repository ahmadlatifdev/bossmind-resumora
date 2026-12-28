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
const { buildRefundPreview, cancelSubscriptionWithRefund } = require('./lib/refundEngine');
const { buildRefundPreviewV2 } = require('./lib/refundEngineV2');
const { computeRevenueAnalytics, predictChurnRisk } = require('./lib/analyticsEngine');
const { stripeApiSecrets, getStripeClient } = require('./lib/stripeSecrets');

// The ONLY refund calculation is the approved service-delivery policy in
// ./lib/serviceDelivery (calculateRefundAmount) — shared by the preview and
// the processing endpoints. No separate rates, no hardcoded percentages.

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
    async (req, res) => {
      cors(res, req);
      if (req.method === 'OPTIONS') return res.status(204).send('');
      if (req.method !== 'GET' && req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
      }

      try {
        const body = req.method === 'GET' ? req.query : parseBody(req);
        const ctx = await resolveCustomerContext(req, body);
        if (!ctx.decoded && process.env.ALLOW_UNAUTH_BILLING !== 'true') {
          return res.status(401).json({ error: 'Authentication required' });
        }
        if (!ctx.subscriptionId && !ctx.customerId) {
          return res.status(400).json({ error: 'No customer or subscription found' });
        }

        // Never trust client-supplied amounts: derive the ACTUAL paid total from
        // verified server-side payment records only (invoices, then charges).
        let totalPaid = 0;
        let verified = false;
        if (ctx.stripe && ctx.subscriptionId) {
          const invoices = await ctx.stripe.invoices.list({
            subscription: ctx.subscriptionId,
            status: 'paid',
            limit: 20,
          });
          totalPaid = invoices.data.reduce((s, inv) => s + Number(inv.amount_paid || 0), 0);
          verified = totalPaid > 0;
        }
        if (!verified && ctx.stripe && ctx.customerId) {
          const charges = await ctx.stripe.charges.list({ customer: ctx.customerId, limit: 20 });
          totalPaid = charges.data
            .filter((c) => c.paid)
            .reduce((s, c) => s + Number(c.amount || 0), 0);
          verified = totalPaid > 0;
        }

        if (!verified) {
          // Payment verification unavailable: NO fabricated amounts, no
          // advertised-price fallback. The client disables confirmation.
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

        const preview = await buildRefundPreview({
          customerId: ctx.customerId,
          subscriptionId: ctx.subscriptionId,
          planId: ctx.planId,
          totalPaidCents: totalPaid,
        });

        return res.status(200).json({
          ok: true,
          customer_id: ctx.customerId,
          subscription_id: ctx.subscriptionId,
          plan_id: ctx.planId,
          ...preview,
        });
      } catch (err) {
        return res.status(500).json({ error: err.message || 'Refund preview failed' });
      }
    }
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
    { region: 'us-central1', cors: false, timeoutSeconds: 20, memory: '256MiB' },
    async (req, res) => {
      cors(res, req);
      if (req.method === 'OPTIONS') return res.status(204).send('');
      if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

      try {
        const decoded = await verifyFirebaseUser(req);
        if (!decoded && process.env.ALLOW_UNAUTH_BILLING !== 'true') {
          return res.status(401).json({ error: 'Authentication required' });
        }
        const customerId = String(req.query.customerId || '').trim();
        const refunds = await listRefunds(customerId, decoded?.uid);
        return res.status(200).json({ ok: true, refunds });
      } catch (err) {
        return res.status(500).json({ error: err.message || 'List failed' });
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
        if (!decoded) return res.status(401).json({ error: 'Authentication required' });
        const uid = String(decoded.uid);

        const stripe = getStripe();
        if (!stripe) return res.status(500).json({ error: 'STRIPE_SECRET_KEY not configured' });

        // SECURITY: never trust a payment id from the client. Resolve the payment
        // source from the authenticated user's own Firestore document only.
        const db = getFirestore();
        const userSnap = await db.collection('users').doc(uid).get();
        const userData = userSnap.exists ? userSnap.data() || {} : {};

        const stripeCustomerId = String(userData.stripeCustomerId || '').trim();
        let paymentIntentId = String(
          userData.lastPaymentIntentId || userData.payment_intent_id || ''
        ).trim();

        // Resolve the single verified, eligible purchase (never trust client ids):
        // exclude already-refunded charges and account for partial refunds via
        // amount_refunded, so the remaining refundable balance is exact.
        let totalPaidCents = 0;
        let chargedAt = null;

        if (paymentIntentId) {
          try {
            const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
            if (pi.status === 'succeeded') {
              totalPaidCents = Math.max(
                0,
                Number(pi.amount_received || pi.amount || 0) - Number(pi.amount_refunded || 0)
              );
              chargedAt = pi.created ? new Date(Number(pi.created) * 1000).toISOString() : null;
            }
          } catch (_) {
            /* fall back to charge lookup below */
          }
        }

        if (totalPaidCents <= 0 && stripeCustomerId) {
          const charges = await stripe.charges.list({ customer: stripeCustomerId, limit: 20 });
          const charge = charges.data.find(
            (c) => c.paid && !c.refunded && Number(c.amount || 0) > Number(c.amount_refunded || 0)
          );
          if (charge) {
            paymentIntentId = charge.payment_intent ? String(charge.payment_intent) : '';
            totalPaidCents = Math.max(
              0,
              Number(charge.amount || 0) - Number(charge.amount_refunded || 0)
            );
            chargedAt = charge.created
              ? new Date(Number(charge.created) * 1000).toISOString()
              : null;
          }
        }

        if (!paymentIntentId || totalPaidCents <= 0) {
          return res.status(400).json({ error: 'No eligible payment found to refund' });
        }

        // Duplicate-submission guard: a processed refund for this customer is
        // terminal — never create a second financial transaction.
        if (
          String(userData.paymentStatus || '') === 'refunded' ||
          userData.refundedAt ||
          userData.entitlementState === 'revoked'
        ) {
          return res.status(409).json({
            error: 'A refund has already been processed for this account.',
            code: 'REFUND_ALREADY_PROCESSED',
          });
        }

        // ONE authoritative refund calculation — the approved service-delivery
        // policy, identical to the preview endpoint.
        const planId = String(userData.planId || '').trim();
        const progress = await getServiceProgress(stripeCustomerId, '', planId);
        const calc = calculateRefundAmount(progress, totalPaidCents);
        const refundAmount = Math.max(0, Math.floor(Number(calc.refundCents) || 0));
        if (refundAmount <= 0) {
          return res.status(400).json({ error: 'No refundable balance under the refund policy' });
        }

        // The processed amount must EXACTLY match what the customer approved.
        const body = parseBody(req);
        const expectedCents = Number(body.expectedRefundCents);
        if (Number.isFinite(expectedCents) && expectedCents !== refundAmount) {
          return res.status(409).json({
            error: 'The refund amount changed since you reviewed it. Please refresh the preview.',
            code: 'REFUND_AMOUNT_CHANGED',
            currentRefundCents: refundAmount,
          });
        }

        const stripeRefund = await stripe.refunds.create(
          {
            payment_intent: paymentIntentId,
            amount: refundAmount,
            reason: 'requested_by_customer',
            metadata: { source: 'client_self_service', uid },
          },
          { idempotencyKey: `client_refund_${uid}_${paymentIntentId}` }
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
          charge_id: null,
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
    async (req, res) => {
      cors(res, req);
      if (req.method === 'OPTIONS') return res.status(204).send('');
      if (req.method !== 'GET' && req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
      }
      try {
        const body = req.method === 'GET' ? req.query : parseBody(req);
        const ctx = await resolveCustomerContext(req, body);
        if (!ctx.decoded && process.env.ALLOW_UNAUTH_BILLING !== 'true') {
          return res.status(401).json({ error: 'Authentication required' });
        }
        let totalPaid = 0;
        if (ctx.stripe && ctx.customerId) {
          const charges = await ctx.stripe.charges.list({ customer: ctx.customerId, limit: 20 });
          totalPaid = charges.data
            .filter((c) => c.paid)
            .reduce((s, c) => s + Number(c.amount || 0), 0);
        }
        if (totalPaid <= 0) {
          // No verified payment records: never fall back to advertised prices.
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
        const preview = await buildRefundPreviewV2({
          customerId: ctx.customerId,
          subscriptionId: ctx.subscriptionId,
          planId: ctx.planId,
          totalPaidCents: totalPaid,
        });
        return res.status(200).json({ ok: true, ...preview });
      } catch (err) {
        return res.status(500).json({ error: err.message || 'Preview v2 failed' });
      }
    }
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

module.exports = { registerBillingEndpoints };

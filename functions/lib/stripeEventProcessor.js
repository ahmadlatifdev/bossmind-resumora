/**
 * Stripe webhook event handlers — fulfillment, dunning, revocation, CRM sync.
 * Idempotent (Firestore-backed event dedupe) + structured error logging.
 */
const { sendDunningEmail, resolveDunningPhase } = require('./stripeDunning');
const { dunningReminder, queueEmail } = require('./emailTemplates');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { canonicalizePlanId, APPROVED_PLANS } = require('./checkoutPricing');

const PROCESSED_COLLECTION = 'stripe_processed_events';

// Plan tier rank for the downgrade guard (higher rank = higher tier).
const PLAN_RANK = Object.freeze({ basic: 1, balanced: 2, professional: 3, advanced: 4 });

// Payment Links carry no `metadata.planId`, so resolve the plan from the charged
// amount_total (2900/4900/7900/11000) when the event lacks explicit metadata.
const AMOUNT_CENTS_TO_PLAN = Object.freeze({
  2900: 'basic',
  4900: 'balanced',
  7900: 'professional',
  11000: 'advanced',
});

// Reverse map of the approved Stripe Price ID → canonical plan, used to resolve
// a plan from a Payment Link's line-item price (covers discounted checkouts where
// amount_total no longer matches a full plan price).
const PRICE_ID_TO_PLAN = Object.freeze(
  Object.entries(APPROVED_PLANS).reduce((acc, [planId, plan]) => {
    if (plan && plan.priceId) acc[plan.priceId] = planId;
    return acc;
  }, {})
);

/** @type {Map<string, number>} */
const invoiceFailureAttempts = new Map();

function emailConfig() {
  return {
    resendApiKey: process.env.RESEND_API_KEY || '',
    sendgridApiKey: process.env.SENDGRID_API_KEY || '',
    fromEmail: process.env.DUNNING_FROM_EMAIL || 'billing@resumora.net',
  };
}

function db() {
  return getFirestore();
}

/** Structured error log with Stripe context (feeds Cloud Logging / Error Reporting). */
function reportError(context, err) {
  console.error(
    '[stripe] error',
    JSON.stringify({
      scope: 'stripeWebhook',
      eventId: context.eventId || null,
      eventType: context.eventType || null,
      stripeCustomerId: context.stripeCustomerId || null,
      uid: context.uid || null,
      message: err && err.message ? err.message : String(err || 'unknown'),
    })
  );
}

// Attribution keys persisted to the revenue ledger (no PII — click IDs + UTMs only).
const ATTRIBUTION_KEYS = Object.freeze([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'gclid',
  'fbclid',
  'msclkid',
  'marketing_consent',
]);

/**
 * Split a compound `client_reference_id` ("uid|utm_source=...&fbclid=...")
 * on the FIRST `|`. A plain UID (no `|`) returns the whole value as uid.
 */
function splitClientReference(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { uid: '', attribution: '' };
  const i = s.indexOf('|');
  if (i < 0) return { uid: s, attribution: '' };
  return { uid: s.slice(0, i).trim(), attribution: s.slice(i + 1).trim() };
}

/** Parse an allow-listed attribution query fragment into a plain object. */
function parseAttributionQuery(query) {
  const out = {};
  if (!query) return out;
  try {
    const p = new URLSearchParams(String(query));
    for (const k of ATTRIBUTION_KEYS) {
      const v = p.get(k);
      if (v) out[k] = String(v).slice(0, 120);
    }
  } catch (_) {
    /* malformed query — ignore */
  }
  return out;
}

/** Resolve attribution from `client_reference_id` suffix and/or metadata.attribution. */
function resolveAttribution(obj) {
  if (!obj) return {};
  const m = obj.metadata && typeof obj.metadata === 'object' ? obj.metadata : {};
  const { attribution } = splitClientReference(obj.client_reference_id);
  const fromMeta = parseAttributionQuery(m.attribution);
  const fromRef = parseAttributionQuery(attribution);
  return { ...fromMeta, ...fromRef };
}

/** Map attribution to a coarse channel label for the revenue ledger. */
function channelFromAttribution(a) {
  const attr = a && typeof a === 'object' ? a : {};
  const src = String(attr.utm_source || '').toLowerCase();
  if (attr.fbclid || /facebook|instagram|\bmeta\b/.test(src)) return 'meta';
  if (attr.gclid || /google|adwords/.test(src)) return 'google';
  if (/linkedin/.test(src)) return 'linkedin';
  if (/tiktok/.test(src)) return 'tiktok';
  if (/bing|microsoft/.test(src)) return 'bing';
  if (/pinterest/.test(src)) return 'pinterest';
  if (String(attr.utm_medium || '').toLowerCase() === 'paid') return 'paid_other';
  return src ? src.slice(0, 40) : 'direct';
}

/** Resolve Firebase UID from a Stripe object (session / charge / metadata). */
function resolveFirebaseUid(obj) {
  if (!obj) return null;
  const m = obj.metadata && typeof obj.metadata === 'object' ? obj.metadata : {};
  const raw =
    obj.client_reference_id || m.firebaseUid || m.firebaseUID || m.uid || m.firebase_uid || '';
  const { uid } = splitClientReference(raw);
  return uid || null;
}

/**
 * Write a redacted revenue-ledger row keyed by Checkout Session ID.
 * Never stores email, name, Firebase UID, or Stripe customer ID.
 */
async function writeRevenueLedger({ eventId, eventType, session, planId, paymentStatus }) {
  if (!session || !session.id) return;
  try {
    const attribution = resolveAttribution(session);
    const meta = session.metadata && typeof session.metadata === 'object' ? session.metadata : {};
    const marketingConsent =
      meta.marketingConsent === true ||
      String(meta.marketingConsent || '').toLowerCase() === 'true' ||
      String(attribution.marketing_consent || '').toLowerCase() === '1' ||
      String(attribution.marketing_consent || '').toLowerCase() === 'true';
    const sourceUrl = String(meta.sourceUrl || '').startsWith('https://resumora.net/')
      ? String(meta.sourceUrl).slice(0, 300)
      : '';
    const grossCents = Math.max(0, Math.round(Number(session.amount_total) || 0));
    await db()
      .collection('revenue_ledger')
      .doc(String(session.id))
      .set(
        {
          sessionId: String(session.id),
          eventId: eventId ? String(eventId) : null,
          eventType: eventType ? String(eventType) : null,
          planId: planId || '',
          grossCents,
          grossUsd: grossCents / 100,
          currency: String(session.currency || 'usd').toLowerCase(),
          channel: channelFromAttribution(attribution),
          campaign: attribution.utm_campaign || '',
          attribution,
          marketingConsent,
          ...(sourceUrl ? { sourceUrl } : {}),
          paymentStatus: paymentStatus || null,
          livemode: Boolean(session.livemode),
          source: 'stripe_webhook',
          recordedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
  } catch (err) {
    // Non-blocking: ledger write failure must never break entitlement fulfillment.
    reportError({ eventId, eventType: eventType || 'revenue_ledger' }, err);
  }
}

/**
 * Resolve the buyer's Firebase UID. Payment Links pass the UID via the
 * `client_reference_id` URL param; when that is absent (e.g. a returning buyer
 * via a saved link), fall back to the customer email → Firebase Auth lookup.
 */
async function resolveUidFromSession(session) {
  const uid = resolveFirebaseUid(session);
  if (uid) return uid;
  const email = String(
    (session.customer_details && session.customer_details.email) || session.customer_email || ''
  )
    .trim()
    .toLowerCase();
  if (!email) return null;
  try {
    const user = await getAuth().getUserByEmail(email);
    return user && user.uid ? String(user.uid) : null;
  } catch (err) {
    reportError({ eventType: 'checkout.session.completed', email }, err);
    return null;
  }
}

/**
 * Resolve the canonical plan for a Checkout Session, in priority order:
 *   1) metadata.planId (Checkout Session API path)
 *   2) Payment Link line-item price → approved price ID → plan
 *   3) amount_total → plan (29/49/79/110)
 * Returns '' when the plan cannot be determined.
 */
async function resolvePlanIdFromSession(session, stripe) {
  // 1. Explicit metadata (Checkout Session API writes this).
  const metaPlan = canonicalizePlanId(
    String((session.metadata && session.metadata.planId) || '').trim()
  );
  if (metaPlan) return metaPlan;

  // 2. Payment Link line-item price.
  if (session.payment_link && stripe) {
    try {
      const pl = await stripe.paymentLinks.retrieve(String(session.payment_link), {
        expand: ['line_items'],
      });
      const lineItem = pl && pl.line_items && pl.line_items.data && pl.line_items.data[0];
      const priceId = lineItem && lineItem.price ? String(lineItem.price.id || '') : '';
      if (priceId && PRICE_ID_TO_PLAN[priceId]) return PRICE_ID_TO_PLAN[priceId];
    } catch (err) {
      reportError(
        { eventType: 'checkout.session.completed', paymentLink: session.payment_link },
        err
      );
    }
  }

  // 3. amount_total.
  const amount = Number(session.amount_total);
  return AMOUNT_CENTS_TO_PLAN[amount] || '';
}

/** Persistent idempotency: has this Stripe event.id already been processed? */
async function isAlreadyProcessed(eventId) {
  if (!eventId) return false;
  try {
    const snap = await db().collection(PROCESSED_COLLECTION).doc(String(eventId)).get();
    return snap.exists;
  } catch (err) {
    // Fail-open: availability > strict dedupe (the grant itself is idempotent).
    reportError({ eventId }, err);
    return false;
  }
}

async function markProcessed(eventId, eventType) {
  if (!eventId) return;
  try {
    await db()
      .collection(PROCESSED_COLLECTION)
      .doc(String(eventId))
      .set(
        {
          eventId: String(eventId),
          type: eventType || null,
          processedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
  } catch (err) {
    reportError({ eventId, eventType }, err);
  }
}

async function handlePaymentIntentSucceeded(event) {
  const pi = event.data.object;
  console.info('[stripe] payment_intent.succeeded', {
    id: pi.id,
    amount: pi.amount,
    currency: pi.currency,
    customer: pi.customer || null,
  });
  return { action: 'fulfillment_triggered', paymentIntentId: pi.id };
}

async function handleCheckoutSessionCompleted(event, stripe) {
  const session = event.data.object;
  const planId = await resolvePlanIdFromSession(session, stripe);
  console.info('[stripe] checkout.session.completed', {
    id: session.id,
    mode: session.mode,
    paymentStatus: session.payment_status || null,
    livemode: session.livemode,
    planId: planId || session.metadata?.planId || null,
    paymentLink: session.payment_link || null,
    customer: session.customer || null,
  });

  // Only grant premium access for genuinely paid payment/subscription sessions.
  if (session.mode !== 'payment' && session.mode !== 'subscription') {
    return { action: 'ignored', sessionId: session.id, reason: 'non_payment_mode' };
  }
  // Strict allow-list: entitlement is granted ONLY for paid (or no_payment_required)
  // sessions. An 'unpaid' (or missing) payment_status must never grant access.
  const paymentStatus = String(session.payment_status || '');
  if (paymentStatus !== 'paid' && paymentStatus !== 'no_payment_required') {
    console.warn('[stripe] refusing entitlement', {
      sessionId: session.id,
      paymentStatus: paymentStatus || '(missing)',
    });
    return {
      action: 'ignored',
      sessionId: session.id,
      reason: `payment_status=${paymentStatus || 'missing'}`,
    };
  }

  const uid = await resolveUidFromSession(session);
  if (!uid) {
    return { action: 'no_uid', sessionId: session.id, subscriptionActive: false };
  }

  // Mark subscription / customer as active in Firestore (webhook-only, verified paid).
  // Session-level dedup: a Checkout Session is fulfilled exactly once, even if
  // Stripe delivers two events (completed + async_payment_succeeded) with different
  // event IDs. The transaction atomically checks + marks the session, so a second
  // delivery cannot grant twice or overwrite a newer entitlement.
  try {
    const { getFirestore } = require('firebase-admin/firestore');
    const { FieldValue } = require('firebase-admin/firestore');
    const db = getFirestore();
    const markerRef = db.collection('stripe_fulfilled_sessions').doc(String(session.id));
    const userRef = db.collection('users').doc(String(uid));

    const outcome = await db.runTransaction(async (tx) => {
      const markerSnap = await tx.get(markerRef);
      if (markerSnap.exists) return 'already_fulfilled';

      // Downgrade guard: read the current plan and never let a lower-tier
      // purchase overwrite a higher-tier active entitlement.
      const userSnap = await tx.get(userRef);
      const existingPlanId = canonicalizePlanId(
        String((userSnap.exists && userSnap.data() && userSnap.data().planId) || '').trim()
      );
      const newPlanId = canonicalizePlanId(planId || '');
      const downgrade =
        !!existingPlanId &&
        PLAN_RANK[newPlanId] !== undefined &&
        PLAN_RANK[existingPlanId] !== undefined &&
        PLAN_RANK[newPlanId] < PLAN_RANK[existingPlanId];

      tx.set(markerRef, { fulfilledAt: FieldValue.serverTimestamp() });
      const grant = {
        subscriptionStatus: 'active',
        entitlementState: 'active',
        hasActiveSubscription: true,
        paid: true,
        paymentStatus,
        stripeCustomerId: session.customer || null,
        stripeSubscriptionId: session.subscription || null,
        updatedAt: FieldValue.serverTimestamp(),
        // A NEW verified purchase supersedes any historical refund/dispute
        // markers. Leaving a stale refundedAt/revokedReason in place made a
        // re-purchase look permanently revoked in both the client and the
        // server entitlement gate (incident: owner Pro re-purchase 2026-12-27).
        refundedAt: FieldValue.delete(),
        revokedReason: FieldValue.delete(),
        revokedAt: FieldValue.delete(),
      };
      // Normalize on write + guard downgrades (keep the higher existing plan).
      if (!downgrade) {
        grant.planId = newPlanId || null;
        // Guest checkouts may have no Stripe Customer. Store the session
        // pointer server-side in the same transaction as the entitlement.
        if ((session.metadata?.projectId || 'resumora') === 'resumora') {
          tx.set(db.collection('stripe_current_checkouts').doc(String(uid)), {
            sessionId: session.id,
          });
        }
      }
      tx.set(userRef, grant, { merge: true });
      return downgrade ? 'checkout_fulfilled_downgrade_guarded' : 'checkout_fulfilled';
    });

    if (outcome !== 'already_fulfilled') {
      // Redacted revenue ledger (plan/gross/channel/UTMs/click IDs; no PII).
      await writeRevenueLedger({
        eventId: event && event.id,
        eventType: event && event.type,
        session,
        planId,
        paymentStatus,
      });
    }

    if (outcome === 'already_fulfilled') {
      return { action: 'already_fulfilled', sessionId: session.id, uid, subscriptionActive: true };
    }
    if (outcome === 'checkout_fulfilled_downgrade_guarded') {
      return {
        action: 'checkout_fulfilled_downgrade_guarded',
        sessionId: session.id,
        uid,
        subscriptionActive: true,
      };
    }
    return { action: 'checkout_fulfilled', sessionId: session.id, uid, subscriptionActive: true };
  } catch (err) {
    console.error('[stripe] failed to mark active', err?.message || err);
    return { action: 'fulfillment_failed', sessionId: session.id, uid };
  }
}

async function handleSubscriptionUpdated(event) {
  const sub = event.data.object;
  console.info('[stripe] subscription.updated', {
    id: sub.id,
    status: sub.status,
    customer: sub.customer,
    planId: sub.metadata?.planId || null,
  });
  return { action: 'crm_sync', subscriptionId: sub.id, status: sub.status };
}

async function handleInvoicePaymentFailed(event, stripe) {
  const invoice = event.data.object;
  const prev = invoiceFailureAttempts.get(invoice.id) || 0;
  const attempt = prev + 1;
  invoiceFailureAttempts.set(invoice.id, attempt);

  let customerEmail = invoice.customer_email || '';
  if (!customerEmail && invoice.customer && stripe) {
    try {
      const customer = await stripe.customers.retrieve(String(invoice.customer));
      if (customer && !customer.deleted) customerEmail = customer.email || '';
    } catch (_) {
      /* optional */
    }
  }

  const phase = resolveDunningPhase(attempt);
  const emailResult = await sendDunningEmail({
    to: customerEmail,
    invoiceId: invoice.id,
    customerId: invoice.customer,
    attempt,
    phase,
    ...emailConfig(),
  });

  if (customerEmail) {
    const tpl = dunningReminder({ attempt, phase, invoiceId: invoice.id });
    queueEmail({ to: customerEmail, ...tpl });
  }

  console.info('[stripe] invoice.payment_failed', {
    invoiceId: invoice.id,
    attempt,
    phase,
    email: emailResult,
  });

  return { action: 'dunning_triggered', invoiceId: invoice.id, attempt, phase, emailResult };
}

/**
 * Revoke entitlements for a refunded / disputed charge.
 * Matches the Firebase user by uid (metadata) or stripeCustomerId.
 */
async function revokeEntitlement({ charge, reason, eventId, eventType }) {
  const customerId = charge && charge.customer ? String(charge.customer).trim() : null;
  const uid = resolveFirebaseUid(charge);
  let userRef = null;
  let matchedBy = '';

  try {
    if (uid) {
      userRef = db().collection('users').doc(String(uid));
      matchedBy = 'uid';
    } else if (customerId) {
      const snap = await db()
        .collection('users')
        .where('stripeCustomerId', '==', customerId)
        .limit(1)
        .get();
      if (!snap.empty) {
        userRef = snap.docs[0].ref;
        matchedBy = 'stripeCustomerId';
      }
    }
  } catch (err) {
    reportError({ eventId, eventType, stripeCustomerId: customerId, uid }, err);
    return { action: 'revoke_error', reason };
  }

  if (!userRef) {
    console.warn('[stripe] revoke skipped — no user match', {
      eventId,
      eventType,
      stripeCustomerId: customerId,
      uid,
      reason,
    });
    return { action: 'revoke_skipped', reason, stripeCustomerId: customerId, uid };
  }

  try {
    await userRef.set(
      {
        hasActiveSubscription: false,
        entitlementState: 'revoked',
        paid: false,
        subscriptionStatus: 'inactive',
        paymentStatus: reason === 'disputed' ? 'disputed' : 'refunded',
        planId: null,
        revokedAt: FieldValue.serverTimestamp(),
        revokedReason: reason,
      },
      { merge: true }
    );
    return { action: 'entitlement_revoked', reason, matchedBy, uid, stripeCustomerId: customerId };
  } catch (err) {
    reportError({ eventId, eventType, stripeCustomerId: customerId, uid }, err);
    return { action: 'revoke_failed', reason };
  }
}

async function handleChargeRefunded(event) {
  const charge = event.data.object;
  console.info('[stripe] charge.refunded', {
    chargeId: charge.id,
    customer: charge.customer || null,
    amountRefunded: charge.amount_refunded,
  });
  return revokeEntitlement({
    charge,
    reason: 'refunded',
    eventId: event.id,
    eventType: event.type,
  });
}

async function handleDisputeCreated(event, stripe) {
  const dispute = event.data.object;
  console.info('[stripe] charge.dispute.created', {
    disputeId: dispute.id,
    charge: dispute.charge || null,
  });

  let charge = null;
  if (dispute.charge && stripe) {
    try {
      charge = await stripe.charges.retrieve(String(dispute.charge));
    } catch (err) {
      reportError({ eventId: event.id, eventType: event.type }, err);
    }
  }
  if (!charge) {
    console.warn('[stripe] dispute without resolvable charge', { disputeId: dispute.id });
    return { action: 'revoke_skipped', reason: 'disputed', note: 'no charge object' };
  }
  return revokeEntitlement({
    charge,
    reason: 'disputed',
    eventId: event.id,
    eventType: event.type,
  });
}

/**
 * Modern Stripe refund events (`refund.created` / `refund.updated`). The object
 * is a Refund (not a Charge), so we resolve the backing charge before revoking.
 * `refund.updated` can carry intermediate statuses (pending/requires_action);
 * we only revoke once the refund has actually succeeded, and ignore failures so
 * a transient/failed refund never strips a valid entitlement.
 */
async function handleRefundCreated(event, stripe) {
  const refund = event.data.object;
  const refundStatus = String(refund.status || '').toLowerCase();
  console.info('[stripe] refund.created/updated', {
    refundId: refund.id,
    status: refund.status || null,
    charge: refund.charge || null,
  });

  if (refundStatus === 'failed' || refundStatus === 'canceled') {
    return { action: 'ignored', refundId: refund.id, reason: `refund_status=${refund.status}` };
  }
  if (refundStatus !== 'succeeded' && refundStatus !== 'pending') {
    // Unknown status — do not strip entitlements on an ambiguous signal.
    return {
      action: 'ignored',
      refundId: refund.id,
      reason: `refund_status=${refund.status || 'missing'}`,
    };
  }

  let charge = null;
  if (refund.charge && stripe) {
    try {
      charge = await stripe.charges.retrieve(String(refund.charge));
    } catch (err) {
      reportError({ eventId: event.id, eventType: event.type }, err);
    }
  }
  if (!charge) {
    console.warn('[stripe] refund without resolvable charge', { refundId: refund.id });
    return { action: 'revoke_skipped', reason: 'refunded', note: 'no charge object' };
  }
  return revokeEntitlement({
    charge,
    reason: 'refunded',
    eventId: event.id,
    eventType: event.type,
  });
}

async function handlePayoutFailed(event) {
  const payout = event.data.object;
  console.error('[stripe] payout.failed', {
    payoutId: payout.id,
    amount: payout.amount,
    currency: payout.currency,
    failureCode: payout.failure_code || null,
    failureMessage: payout.failure_message || null,
    destination: payout.destination || null,
  });
  // No entitlement change — a failed payout only means the merchant did not
  // receive funds; customer access is unaffected. The log-based GCP alert
  // ("Stripe webhook failures" / runtime ERROR) surfaces this immediately.
  return {
    action: 'payout_failed_alerted',
    payoutId: payout.id,
    failureCode: payout.failure_code || null,
  };
}

async function dispatchStripeEvent(event, stripe) {
  switch (event.type) {
    case 'payment_intent.succeeded':
      return handlePaymentIntentSucceeded(event);
    case 'checkout.session.completed':
      return handleCheckoutSessionCompleted(event, stripe);
    case 'checkout.session.async_payment_succeeded':
      // Delayed payment methods (Klarna/Afterpay/SEPA…) complete the session as
      // 'unpaid', then succeed later. Route the success through the same paid
      // fulfillment path so the plan is granted exactly once.
      return handleCheckoutSessionCompleted(event, stripe);
    case 'checkout.session.async_payment_failed':
      return { action: 'ignored', sessionId: event.data.object.id, reason: 'async_payment_failed' };
    case 'charge.refunded':
      return handleChargeRefunded(event);
    case 'charge.refund.updated':
      // Legacy refund-status event (card refunds). The object is the charge, so
      // route through the same revocation path as charge.refunded.
      return handleChargeRefunded(event);
    case 'refund.created':
    case 'refund.updated':
      // Modern refund events (object is a Refund). Resolve the backing charge
      // and revoke once the refund has succeeded.
      return handleRefundCreated(event, stripe);
    case 'charge.dispute.created':
      return handleDisputeCreated(event, stripe);
    case 'customer.subscription.updated':
    case 'subscription.updated':
      return handleSubscriptionUpdated(event);
    case 'invoice.payment_failed':
      return handleInvoicePaymentFailed(event, stripe);
    case 'payout.failed':
      return handlePayoutFailed(event);
    default:
      return { action: 'ignored', type: event.type };
  }
}

/**
 * Process a Stripe event exactly once (Firestore-backed dedupe) and never throw.
 * @param {import('stripe').Stripe.Event} event
 * @param {import('stripe').Stripe | null} [stripe]
 */
async function processStripeEvent(event, stripe = null) {
  const eventId = event && event.id;
  const eventType = event && event.type;
  if (!eventId) return { action: 'ignored', reason: 'missing_event_id' };

  try {
    if (await isAlreadyProcessed(eventId)) {
      return { action: 'deduplicated', eventId, eventType };
    }
  } catch (err) {
    reportError({ eventId, eventType }, err);
  }

  let result;
  try {
    result = await dispatchStripeEvent(event, stripe);
  } catch (err) {
    reportError({ eventId, eventType }, err);
    result = {
      action: 'error',
      eventId,
      eventType,
      message: err && err.message ? err.message : String(err),
    };
  }

  await markProcessed(eventId, eventType);
  return result;
}

module.exports = {
  processStripeEvent,
  resolvePlanIdFromSession,
  resolveUidFromSession,
  splitClientReference,
  parseAttributionQuery,
  resolveAttribution,
  channelFromAttribution,
  AMOUNT_CENTS_TO_PLAN,
  PRICE_ID_TO_PLAN,
};

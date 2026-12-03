/**
 * Dynamic Plan Management System — Firestore `plans` collection is the single
 * source of truth for pricing tiers (Basic / Pro / Business / Enterprise).
 *
 * 1) `syncPlansToStripe` — Firestore trigger. Whenever a plan is added/updated,
 *    it reconciles the Stripe Product + Price. Stripe Prices are immutable, so
 *    when `priceAmount` changes it creates a NEW price, archives the old one,
 *    and writes the new `stripePriceId` back to Firestore. Idempotent (guarded
 *    against re-trigger loops).
 *
 * 2) `savePlan` — admin-gated HTTP endpoint. Validates + writes a plan to
 *    Firestore; the write automatically triggers the Stripe sync above.
 */
'use strict';

const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { stripeApiSecrets, getStripeClient } = require('./lib/stripeSecrets');
const { assertAdminAccess } = require('./lib/adminGateAuth');

const db = getFirestore();
const COLLECTION = 'plans';
const SUPPORTED_LANGS = ['en', 'fr', 'es'];

const adminRefundPassword = defineSecret('ADMIN_REFUND_PASSWORD');

function readAdminPassword() {
  return (
    process.env.ADMIN_REFUND_PASSWORD ||
    process.env.ADMIN_PASSWORD ||
    process.env.SELF_HEAL_ADMIN_PASSWORD ||
    ''
  );
}

function planName(plan) {
  const lc = plan && plan.localizedContent ? plan.localizedContent : {};
  return (lc.en && lc.en.name) || String(plan && plan.planId) || 'Plan';
}

function planDescription(plan) {
  const lc = plan && plan.localizedContent ? plan.localizedContent : {};
  return (lc.en && lc.en.description) || '';
}

/**
 * Reconcile one plan with Stripe. Returns the authoritative product/price IDs
 * (and the synced amount) to persist. Throws on hard failure.
 */
async function syncPlanToStripe(planId, plan) {
  const stripe = getStripeClient();
  if (!stripe) throw new Error('STRIPE_SECRET_KEY not configured');

  const priceAmount = Number(plan.priceAmount);
  if (!Number.isInteger(priceAmount) || priceAmount <= 0) {
    throw new Error(`invalid priceAmount: ${plan.priceAmount}`);
  }
  const currency = String(plan.currency || 'usd').toLowerCase();

  let productId = String(plan.stripeProductId || '');
  let priceId = String(plan.stripePriceId || '');

  // If we already have a price but no product, derive the product from it.
  if (priceId && !productId) {
    try {
      const existing = await stripe.prices.retrieve(priceId);
      if (existing && existing.product) productId = String(existing.product);
    } catch {
      productId = '';
    }
  }

  // Ensure the Product exists (create/update name + metadata).
  if (productId) {
    try {
      await stripe.products.update(productId, {
        name: planName(plan),
        description: planDescription(plan),
        metadata: { planId },
      });
    } catch {
      productId = '';
    }
  }
  if (!productId) {
    const product = await stripe.products.create({
      name: planName(plan),
      description: planDescription(plan),
      metadata: { planId },
    });
    productId = product.id;
  }

  // Ensure the Price matches the amount (Stripe prices are immutable).
  let needNewPrice = !priceId;
  if (priceId) {
    try {
      const price = await stripe.prices.retrieve(priceId);
      if (Number(price.unit_amount) !== priceAmount || price.active === false) {
        needNewPrice = true;
      }
    } catch {
      needNewPrice = true;
    }
  }

  if (needNewPrice) {
    const newPrice = await stripe.prices.create({
      product: productId,
      unit_amount: priceAmount,
      currency,
      metadata: { planId },
    });
    if (priceId) {
      try {
        await stripe.prices.update(priceId, { active: false });
      } catch {
        /* archive best-effort */
      }
    }
    priceId = newPrice.id;
  }

  return { stripeProductId: productId, stripePriceId: priceId, stripePriceAmount: priceAmount };
}

/** Firestore trigger — reconcile Stripe on every plans/{planId} write. */
exports.syncPlansToStripe = onDocumentWritten(
  {
    document: `${COLLECTION}/{planId}`,
    region: 'us-central1',
    timeoutSeconds: 120,
    memory: '256MiB',
    secrets: stripeApiSecrets,
  },
  async (event) => {
    const planId = String(event.params.planId);
    const after = event.data && event.data.after;
    const before = event.data && event.data.before;

    // Deletion — archive the old price (best effort).
    if (!after || !after.exists) {
      const prev = before && before.data ? before.data() : {};
      const priceId = String(prev.stripePriceId || '');
      if (priceId) {
        const stripe = getStripeClient();
        if (stripe) {
          try {
            await stripe.prices.update(priceId, { active: false });
          } catch {
            /* ignore */
          }
        }
      }
      console.log(`[plansSync] ${planId}: deleted — archived price ${priceId || '(none)'}`);
      return;
    }

    const plan = after.data() || {};
    if (!plan.priceAmount) {
      console.log(`[plansSync] ${planId}: skipped (no priceAmount)`);
      return;
    }

    try {
      const result = await syncPlanToStripe(planId, plan);
      const changed =
        String(plan.stripeProductId || '') !== result.stripeProductId ||
        String(plan.stripePriceId || '') !== result.stripePriceId ||
        Number(plan.stripePriceAmount || 0) !== result.stripePriceAmount;

      if (changed) {
        await db.collection(COLLECTION).doc(planId).update({
          stripeProductId: result.stripeProductId,
          stripePriceId: result.stripePriceId,
          stripePriceAmount: result.stripePriceAmount,
          stripeSyncError: null,
          stripeSyncedAt: FieldValue.serverTimestamp(),
        });
        console.log(`[plansSync] ${planId}: synced → price ${result.stripePriceId}`);
      }
    } catch (err) {
      console.error(`[plansSync] ${planId}: sync failed: ${err.message}`);
      try {
        await db
          .collection(COLLECTION)
          .doc(planId)
          .update({
            stripeSyncError: String((err && err.message) || err).slice(0, 500),
            stripeSyncedAt: FieldValue.serverTimestamp(),
          });
      } catch {
        /* ignore */
      }
    }
  }
);

function sanitizeText(value) {
  return String(value == null ? '' : value).trim();
}

function sanitizeLocalizedContent(raw) {
  const out = {};
  for (const lang of SUPPORTED_LANGS) {
    const src = (raw && raw[lang]) || {};
    out[lang] = {
      name: sanitizeText(src.name),
      description: sanitizeText(src.description),
      features: Array.isArray(src.features)
        ? src.features.map((f) => sanitizeText(f)).filter(Boolean)
        : [],
    };
  }
  // Fallback: if a language is empty, inherit EN.
  const en = out.en;
  for (const lang of SUPPORTED_LANGS) {
    if (lang === 'en') continue;
    if (!out[lang].name) out[lang].name = en.name;
    if (!out[lang].description) out[lang].description = en.description;
    if (out[lang].features.length === 0) out[lang].features = en.features;
  }
  return out;
}

function parseBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  return body || {};
}

function adminCors(res, req) {
  const origin = String((req && req.get && req.get('origin')) || '');
  const allowed = new Set([
    'https://resumora.net',
    'https://www.resumora.net',
    'https://client-resumora-live.web.app',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);
  const allow = allowed.has(origin) ? origin : 'https://resumora.net';
  res.set('Access-Control-Allow-Origin', allow);
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Password');
  res.set('Vary', 'Origin');
}

/** Admin-gated save — validates + writes a plan, which triggers the Stripe sync. */
exports.savePlan = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 60,
    memory: '256MiB',
    secrets: [adminRefundPassword],
  },
  async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    try {
      await assertAdminAccess(req, db, readAdminPassword());
    } catch (err) {
      res.status(err.statusCode || 401).json({ error: err.message || 'Unauthorized' });
      return;
    }

    const body = parseBody(req);
    const planId = sanitizeText(body.planId);
    if (!planId || !/^[a-z0-9_-]{1,40}$/.test(planId)) {
      res.status(400).json({ error: 'planId is required (lowercase alphanumeric, -, _).' });
      return;
    }

    const priceAmount = Number(body.priceAmount);
    if (!Number.isInteger(priceAmount) || priceAmount <= 0) {
      res.status(400).json({ error: 'priceAmount must be a positive integer (cents).' });
      return;
    }

    const localizedContent = sanitizeLocalizedContent(body.localizedContent);
    if (!localizedContent.en.name) {
      res.status(400).json({ error: 'localizedContent.en.name is required.' });
      return;
    }

    const currency = String(body.currency || 'usd').toLowerCase();
    const isActive = body.isActive !== false;

    const doc = {
      planId,
      priceAmount,
      currency,
      isActive,
      localizedContent,
      updatedAt: FieldValue.serverTimestamp(),
    };

    // Preserve existing Stripe IDs so a content-only edit does not re-create a price.
    const existing = await db.collection(COLLECTION).doc(planId).get();
    if (existing.exists) {
      const prev = existing.data() || {};
      if (prev.stripePriceId) doc.stripePriceId = prev.stripePriceId;
      if (prev.stripeProductId) doc.stripeProductId = prev.stripeProductId;
      if (prev.stripePriceAmount) doc.stripePriceAmount = prev.stripePriceAmount;
      if (!doc.createdAt) doc.createdAt = prev.createdAt;
    } else {
      doc.createdAt = FieldValue.serverTimestamp();
    }

    await db.collection(COLLECTION).doc(planId).set(doc, { merge: true });

    res.status(200).json({
      ok: true,
      planId,
      priceAmount,
      currency,
      isActive,
      stripePriceId: doc.stripePriceId || null,
      note: 'Saved. Stripe sync is running automatically via the syncPlansToStripe trigger.',
    });
  }
);

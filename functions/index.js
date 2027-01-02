/**
 * Stripe Checkout session creator for resumora.net
 * Maps planId → Stripe Price ID dynamically (never a single hardcoded product).
 * Does not modify Stripe Prices — creates Checkout Sessions only.
 */
const path = require('path');
const fs = require('fs');
const { onRequest } = require('firebase-functions/v2/https');
const { onObjectFinalized } = require('firebase-functions/v2/storage');
const { defineSecret } = require('firebase-functions/params');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { rateLimit } = require('./lib/rateLimit');
const { verifyAppCheck } = require('./lib/appCheck');
const { validateLuxuryAsset } = require('./lib/resumePlans');

if (!getApps().length) initializeApp();
const db = getFirestore();
try {
  db.settings({ ignoreUndefinedProperties: true });
} catch {
  /* settings already applied */
}
const geminiApiKey = defineSecret('GEMINI_API_KEY');
const r2AccountId = defineSecret('R2_ACCOUNT_ID');
const r2AccessKeyId = defineSecret('R2_ACCESS_KEY_ID');
const r2SecretAccessKey = defineSecret('R2_SECRET_ACCESS_KEY');

// Every secret name declared via defineSecret() anywhere in the functions
// codebase. These are injected from Secret Manager at runtime; a dotenv file
// must never provide them, or the value would surface as a non-secret env var
// and collide with the secret binding at deploy time (Cloud Run HTTP 400:
// "Secret environment variable overlaps non secret environment variable").
const SECRET_ENV_KEYS = [
  'GEMINI_API_KEY',
  'ADMIN_REFUND_PASSWORD',
  'OWNER_PASSWORD',
  'HARD_LOCK_PASSWORD',
  'DEEPSEEK_API_KEY',
  'META_APP_SECRET',
  'FACEBOOK_PAGE_ACCESS_TOKEN',
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'TIKTOK_CLIENT_KEY',
  'TIKTOK_CLIENT_SECRET',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
];

function loadEnvFiles() {
  try {
    // Load ONLY functions/.env for local dev. Never load the repo-root .env —
    // it holds defineSecret() values and would surface as non-secret env vars,
    // colliding with the secret binding at deploy time (Cloud Run HTTP 400).
    const result = require('dotenv').config({ path: path.join(__dirname, '.env') });
    // Purge secret keys ONLY if the local dotenv file actually provided them.
    // In production there is no functions/.env, so `parsed` is empty and the
    // live Secret Manager values mounted into process.env by Cloud Run are
    // left intact (purging them here broke checkout: "STRIPE_SECRET_KEY is not
    // configured").
    const parsed = (result && result.parsed) || {};
    for (const key of SECRET_ENV_KEYS) {
      if (Object.prototype.hasOwnProperty.call(parsed, key)) {
        delete process.env[key];
      }
    }
  } catch (_) {
    /* optional */
  }
}

loadEnvFiles();

const PLAN_ENV_KEYS = {
  basic: [
    'STRIPE_PRICE_BASIC',
    'VITE_STRIPE_PRICE_BASIC',
    'NEXT_PUBLIC_STRIPE_PRICE_BASIC',
    'STRIPE_RESUMORA_BASIC_PRICE_ID',
  ],
  balanced: [
    'STRIPE_PRICE_BALANCED',
    'VITE_STRIPE_PRICE_BALANCED',
    'STRIPE_RESUMORA_BALANCED_PRICE_ID',
  ],
  professional: [
    'STRIPE_PRICE_PROFESSIONAL_TIER',
    'VITE_STRIPE_PRICE_PROFESSIONAL_TIER',
    'VITE_STRIPE_PRICE_ELITE',
    'NEXT_PUBLIC_STRIPE_PRICE_ELITE',
    'STRIPE_RESUMORA_EXECUTIVE_PRICE_ID',
  ],
  advanced: [
    'STRIPE_PRICE_ADVANCED',
    'VITE_STRIPE_PRICE_ADVANCED',
    'NEXT_PUBLIC_STRIPE_PRICE_ESSENTIAL_ADVANCED',
    'STRIPE_RESUMORA_ESSENTIAL_ADVANCED_PRICE_ID',
  ],
};

/** Global video-library kill switch (settings/features → videos_enabled). */
async function videosEnabled() {
  try {
    const snap = await db.collection('settings').doc('features').get();
    if (!snap.exists) return true;
    return (snap.data() || {}).videos_enabled !== false;
  } catch {
    return true;
  }
}

function cors(res, req) {
  const origin = String((req && req.get && req.get('origin')) || '');
  const allowed = new Set([
    'https://resumora.net',
    'https://www.resumora.net',
    'https://client-resumora-live.web.app',
  ]);
  const allow = allowed.has(origin) ? origin : 'https://resumora.net';
  res.set('Access-Control-Allow-Origin', allow);
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.set('Vary', 'Origin');
}

const videoCatalog = require('./videoCatalog');
const bilibiliPublish = require('./bilibiliPublish');
const { stripeApiSecrets, getStripeClient } = require('./lib/stripeSecrets');
const { resolveProjectCheckout, normalizeProject } = require('./lib/projectCheckout');
const {
  resolveApprovedPrice,
  verifyPriceMatchesApproved,
  canonicalizePlanId,
} = require('./lib/checkoutPricing');
const { buildVerifiedPurchase } = require('./lib/checkoutVerification');

async function verifyIdToken(req) {
  const header = String(req.get('authorization') || req.get('Authorization') || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  try {
    return await getAuth().verifyIdToken(match[1]);
  } catch {
    return null;
  }
}

async function isSubscriptionActive(uid) {
  if (!uid) return false;
  try {
    const snap = await db.collection('users').doc(String(uid)).get();
    if (!snap.exists) return false;
    const data = snap.data() || {};
    if (String(data.subscriptionStatus || '').toLowerCase() === 'active') return true;
    if (data.paid === true || data.hasActiveSubscription === true) return true;
  } catch {
    /* treat as inactive */
  }
  return false;
}

// Resolve the paid plan id (canonical: basic/balanced/professional/advanced).
async function getPlanId(uid) {
  if (!uid) return '';
  try {
    const snap = await db.collection('users').doc(String(uid)).get();
    if (!snap.exists) return '';
    return canonicalizePlanId(String((snap.data() || {}).planId || '').trim());
  } catch {
    return '';
  }
}

// Per-tier video download limits. Videos are PAUSED: public plans (Basic/Pro/
// Business) have ZERO video downloads; the allowance remains defined for the
// paused Enterprise plan only (assets and infrastructure are preserved).
const TIER_MAX_DOWNLOADS = {
  basic: 0,
  balanced: 0,
  professional: 0,
  advanced: 5,
};

// Per-tier free AI edit allowance (lifetime per one-time purchase; mirrors src/lib/plans.js).
const TIER_MAX_EDITS = {
  basic: 1,
  balanced: 2,
  professional: 3,
  advanced: 3,
};

async function getMaxDownloads(uid) {
  const planId = await getPlanId(uid);
  return TIER_MAX_DOWNLOADS[planId] !== undefined ? TIER_MAX_DOWNLOADS[planId] : 0;
}

async function getMaxEdits(uid) {
  const planId = await getPlanId(uid);
  return TIER_MAX_EDITS[planId] !== undefined ? TIER_MAX_EDITS[planId] : 1;
}

// Luxury PDFs are a Pro/Business entitlement (Basic is excluded).
async function hasLuxuryPdfAccess(uid) {
  if (!(await isSubscriptionActive(uid))) return false;
  const planId = await getPlanId(uid);
  return planId === 'balanced' || planId === 'professional' || planId === 'advanced';
}

function seriesObjectPath(videoId, lang) {
  // Episode 1 plays the single stitched cinematic master (final_interview.mp4),
  // not the per-language 01-resume-to-interview-<lang>.mp4 files.
  if (String(videoId) === 'vid-resume-to-interview') {
    return 'masters/interview-series-v1/final_interview.mp4';
  }
  const slug = String(videoId || '').replace(/^vid-/, '');
  const catalog = videoCatalog.FALLBACK_CATALOG || [];
  const entry = catalog.find((v) => v.video_id === videoId);
  const num = String(entry && entry.order ? entry.order : 1).padStart(2, '0');
  const language = ['en', 'fr', 'es'].includes(String(lang)) ? String(lang) : 'en';
  return `masters/interview-series-v1/${num}-${slug}-${language}.mp4`;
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

exports.createCheckoutSession = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 30,
    memory: '256MiB',
    secrets: stripeApiSecrets,
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    // Rate limit: 5 req/min/IP (DDoS / scripted-abuse guard).
    if (!rateLimit('checkout', req, { max: 5, windowMs: 60_000 })) {
      res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
      return;
    }
    // App Check (gated): verify reCAPTCHA Enterprise token when enforced.
    const appCheck = await verifyAppCheck(req);
    if (!appCheck.ok) {
      res.status(403).json({ error: 'App Check verification failed.' });
      return;
    }

    let body = parseBody(req);
    const projectIdEarly = normalizeProject(body.project || body.projectId || 'resumora');
    const planId = String(body.planId || '').trim();

    if (!planId) {
      res.status(400).json({ error: 'planId is required.' });
      return;
    }

    // The server's approved plan configuration is authoritative for Price ID,
    // currency, and amount. Client `priceId` / `expectedCents` are display or
    // compatibility inputs only and are never trusted for the charged amount.
    // An unknown plan (missing record) fails here before any Stripe call.
    let approved = null;
    if (projectIdEarly === 'resumora') {
      try {
        approved = resolveApprovedPrice(planId, {
          clientPriceId: body.priceId,
          clientExpectedCents: body.expectedCents,
        });
      } catch (err) {
        res.status(400).json({ error: err.message, code: err.code || 'INVALID_PLAN' });
        return;
      }
    }

    const resolved = resolveProjectCheckout({
      project: projectIdEarly,
      planId,
      bodyPriceId: body.priceId,
      resolveResumoraPriceId: () => (approved ? approved.priceId : ''),
      defaultSuccessUrl: 'https://resumora.net/checkout-success?session_id={CHECKOUT_SESSION_ID}',
      defaultCancelUrl: 'https://resumora.net/pricing?checkout=canceled',
      bodySuccessUrl: body.successUrl,
      bodyCancelUrl: body.cancelUrl,
    });

    if (!resolved.configured) {
      res.status(resolved.projectId === 'elegancyart' ? 503 : 400).json({
        error: resolved.error || 'Checkout not configured',
        projectId: resolved.projectId,
      });
      return;
    }

    const { secret, priceId, successUrl, cancelUrl, projectId, source } = resolved;
    const expectedCents = approved ? approved.amountCents : 0;

    try {
      const Stripe = require('stripe');
      const stripe = new Stripe(secret, { apiVersion: '2024-11-20.acacia' });

      const price = await stripe.prices.retrieve(priceId);
      // Authoritative verification: a stale Price ID, amount, or currency must
      // fail clearly BEFORE a Checkout Session is created.
      if (approved) {
        try {
          verifyPriceMatchesApproved(planId, price);
        } catch (err) {
          res.status(400).json({
            error: err.message,
            code: err.code || 'PRICE_MISMATCH',
            planId,
            projectId,
            ...(err.code === 'PRICE_MISMATCH'
              ? {
                  expectedCents: err.expectedCents,
                  actualCents: err.actualCents,
                  expectedCurrency: err.expectedCurrency,
                  actualCurrency: err.actualCurrency,
                  expectedPriceId: err.expectedPriceId,
                  actualPriceId: err.actualPriceId,
                }
              : {}),
          });
          return;
        }
      }
      const mode = price.type === 'recurring' ? 'subscription' : 'payment';

      const {
        fetchDefaultPaymentMethodConfigurationId,
        buildOptimizedCheckoutParams,
        resolveCurrency,
      } = require('./lib/stripeCheckoutOptimizations');

      let paymentMethodConfigurationId = null;
      try {
        paymentMethodConfigurationId = await fetchDefaultPaymentMethodConfigurationId(stripe);
      } catch (_) {
        /* PMC optional */
      }

      const locale = String(body.locale || req.get('accept-language') || '')
        .split(',')[0]
        .trim();
      const country = String(body.country || '').toUpperCase();
      const currency = resolveCurrency({
        locale,
        country,
        fallback: price.currency || 'usd',
      });

      const firebaseUid = String(body.firebaseUid || '').trim() || null;
      const clientReferenceId = firebaseUid || String(body.clientReferenceId || '').trim() || null;
      // Attribution is a URL-encoded query fragment (utm_*/gclid/fbclid) — never PII.
      // Stored in metadata so the webhook can write the revenue ledger without
      // changing client_reference_id semantics.
      const attribution = String(body.attribution || '')
        .trim()
        .slice(0, 160);

      const baseParams = {
        mode,
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: successUrl,
        cancel_url: cancelUrl,
        metadata: {
          planId,
          projectId,
          source,
          expected_cents: String(expectedCents || price.unit_amount || ''),
          advisory_only_ui: 'true',
          ...(firebaseUid ? { firebaseUid } : {}),
          ...(attribution ? { attribution } : {}),
          marketingConsent: body.marketingConsent === true ? 'true' : 'false',
        },
      };
      // Stripe rejects a null/empty client_reference_id — only attach when present.
      if (clientReferenceId) baseParams.client_reference_id = clientReferenceId;

      const sessionParams = buildOptimizedCheckoutParams(baseParams, {
        paymentMethodConfigurationId,
        currency,
      });

      const session = await stripe.checkout.sessions.create(sessionParams, {
        idempotencyKey: `checkout_${projectId}_${planId}_${Date.now().toString(36)}`,
      });

      res.status(200).json({
        sessionId: session.id,
        url: session.url,
        planId,
        projectId,
        mode,
        amount: price.unit_amount,
        // Omit priceId from response for ElegancyArt; Resumora clients historically expect it.
        ...(projectId === 'resumora' ? { priceId } : {}),
      });
    } catch (err) {
      res.status(500).json({
        error: err && err.message ? err.message : 'Stripe Checkout session creation failed',
        projectId,
      });
    }
  }
);

/**
 * Verified purchase confirmation for conversion tracking.
 * Requires a signed-in Firebase user; retrieves the Stripe Checkout Session
 * server-side, verifies paid status + ownership (compound client_reference_id
 * UID must match), and returns ONLY safe fields (actual transaction id, value,
 * currency, canonical planId). Never returns PII; no client-claimed amount trusted.
 */
exports.verifyCheckoutSession = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 30,
    memory: '256MiB',
    secrets: stripeApiSecrets,
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    if (!rateLimit('checkoutVerify', req, { max: 30, windowMs: 60_000 })) {
      res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
      return;
    }
    const decoded = await verifyIdToken(req);
    if (!decoded) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const body = parseBody(req);
    const sessionId = String(body.sessionId || body.session_id || '').trim();
    if (!/^cs_(test|live)_[A-Za-z0-9_]+$/.test(sessionId)) {
      res.status(400).json({ error: 'Invalid sessionId' });
      return;
    }
    const stripe = getStripeClient();
    if (!stripe) {
      res.status(503).json({ error: 'Checkout verification unavailable' });
      return;
    }
    try {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const result = buildVerifiedPurchase(session, { uid: decoded.uid });
      const status = result.verified ? 200 : result.reason === 'ownership_mismatch' ? 403 : 200;
      res.status(status).json({ ok: true, ...result });
    } catch (err) {
      console.error(
        '[stripe] verifyCheckoutSession failed',
        err && err.message ? err.message : 'unknown'
      );
      res.status(500).json({ error: 'Unable to verify checkout session' });
    }
  }
);

// Keep a tiny health marker for local verification
exports._plansMapped = () => Object.keys(PLAN_ENV_KEYS);

exports.videoCatalog = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 30,
    memory: '256MiB',
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      const catalog = await videoCatalog.getCatalog();
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.set('Pragma', 'no-cache');
      res.status(200).json(catalog);
    } catch (err) {
      res.status(500).json({ error: err.message || 'Catalog failed' });
    }
  }
);

exports.videoDownload = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 30,
    memory: '256MiB',
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      const decoded = await verifyIdToken(req);
      if (!decoded) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      const active = await isSubscriptionActive(decoded.uid);
      if (!active) {
        res.status(403).json({ error: 'Active subscription required' });
        return;
      }
      const maxDownloads = await getMaxDownloads(decoded.uid);
      const result = await videoCatalog.recordDownload({
        ...parseBody(req),
        userId: decoded.uid,
        maxDownloads,
      });
      res.status(result.ok ? 200 : 403).json(result);
    } catch (err) {
      const code = err.code === 'BAD_REQUEST' ? 400 : 500;
      res
        .status(code)
        .json({ error: err.message || 'Download track failed', code: err.code || null });
    }
  }
);

/**
 * Signed stream URL for a private GCS video (resumora-videos) — auth + subscription gated.
 * Object path: masters/interview-series-v1/{NN}-{slug}-{lang}.mp4
 */
exports.videoSignedUrl = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 30,
    memory: '256MiB',
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    if (!(await videosEnabled())) {
      res.status(404).json({ error: 'Video library is temporarily unavailable' });
      return;
    }
    try {
      const decoded = await verifyIdToken(req);
      if (!decoded) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      const active = await isSubscriptionActive(decoded.uid);
      if (!active) {
        res.status(403).json({ error: 'Active subscription required' });
        return;
      }
      const body = parseBody(req);
      const videoId = String(body.videoId || body.video_id || '').trim();
      const language = String(body.language || 'en')
        .trim()
        .toLowerCase();
      if (!videoId) {
        res.status(400).json({ error: 'videoId is required' });
        return;
      }
      const objectPath = seriesObjectPath(videoId, language);
      const file = getStorage().bucket('resumora-videos').file(objectPath);
      const [exists] = await file.exists();
      if (!exists) {
        res.status(404).json({ error: 'Video not found in storage', objectPath });
        return;
      }
      const [signed] = await file.getSignedUrl({
        version: 'v4',
        action: 'read',
        expires: Date.now() + 60 * 60 * 1000,
      });
      res.status(200).json({ url: signed, videoId, language, expiresInSec: 3600 });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Signed URL failed' });
    }
  }
);

/**
 * Signed URL for a Cloudflare R2 object (referenced as r2://bucket/key).
 * Auth-gated; returns a temporary presigned URL.
 */
exports.secureAssetUrl = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 30,
    memory: '256MiB',
    secrets: [r2AccountId, r2AccessKeyId, r2SecretAccessKey],
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      const decoded = await verifyIdToken(req);
      if (!decoded) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      const body = parseBody(req);
      const bucket = String(body.bucket || '').trim();
      const key = String(body.key || '').trim();
      if (!bucket || !key) {
        res.status(400).json({ error: 'bucket and key are required' });
        return;
      }

      const accountId = process.env.R2_ACCOUNT_ID || '';
      const accessKeyId = process.env.R2_ACCESS_KEY_ID || '';
      const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || '';
      if (!accountId || !accessKeyId || !secretAccessKey) {
        res.status(500).json({ error: 'R2 credentials are not configured' });
        return;
      }

      const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
      const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

      const s3 = new S3Client({
        region: 'auto',
        endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId, secretAccessKey },
      });
      const command = new GetObjectCommand({ Bucket: bucket, Key: key });
      const signed = await getSignedUrl(s3, command, { expiresIn: 3600 });

      res.status(200).json({ url: signed, bucket, key, expiresInSec: 3600 });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Secure asset URL failed' });
    }
  }
);

/**
 * Luxury PDF download (luxury-pdfs/) — auth + plan gated, streams the PDF.
 * - 401 AUTH_REQUIRED
 * - 403 LUXURY_TEMPLATE_UPGRADE_REQUIRED for Basic (Pro/Business only)
 * - 404 PDF_NOT_FOUND when neither storage nor the bundled fallback has it
 * Storage is primary (owner-uploaded premium files); the bundled copies under
 * functions/assets/luxury-pdfs/ guarantee downloads always work.
 */
exports.getLuxuryPdfUrl = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 60,
    memory: '256MiB',
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    // Abuse guard for premium asset streaming.
    if (!rateLimit('luxury', req, { max: 20, windowMs: 60_000 })) {
      res.status(429).json({
        ok: false,
        error: 'Too many requests. Please wait a minute.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    try {
      const decoded = await verifyIdToken(req);
      if (!decoded) {
        res
          .status(401)
          .json({ ok: false, error: 'Authentication required', code: 'AUTH_REQUIRED' });
        return;
      }
      const uidTag = String(decoded.uid || '').slice(0, 8) + '*';
      const audit = (status, asset) => {
        try {
          db.collection('admin_audit')
            .add({
              at: new Date().toISOString(),
              action: 'luxury_pdf_download',
              uid: uidTag,
              asset,
              status,
            })
            .catch(() => {});
        } catch {
          /* ignore */
        }
      };
      const hasPdfs = await hasLuxuryPdfAccess(decoded.uid);
      if (!hasPdfs) {
        audit('denied_plan', '');
        res.status(403).json({
          ok: false,
          error: 'Pro or Business plan required for Luxury PDFs',
          code: 'LUXURY_TEMPLATE_UPGRADE_REQUIRED',
        });
        return;
      }
      const body = parseBody(req);
      const fileName = String(body.fileName || body.file || '').trim();
      const v = validateLuxuryAsset(fileName);
      if (!v.ok) {
        audit('invalid_name', '');
        res.status(400).json({ ok: false, error: v.error, code: 'INVALID_FILE_NAME' });
        return;
      }

      const bucket = process.env.LUXURY_PDF_BUCKET || 'resumora-videos';
      const objectPath = `luxury-pdfs/${fileName}`;
      const file = getStorage().bucket(bucket).file(objectPath);

      try {
        const [exists] = await file.exists();
        if (exists) {
          audit('ok_storage', fileName);
          res.set('Content-Type', 'application/pdf');
          res.set('Content-Disposition', `attachment; filename="${fileName}"`);
          file.createReadStream().pipe(res);
          return;
        }
      } catch (storageErr) {
        // Storage unreadable → fall through to the bundled asset.
        console.warn('[luxuryPdf] storage read failed:', storageErr && storageErr.code);
      }

      const bundled = path.join(__dirname, 'assets', 'luxury-pdfs', fileName);
      if (fs.existsSync(bundled)) {
        audit('ok_bundled', fileName);
        res.set('Content-Type', 'application/pdf');
        res.set('Content-Disposition', `attachment; filename="${fileName}"`);
        res.status(200).send(fs.readFileSync(bundled));
        return;
      }

      audit('not_found', fileName);
      res
        .status(404)
        .json({ ok: false, error: 'PDF not found in storage', objectPath, code: 'PDF_NOT_FOUND' });
    } catch (err) {
      res
        .status(500)
        .json({ ok: false, error: (err && err.message) || 'Luxury PDF failed', code: 'INTERNAL' });
    }
  }
);

/**
 * GCS finalize → Bilibili publish (bucket: resumora-videos).
 * Only objects under BILIBILI_UPLOAD_PREFIX (default: bilibili-outbox/) are published.
 * Cookies: BILIBILI_SESSDATA, BILIBILI_BILI_JCT, BILIBILI_DEDE_USER_ID (Secret Manager).
 */
exports.publishVideoToBilibili = onObjectFinalized(
  {
    bucket: 'resumora-videos',
    region: 'us-central1',
    timeoutSeconds: 540,
    memory: '1GiB',
  },
  async (event) => {
    const data = event.data;
    const filePath = String(data.name || '');
    try {
      console.log(
        JSON.stringify({
          scope: 'publishVideoToBilibili',
          step: 'trigger',
          filePath,
          contentType: data.contentType || null,
        })
      );
      const result = await bilibiliPublish.publishGcsObjectToBilibili(db, {
        bucket: data.bucket || 'resumora-videos',
        name: filePath,
        contentType: data.contentType || '',
        generation: String(data.generation || ''),
        size: Number(data.size || 0),
        metadata: data.metadata || {},
      });
      console.log(
        JSON.stringify({
          scope: 'publishVideoToBilibili',
          step: 'done',
          skipped: Boolean(result && result.skipped),
          bvid: result && result.bvid ? result.bvid : null,
        })
      );
    } catch (err) {
      console.error(
        JSON.stringify({
          scope: 'publishVideoToBilibili',
          step: 'error',
          filePath,
          error: String(err && err.message ? err.message : err).slice(0, 200),
        })
      );
      throw err;
    }
  }
);

const { registerAdminEndpoints } = require('./adminEndpoints');
registerAdminEndpoints(exports);

const { registerVideoArchiveExports } = require('./src');
registerVideoArchiveExports(exports);

const { registerStripeWebhook } = require('./stripeWebhook');
registerStripeWebhook(exports);

const { registerBillingEndpoints } = require('./billingEndpoints');
registerBillingEndpoints(exports);

Object.assign(exports, require('./socialBlast'));
Object.assign(exports, require('./marketingBlast'));
Object.assign(exports, require('./instagramOauth'));
Object.assign(exports, require('./socialScheduler'));
Object.assign(exports, require('./autoResolver'));
Object.assign(exports, require('./orchestrator'));
Object.assign(exports, require('./plansSync'));
Object.assign(exports, require('./featureFlags'));
Object.assign(exports, require('./resumeIngest'));

const { registerTiktokOAuth } = require('./tiktokOAuth');
registerTiktokOAuth(exports);

const { getAuth } = require('firebase-admin/auth');
const { resolveChatReply } = require('./lib/chatAgent');

function chatCors(res, req) {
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

function parseChatBody(req) {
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

async function verifyChatUser(req) {
  const header = String(req.get('authorization') || req.get('Authorization') || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  try {
    return await getAuth().verifyIdToken(match[1]);
  } catch {
    return null;
  }
}

exports.sendChatMessage = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 60,
    memory: '256MiB',
    secrets: [geminiApiKey],
  },
  async (req, res) => {
    chatCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    // Rate limit: 5 req/min/IP (DDoS / scripted-abuse guard).
    if (!rateLimit('chat', req, { max: 5, windowMs: 60_000 })) {
      res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
      return;
    }
    // App Check (gated): verify reCAPTCHA Enterprise token when enforced.
    const appCheck = await verifyAppCheck(req);
    if (!appCheck.ok) {
      res.status(403).json({ error: 'App Check verification failed.' });
      return;
    }
    try {
      const decoded = await verifyChatUser(req);
      if (!decoded) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const body = parseChatBody(req);
      const message = String(body.message || body.text || '')
        .trim()
        .slice(0, 2000);
      if (!message) {
        res.status(400).json({ error: 'message required' });
        return;
      }
      const out = await resolveChatReply({
        message,
        lang: body.lang,
        intentHint: body.intent || body.intentHint,
        planId: (decoded && decoded.planId) || body.planId || '',
        db,
      });
      res.status(200).json({ ok: true, ...out });
    } catch (err) {
      res.status(500).json({ error: err && err.message ? err.message : 'Chat failed' });
    }
  }
);

// Harness endpoints (admin + client AI chat)
const { route: harnessRoute } = require('./lib/harness/harnessRouter');
exports.harness = onRequest({ cors: true, secrets: [geminiApiKey] }, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await harnessRoute({
      mode: body.mode,
      sessionId: body.sessionId,
      message: body.message,
      history: body.history,
      headers: req.headers,
    });
    res.json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Auto-transcode videos uploaded to gs://resumora-videos/input/
const { autoTranscodeVideo } = require('./lib/video/transcodeTrigger');
exports.autoTranscodeVideo = autoTranscodeVideo;

// ---------------------------------------------------------------- Video download status + support requests

/**
 * videoDownloadStatus - ACTUAL remaining video downloads from verified
 * server-side usage records (user_downloads), per the purchased plan.
 */
exports.videoDownloadStatus = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 20,
    memory: '256MiB',
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    const decoded = await verifyIdToken(req);
    if (!decoded) {
      res.status(401).json({ ok: false, code: 'AUTH_REQUIRED', error: 'Authentication required' });
      return;
    }
    try {
      const maxDownloads = await getMaxDownloads(decoded.uid);
      const snap = await db
        .collection('user_downloads')
        .where('user_id', '==', String(decoded.uid))
        .get();
      const used = snap.size;
      const remaining = maxDownloads === 9999 ? Infinity : Math.max(0, maxDownloads - used);
      res.status(200).json({
        ok: true,
        maxDownloads: maxDownloads === 9999 ? null : maxDownloads,
        used,
        remaining: remaining === Infinity ? null : remaining,
        unlimited: maxDownloads === 9999,
      });
    } catch (err) {
      res
        .status(500)
        .json({ ok: false, code: 'INTERNAL', error: (err && err.message) || 'Status failed' });
    }
  }
);

/**
 * submitSupportRequest - genuine customer support submission (subject +
 * message), stored server-side with a customer-facing reference number.
 */
exports.submitSupportRequest = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 20,
    memory: '256MiB',
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    const decoded = await verifyIdToken(req);
    if (!decoded) {
      res.status(401).json({ ok: false, code: 'AUTH_REQUIRED', error: 'Authentication required' });
      return;
    }
    if (req.method === 'GET') {
      // Customer ticket history (per user), newest first.
      try {
        const snap = await db
          .collection('support_requests')
          .where('user_id', '==', String(decoded.uid))
          .limit(50)
          .get();
        const tickets = snap.docs
          .map((d) => {
            const data = d.data() || {};
            return {
              id: d.id,
              reference: 'SUPPORT-' + String(d.id).slice(0, 8).toUpperCase(),
              subject: String(data.subject || ''),
              category: String(data.category || 'general'),
              status: String(data.status || 'open'),
              created_at: String(data.created_at || ''),
              last_update: String(data.last_update || data.created_at || ''),
            };
          })
          .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        res.status(200).json({ ok: true, tickets });
      } catch (err) {
        res.status(500).json({ ok: false, code: 'INTERNAL', error: 'Could not load tickets' });
      }
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    const body = parseBody(req);
    const subject = String(body.subject || '')
      .trim()
      .slice(0, 120);
    const message = String(body.message || '')
      .trim()
      .slice(0, 4000);
    const category = String(body.category || 'general')
      .trim()
      .slice(0, 40)
      .toLowerCase();
    if (!subject || !message) {
      res.status(400).json({
        ok: false,
        code: 'SUPPORT_FIELDS_REQUIRED',
        error: 'Subject and message are required.',
      });
      return;
    }
    try {
      const now = new Date().toISOString();
      const docRef = await db.collection('support_requests').add({
        user_id: String(decoded.uid),
        email: String(decoded.email || ''),
        subject,
        message,
        category,
        status: 'open',
        created_at: now,
        last_update: now,
      });
      // Customer-facing reference: SUPPORT-<doc-id short>.
      const reference = 'SUPPORT-' + String(docRef.id).slice(0, 8).toUpperCase();
      res.status(200).json({ ok: true, reference, status: 'open', category, created_at: now });
    } catch (err) {
      res
        .status(500)
        .json({ ok: false, code: 'INTERNAL', error: (err && err.message) || 'Submission failed' });
    }
  }
);

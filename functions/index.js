/**
 * Stripe Checkout session creator for resumora.net
 * Maps planId → Stripe Price ID dynamically (never a single hardcoded product).
 * Does not modify Stripe Prices — creates Checkout Sessions only.
 */
const path = require('path');
const { onRequest } = require('firebase-functions/v2/https');
const { onObjectFinalized } = require('firebase-functions/v2/storage');
const { defineSecret } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');

initializeApp();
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

function loadEnvFiles() {
  try {
    require('dotenv').config({ path: path.join(__dirname, '.env') });
    require('dotenv').config({ path: path.join(__dirname, '..', '.env.local') });
    require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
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

/** Amount-verified Price IDs (must match UI $29 / $49 / $79 / $110). */
const CANONICAL_PRICE_IDS = {
  basic: 'price_1UWzcnKDmqaZUHNogqJyfWrH',
  balanced: 'price_1UWzcoKDmqaZUHNo9rXhTedQ',
  professional: 'price_1UWzcpKDmqaZUHNov1LULtQi',
  advanced: 'price_1UWzcpKDmqaZUHNoVE1Jm46M',
};

const EXPECTED_CENTS = {
  basic: 2900,
  balanced: 4900,
  professional: 7900,
  advanced: 11000,
};

function firstEnv(keys) {
  for (const key of keys) {
    const v = process.env[key];
    if (v && String(v).trim()) return String(v).trim();
  }
  return '';
}

function resolvePriceId(planId, bodyPriceId) {
  const canonical = CANONICAL_PRICE_IDS[planId] || '';
  const mapped = firstEnv(PLAN_ENV_KEYS[planId] || []);
  // Prefer body priceId only when it matches canonical for this plan.
  if (bodyPriceId && canonical && String(bodyPriceId) === canonical) return canonical;
  if (canonical) return canonical;
  if (mapped) return mapped;
  if (bodyPriceId && /^price_/.test(String(bodyPriceId))) return String(bodyPriceId);
  return '';
}

/**
 * Firestore `plans` collection is the authoritative source for pricing
 * (managed via /admin/plans + syncPlansToStripe). Falls back to canonical/env
 * when the collection is empty or unseeded so checkout never breaks.
 */
async function getPlanFromFirestore(planId) {
  try {
    const snap = await db.collection('plans').doc(String(planId)).get();
    return snap.exists ? snap.data() || {} : null;
  } catch {
    return null;
  }
}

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
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  res.set('Vary', 'Origin');
}

const videoCatalog = require('./videoCatalog');
const bilibiliPublish = require('./bilibiliPublish');
const { stripeApiSecrets, getStripeClient } = require('./lib/stripeSecrets');
const { resolveProjectCheckout, normalizeProject } = require('./lib/projectCheckout');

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
    return String((snap.data() || {}).planId || '').trim();
  } catch {
    return '';
  }
}

// Per-tier video download limits (mirrors src/lib/plans.js TIER_LIMITS).
const TIER_MAX_DOWNLOADS = {
  basic: 3,
  balanced: 5,
  professional: 9999,
  advanced: 5,
};

async function getMaxDownloads(uid) {
  const planId = await getPlanId(uid);
  return TIER_MAX_DOWNLOADS[planId] !== undefined ? TIER_MAX_DOWNLOADS[planId] : 5;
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

    let body = parseBody(req);
    const projectIdEarly = normalizeProject(body.project || body.projectId || 'resumora');
    const planId = String(body.planId || '').trim();

    if (!planId) {
      res.status(400).json({ error: 'planId is required.' });
      return;
    }

    // Firestore `plans` is authoritative for pricing (managed via /admin/plans).
    // Fall back to canonical/env when the collection is unseeded so checkout never breaks.
    let firestorePlan = null;
    if (projectIdEarly === 'resumora') {
      firestorePlan = await getPlanFromFirestore(planId);
    }

    // Resumora keeps the canonical plan allow-list; ElegancyArt plans are env-mapped.
    if (projectIdEarly === 'resumora') {
      if (!firestorePlan && !CANONICAL_PRICE_IDS[planId] && !PLAN_ENV_KEYS[planId]) {
        res.status(400).json({
          error: `Invalid planId. Expected one of: ${Object.keys(CANONICAL_PRICE_IDS).join(', ')}`,
        });
        return;
      }
    }

    const resolved = resolveProjectCheckout({
      project: projectIdEarly,
      planId,
      bodyPriceId: body.priceId,
      resolveResumoraPriceId: (p, bodyPriceId) => {
        if (firestorePlan && firestorePlan.isActive !== false && firestorePlan.stripePriceId) {
          return String(firestorePlan.stripePriceId);
        }
        return resolvePriceId(p, bodyPriceId);
      },
      defaultSuccessUrl: 'https://resumora.net/resume-studio?session_id={CHECKOUT_SESSION_ID}',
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
    const expectedCents =
      projectId === 'resumora'
        ? Number(
            (firestorePlan && firestorePlan.priceAmount) ||
              body.expectedCents ||
              EXPECTED_CENTS[planId] ||
              0
          )
        : 0;

    try {
      const Stripe = require('stripe');
      const stripe = new Stripe(secret, { apiVersion: '2024-11-20.acacia' });

      // Detect price type to choose mode + enforce amount match
      const price = await stripe.prices.retrieve(priceId);
      if (expectedCents && Number(price.unit_amount) !== expectedCents) {
        res.status(400).json({
          error: `Stripe price amount mismatch for "${planId}": expected ${expectedCents}, got ${price.unit_amount}.`,
          planId,
          projectId,
          expectedCents,
          actualCents: price.unit_amount,
        });
        return;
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
 * Signed download URL for a private luxury PDF (luxury-pdfs/) — auth + subscription gated.
 */
exports.getLuxuryPdfUrl = onRequest(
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
      const hasPdfs = await hasLuxuryPdfAccess(decoded.uid);
      if (!hasPdfs) {
        res.status(403).json({ error: 'Pro or Business plan required for Luxury PDFs' });
        return;
      }
      const body = parseBody(req);
      const fileName = String(body.fileName || body.file || '').trim();
      if (!fileName) {
        res.status(400).json({ error: 'fileName is required' });
        return;
      }
      if (!/^[A-Za-z0-9._-]+\.pdf$/.test(fileName)) {
        res.status(400).json({ error: 'Invalid fileName' });
        return;
      }
      const bucket = process.env.LUXURY_PDF_BUCKET || 'resumora-videos';
      const objectPath = `luxury-pdfs/${fileName}`;
      const file = getStorage().bucket(bucket).file(objectPath);
      const [exists] = await file.exists();
      if (!exists) {
        res.status(404).json({ error: 'PDF not found in storage', objectPath });
        return;
      }
      const [signed] = await file.getSignedUrl({
        version: 'v4',
        action: 'read',
        expires: Date.now() + 60 * 60 * 1000,
        responseDisposition: `attachment; filename="${fileName}"`,
      });
      res.status(200).json({ url: signed, fileName, expiresInSec: 3600 });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Luxury PDF URL failed' });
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
Object.assign(exports, require('./socialScheduler'));
Object.assign(exports, require('./autoResolver'));
Object.assign(exports, require('./orchestrator'));
Object.assign(exports, require('./plansSync'));
Object.assign(exports, require('./featureFlags'));
Object.assign(exports, require('./resumeIngest'));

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

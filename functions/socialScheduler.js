/**
 * socialScheduler — post scheduling (Meta Business Suite style), multi-language (EN/FR/ES).
 *
 * - Facebook: native Graph API scheduling (POST /{page-id}/feed with
 *   published=false + scheduled_publish_time, 10 min … 75 days out) using
 *   Facebook's native `multi_language_data` so each audience sees their language.
 * - Instagram: no native scheduling → stored as 'pending' and published by an
 *   every-minute cron (two-step media container → publish). Instagram has no
 *   native multi-language posts, so EN/FR/ES captions are combined into one block.
 *
 * Firestore collection: `scheduledPosts`
 *   id                  string (UUID)
 *   platform            'facebook' | 'instagram'
 *   content             { en: string, fr: string, es: string }   (map; string accepted as EN)
 *   media_url           string | null
 *   scheduled_time      Date (UTC)
 *   status              'pending' | 'published' | 'failed'
 *   facebook_page_id    string
 *   instagram_business_id string
 *   userId              string | null
 *   createdAt           Date
 *   publishedAt         Date | null
 *   publishResult       { id?, url?, scheduled? } | null
 *   error               string | null
 *
 * Credentials (process.env / Secret Manager):
 *   FACEBOOK_PAGE_ACCESS_TOKEN, FACEBOOK_PAGE_ID
 *   INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_BUSINESS_ID
 *   GEMINI_API_KEY (auto-translate)
 */
'use strict';

const crypto = require('crypto');
const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

const db = getFirestore();
const COLLECTION = 'scheduledPosts';
const GRAPH = 'https://graph.facebook.com/v21.0';
const GEMINI =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

const PLATFORMS = new Set(['facebook', 'instagram']);
const STATUSES = new Set(['pending', 'published', 'failed']);
const geminiApiKey = defineSecret('GEMINI_API_KEY');

// Facebook native scheduling window: 10 minutes … 75 days in the future.
const FB_MIN_ADVANCE_MS = 10 * 60 * 1000;
const FB_MAX_ADVANCE_MS = 75 * 24 * 60 * 60 * 1000;

function env(name) {
  return String(process.env[name] || '').trim();
}

function now() {
  return Date.now();
}

function toUnixSeconds(ms) {
  return Math.floor(ms / 1000);
}

function uuid() {
  return crypto.randomUUID();
}

function cors(res, req) {
  const origin = String((req && req.get && req.get('origin')) || '');
  const allowed = new Set([
    'https://resumora.net',
    'https://www.resumora.net',
    'https://client-resumora-live.web.app',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);
  res.set('Access-Control-Allow-Origin', allowed.has(origin) ? origin : 'https://resumora.net');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, DELETE');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.set('Vary', 'Origin');
}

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

function isVideoUrl(url) {
  return /\.(mp4|mov|webm|m4v)(\?.*)?$/i.test(String(url || ''));
}

/** Normalize content to { en, fr, es }. A plain string is treated as English. */
function normalizeContent(content) {
  if (typeof content === 'string') return { en: String(content).trim(), fr: '', es: '' };
  const c = content || {};
  return {
    en: String(c.en || '').trim(),
    fr: String(c.fr || '').trim(),
    es: String(c.es || '').trim(),
  };
}

/** Facebook multi_language_data from { en, fr, es }. */
function facebookMultiLanguage(content) {
  const data = [];
  if (content.en) data.push({ language: 'en', message: content.en });
  if (content.fr) data.push({ language: 'fr', message: content.fr });
  if (content.es) data.push({ language: 'es', message: content.es });
  return data;
}

/** Instagram has no native multi-language → combine into one formatted block. */
function instagramCaption(content) {
  return [content.en, content.fr, content.es].filter(Boolean).join('\n\n');
}

// ---------------------------------------------------------------- Facebook
async function scheduleFacebookPost(postData) {
  const token = env('FACEBOOK_PAGE_ACCESS_TOKEN');
  const pageId = String(postData.facebook_page_id || env('FACEBOOK_PAGE_ID') || '').trim();
  if (!token || !pageId) throw new Error('Facebook Page credentials are not configured');

  const scheduledMs = new Date(postData.scheduled_time).getTime();
  if (!Number.isFinite(scheduledMs)) throw new Error('Invalid scheduled_time');

  const diffMs = scheduledMs - now();
  if (diffMs < FB_MIN_ADVANCE_MS || diffMs > FB_MAX_ADVANCE_MS) {
    return null; // outside native window → defer to cron
  }

  const content = normalizeContent(postData.content);
  const body = {
    message: content.en || content.fr || content.es,
    published: false,
    scheduled_publish_time: toUnixSeconds(scheduledMs),
    access_token: token,
  };
  const ml = facebookMultiLanguage(content);
  if (ml.length > 1) body.multi_language_data = ml;
  if (postData.media_url) body.link = String(postData.media_url);

  const res = await fetch(`${GRAPH}/${pageId}/feed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(`Facebook ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  }
  return { id: data.id };
}

async function publishFacebookPost(postData) {
  const token = env('FACEBOOK_PAGE_ACCESS_TOKEN');
  const pageId = String(postData.facebook_page_id || env('FACEBOOK_PAGE_ID') || '').trim();
  if (!token || !pageId) throw new Error('Facebook Page credentials are not configured');

  const content = normalizeContent(postData.content);
  const body = {
    message: content.en || content.fr || content.es,
    published: true,
    access_token: token,
  };
  const ml = facebookMultiLanguage(content);
  if (ml.length > 1) body.multi_language_data = ml;
  if (postData.media_url) body.link = String(postData.media_url);

  const res = await fetch(`${GRAPH}/${pageId}/feed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(`Facebook ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  }
  return { id: data.id };
}

// ---------------------------------------------------------------- Instagram
async function publishInstagramPost(postData) {
  const token = env('INSTAGRAM_ACCESS_TOKEN');
  const igUserId = String(
    postData.instagram_business_id || env('INSTAGRAM_BUSINESS_ID') || ''
  ).trim();
  if (!token || !igUserId) throw new Error('Instagram credentials are not configured');
  if (!postData.media_url) throw new Error('Instagram posts require a media_url');

  const content = normalizeContent(postData.content);
  const caption = instagramCaption(content);

  // Step A — create media container.
  const media = isVideoUrl(postData.media_url)
    ? { media_type: 'VIDEO', video_url: postData.media_url }
    : { media_type: 'IMAGE', image_url: postData.media_url };
  const createRes = await fetch(`${GRAPH}/${igUserId}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...media, caption, access_token: token }),
  });
  const createData = await createRes.json().catch(() => ({}));
  if (!createRes.ok || createData.error || !createData.id) {
    throw new Error(
      `Instagram create ${createRes.status}: ${JSON.stringify(createData).slice(0, 300)}`
    );
  }
  const creationId = createData.id;

  // Step B — publish the container.
  const publishRes = await fetch(`${GRAPH}/${igUserId}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ creation_id: creationId, access_token: token }),
  });
  const publishData = await publishRes.json().catch(() => ({}));
  if (!publishRes.ok || publishData.error) {
    throw new Error(
      `Instagram publish ${publishRes.status}: ${JSON.stringify(publishData).slice(0, 300)}`
    );
  }
  const mediaId = publishData.id || creationId;
  return { id: mediaId, url: `https://www.instagram.com/p/${mediaId}/` };
}

// ---------------------------------------------------------------- shared
function serializePost(doc) {
  const d = doc.data() || {};
  return {
    id: doc.id,
    platform: d.platform,
    content:
      typeof d.content === 'string'
        ? { en: d.content, fr: '', es: '' }
        : d.content || { en: '', fr: '', es: '' },
    media_url: d.media_url || null,
    scheduled_time: d.scheduled_time ? d.scheduled_time.toDate().toISOString() : null,
    status: d.status,
    facebook_page_id: d.facebook_page_id || '',
    instagram_business_id: d.instagram_business_id || '',
    publishedAt: d.publishedAt ? d.publishedAt.toDate().toISOString() : null,
    publishResult: d.publishResult || null,
    error: d.error || null,
  };
}

// ---------------------------------------------------------------- route: schedule
exports.schedulePost = onRequest(
  { region: 'us-central1', cors: false, timeoutSeconds: 60, memory: '256MiB' },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    try {
      const decoded = await verifyIdToken(req);
      if (!decoded) return res.status(401).json({ error: 'Authentication required' });

      const body = parseBody(req);
      const platform = String(body.platform || '').trim();
      const content = normalizeContent(body.content);
      const scheduledTime = new Date(body.scheduled_time || body.scheduledTime || '');
      const mediaUrl = body.media_url || body.mediaUrl || null;

      if (!PLATFORMS.has(platform))
        return res.status(400).json({ error: 'platform must be facebook or instagram' });
      if (!content.en && !content.fr && !content.es)
        return res.status(400).json({ error: 'content is required' });
      if (!Number.isFinite(scheduledTime.getTime()))
        return res.status(400).json({ error: 'scheduled_time is required' });
      if (platform === 'instagram' && !mediaUrl) {
        return res.status(400).json({ error: 'media_url is required for Instagram' });
      }

      const postData = {
        platform,
        content,
        media_url: mediaUrl,
        scheduled_time: scheduledTime,
        facebook_page_id: String(body.facebook_page_id || env('FACEBOOK_PAGE_ID') || '').trim(),
        instagram_business_id: String(
          body.instagram_business_id || env('INSTAGRAM_BUSINESS_ID') || ''
        ).trim(),
      };

      let nativeId = null;
      let nativeError = null;
      if (platform === 'facebook') {
        try {
          const r = await scheduleFacebookPost(postData);
          nativeId = r && r.id ? r.id : null;
        } catch (err) {
          nativeError = err.message;
        }
      }

      const doc = {
        platform,
        content,
        media_url: mediaUrl,
        scheduled_time: Timestamp.fromDate(scheduledTime),
        status: 'pending',
        facebook_page_id: postData.facebook_page_id,
        instagram_business_id: postData.instagram_business_id,
        userId: decoded.uid,
        createdAt: Timestamp.fromDate(new Date()),
        publishedAt: null,
        publishResult: nativeId ? { id: nativeId, scheduled: true } : null,
        error: nativeError || null,
      };

      const ref = await db.collection(COLLECTION).add(doc);
      res.status(200).json({
        ok: true,
        id: ref.id,
        platform,
        status: 'pending',
        nativeScheduled: Boolean(nativeId),
        ...(nativeId ? { nativePostId: nativeId } : {}),
        ...(nativeError ? { warning: nativeError } : {}),
      });
    } catch (err) {
      res.status(500).json({ error: err && err.message ? err.message : 'Schedule failed' });
    }
  }
);

// ---------------------------------------------------------------- route: list
exports.listScheduledPosts = onRequest(
  { region: 'us-central1', cors: false, timeoutSeconds: 30, memory: '256MiB' },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
    try {
      const decoded = await verifyIdToken(req);
      if (!decoded) return res.status(401).json({ error: 'Authentication required' });
      const snap = await db
        .collection(COLLECTION)
        .orderBy('scheduled_time', 'desc')
        .limit(200)
        .get();
      res.status(200).json({ posts: snap.docs.map(serializePost) });
    } catch (err) {
      res.status(500).json({ error: err && err.message ? err.message : 'List failed' });
    }
  }
);

// ---------------------------------------------------------------- route: cancel
exports.cancelScheduledPost = onRequest(
  { region: 'us-central1', cors: false, timeoutSeconds: 30, memory: '256MiB' },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    try {
      const decoded = await verifyIdToken(req);
      if (!decoded) return res.status(401).json({ error: 'Authentication required' });
      const id = String((parseBody(req).id || '').trim());
      if (!id) return res.status(400).json({ error: 'id is required' });

      const ref = db.collection(COLLECTION).doc(id);
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ error: 'Post not found' });

      const d = snap.data() || {};
      const scheduledId = d.publishResult && d.publishResult.id;
      if (d.platform === 'facebook' && scheduledId && d.status === 'pending') {
        const token = env('FACEBOOK_PAGE_ACCESS_TOKEN');
        try {
          await fetch(`${GRAPH}/${scheduledId}`, {
            method: 'DELETE',
            body: `access_token=${encodeURIComponent(token)}`,
          });
        } catch {
          /* best-effort */
        }
      }
      await ref.delete();
      res.status(200).json({ ok: true, id });
    } catch (err) {
      res.status(500).json({ error: err && err.message ? err.message : 'Cancel failed' });
    }
  }
);

// ---------------------------------------------------------------- route: translate
async function translateWithGemini(text, target) {
  const key = env('GEMINI_API_KEY');
  if (!key) throw new Error('Gemini API key not configured');
  const langName = target === 'fr' ? 'French' : 'Spanish';
  const res = await fetch(`${GEMINI}?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: `Translate the following marketing caption to ${langName}. Return ONLY the translation, no quotation marks or extra text:\n\n${text}`,
            },
          ],
        },
      ],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
  return String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
}

exports.translateCaptions = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 60,
    memory: '256MiB',
    secrets: [geminiApiKey],
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    try {
      const decoded = await verifyIdToken(req);
      if (!decoded) return res.status(401).json({ error: 'Authentication required' });
      const text = String(parseBody(req).text || '').trim();
      if (!text) return res.status(400).json({ error: 'text is required' });
      const [fr, es] = await Promise.all([
        translateWithGemini(text, 'fr'),
        translateWithGemini(text, 'es'),
      ]);
      res.status(200).json({ en: text, fr, es });
    } catch (err) {
      res.status(500).json({ error: err && err.message ? err.message : 'Translation failed' });
    }
  }
);

// ---------------------------------------------------------------- cron: due posts
exports.publishDueScheduledPosts = onSchedule(
  {
    schedule: '* * * * *',
    timeZone: 'UTC',
    region: 'us-central1',
    timeoutSeconds: 300,
    memory: '256MiB',
  },
  async () => {
    const due = Timestamp.fromDate(new Date(now()));
    const snap = await db
      .collection(COLLECTION)
      .where('status', '==', 'pending')
      .where('scheduled_time', '<=', due)
      .limit(50)
      .get();

    let published = 0;
    let failed = 0;
    for (const doc of snap.docs) {
      const d = doc.data() || {};
      try {
        let result;
        if (d.platform === 'instagram') result = await publishInstagramPost(d);
        else if (d.platform === 'facebook') result = await publishFacebookPost(d);
        else continue;
        await doc.ref.update({
          status: 'published',
          publishedAt: Timestamp.fromDate(new Date()),
          publishResult: result,
          error: null,
        });
        published += 1;
      } catch (err) {
        await doc.ref.update({
          status: 'failed',
          error: String(err && err.message ? err.message : err).slice(0, 500),
        });
        failed += 1;
      }
    }

    console.log(JSON.stringify({ scope: 'publishDueScheduledPosts', published, failed }));
  }
);

module.exports.STATUSES = [...STATUSES];
module.exports.PLATFORMS = [...PLATFORMS];
module.exports.scheduleFacebookPost = scheduleFacebookPost;
module.exports.publishInstagramPost = publishInstagramPost;

/**
 * scheduledMarketingBlast — weekly omnichannel marketing cron ("set and forget").
 *
 * Fires every Sunday 09:00 America/New_York. Publishes generic Resumora marketing
 * posts in EN/FR/ES to Facebook, Instagram, and LinkedIn. Each channel/language
 * failure is logged and skipped — never throws, so one blocked channel cannot
 * halt the rest.
 *
 * Localization: posts ship with curated EN/FR/ES copy. A free-tier Gemini
 * translator (gemini-3.5-flash-lite, same model as the scheduler) can re-translate
 * a new English source; if Gemini is unavailable/quota-limited it falls back to
 * the curated translations. No paid AI or paid platforms are used.
 *
 * Credentials (Secret Manager / process.env):
 *   FACEBOOK_PAGE_ACCESS_TOKEN, FACEBOOK_PAGE_ID
 *   INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_BUSINESS_ID   (blocked until token has ig scopes)
 *   LINKEDIN_ACCESS_TOKEN, LINKEDIN_ORG_ID          (blocked until token provided)
 *   GEMINI_API_KEY                                  (free-tier, optional)
 */
'use strict';

const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret } = require('firebase-functions/params');

const facebookPageAccessToken = defineSecret('FACEBOOK_PAGE_ACCESS_TOKEN');
const geminiApiKey = defineSecret('GEMINI_API_KEY');

const BRAND_URL = 'https://resumora.net';
const GEMINI =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';

function env(name) {
  return String(process.env[name] || '').trim();
}

function log(channel, ok, detail) {
  const line = JSON.stringify({ scope: 'scheduledMarketingBlast', channel, ok, detail });
  if (ok) console.info(line);
  else console.error(line);
}

// Curated generic marketing posts (EN/FR/ES). Free, no AI required.
const POSTS = [
  {
    en:
      'Build a resume that gets you hired. ATS-optimized CVs, cover letters, and interview training — in EN, FR, and ES. ' +
      BRAND_URL,
    fr:
      'Créez un CV qui vous fait embaucher. CV optimisés ATS, lettres et préparation aux entretiens — en EN, FR et ES. ' +
      BRAND_URL,
    es:
      'Crea un currículum que te consiga empleo. CV optimizados ATS, cartas y preparación de entrevistas — en EN, FR y ES. ' +
      BRAND_URL,
  },
  {
    en: 'LET US GET YOU HIRED. Your next chapter starts here — discover Resumora. ' + BRAND_URL,
    fr:
      'LAISSEZ-NOUS VOUS TROUVER UN EMPLOI. Votre prochain chapitre commence ici — découvrez Resumora. ' +
      BRAND_URL,
    es:
      'DEJA QUE TE CONSIGAMOS UN EMPLEO. Tu próximo capítulo empieza aquí — descubre Resumora. ' +
      BRAND_URL,
  },
  {
    en:
      'Your resume and your interview are one system. Resumora fixes both — one-time payment, no subscription. ' +
      BRAND_URL,
    fr:
      'Votre CV et votre entretien forment un seul système. Resumora corrige les deux — paiement unique, sans abonnement. ' +
      BRAND_URL,
    es:
      'Tu CV y tu entrevista son un solo sistema. Resumora corrige ambos — pago único, sin suscripción. ' +
      BRAND_URL,
  },
];

/** Free-tier Gemini translation (EN -> FR/ES). Returns '' on any failure. */
async function geminiTranslate(text, target) {
  const key = env('GEMINI_API_KEY');
  if (!key) return '';
  const lang = target === 'fr' ? 'French' : 'Spanish';
  try {
    const res = await fetch(`${GEMINI}?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `Translate this marketing post to ${lang}. Return only the translation:\n\n${text}`,
              },
            ],
          },
        ],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return '';
    return String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
  } catch {
    return '';
  }
}

async function postFacebook(text) {
  const token = env('FACEBOOK_PAGE_ACCESS_TOKEN');
  const pageId = env('FACEBOOK_PAGE_ID');
  if (!token || !pageId) return null;
  const res = await fetch(`https://graph.facebook.com/v21.0/${pageId}/feed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: text, access_token: token }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Facebook ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
  return data.id || null;
}

// Instagram has no text-only posts; a media URL is required. Skipped until the
// Instagram token (with instagram_basic + instagram_content_publish) is wired.
async function postInstagram(text) {
  const token = env('INSTAGRAM_ACCESS_TOKEN');
  const igId = env('INSTAGRAM_BUSINESS_ID');
  if (!token || !igId) return null; // blocked — no token yet
  const mediaUrl = env('INSTAGRAM_MEDIA_URL');
  if (!mediaUrl) return null; // needs an image/video URL
  const createRes = await fetch(`https://graph.facebook.com/v21.0/${igId}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image_url: mediaUrl, caption: text, access_token: token }),
  });
  const createData = await createRes.json().catch(() => ({}));
  if (!createRes.ok || !createData.id) {
    throw new Error(
      `Instagram create ${createRes.status}: ${JSON.stringify(createData).slice(0, 200)}`
    );
  }
  const pubRes = await fetch(`https://graph.facebook.com/v21.0/${igId}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ creation_id: createData.id, access_token: token }),
  });
  const pubData = await pubRes.json().catch(() => ({}));
  if (!pubRes.ok)
    throw new Error(`Instagram publish ${pubRes.status}: ${JSON.stringify(pubData).slice(0, 200)}`);
  return pubData.id || createData.id;
}

async function postLinkedIn(text) {
  const token = env('LINKEDIN_ACCESS_TOKEN');
  const orgId = env('LINKEDIN_ORG_ID');
  if (!token || !orgId) return null;
  const res = await fetch('https://api.linkedin.com/rest/posts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': '202401',
    },
    body: JSON.stringify({
      author: `urn:li:organization:${orgId}`,
      commentary: text,
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`LinkedIn ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
  return data.id || null;
}

exports.scheduledMarketingBlast = onSchedule(
  {
    schedule: '0 9 * * 0',
    timeZone: 'America/New_York',
    timeoutSeconds: 300,
    memory: '256MiB',
    region: 'us-central1',
    secrets: [facebookPageAccessToken, geminiApiKey],
  },
  async (event) => {
    const LANGS = ['en', 'fr', 'es'];
    const CHANNELS = [
      ['facebook', postFacebook],
      ['instagram', postInstagram],
      ['linkedin', postLinkedIn],
    ];

    // Rotate the post by week number so each run publishes a different message.
    const week = Math.floor(Date.now() / (7 * 24 * 60 * 60 * 1000));
    const post = POSTS[week % POSTS.length];

    const results = {};
    for (const [channel, fn] of CHANNELS) {
      for (const lang of LANGS) {
        const key = `${channel}_${lang}`;
        try {
          const id = await fn(post[lang]);
          results[key] = id ? { ok: true, id } : { ok: false, reason: 'unconfigured' };
          log(key, Boolean(id), id || 'skipped');
        } catch (err) {
          results[key] = { ok: false, error: err.message };
          log(key, false, err.message);
        }
      }
    }
    console.info(
      '[scheduledMarketingBlast] complete',
      JSON.stringify({ jobName: event.jobName, scheduleTime: event.scheduleTime, week, results })
    );
  }
);

module.exports.translateWithGemini = geminiTranslate;

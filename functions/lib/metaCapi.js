/**
 * Meta Conversions API (CAPI) Purchase forwarder — authorized + consent-aware.
 * Only sends confirmed Stripe purchases with explicit marketing consent, uses
 * the Stripe Checkout Session ID as event_id (matching browser Pixel dedupe),
 * is idempotent per session, and never sends PII or logs tokens. Disabled when
 * META_CAPI_TOKEN/META_PIXEL_ID are absent (current live state).
 */
'use strict';

const DEFAULT_CAPI_VERSION = 'v27.0';

function getMetaCapiConfig(env = process.env) {
  const token = String(env.META_CAPI_TOKEN || '').trim();
  // Meta Events Manager "Dataset" is the same destination ID historically
  // called Pixel ID. Support either env name without duplicating datasets.
  const datasetId = String(
    env.META_DATASET_ID || env.META_PIXEL_ID || env.VITE_META_PIXEL_ID || ''
  ).trim();
  const version = /^v\d+\.\d+$/.test(String(env.META_GRAPH_API_VERSION || '').trim())
    ? String(env.META_GRAPH_API_VERSION).trim()
    : DEFAULT_CAPI_VERSION;
  return {
    configured: Boolean(token && /^\d{10,20}$/.test(datasetId)),
    token,
    pixelId: datasetId,
    datasetId,
    version,
    testEventCode: String(env.META_CAPI_TEST_EVENT_CODE || '').trim(),
  };
}

function sanitizeError(err) {
  return String(err && err.message ? err.message : err || 'unknown')
    .replace(/(access_token|token|client_secret)\s*[=:]\s*\S+/gi, '$1=***')
    .slice(0, 240);
}

function hasMarketingConsent(doc) {
  if (!doc || typeof doc !== 'object') return false;
  if (
    doc.marketingConsent === true ||
    doc.marketingConsent === 'true' ||
    doc.marketingConsent === '1'
  ) {
    return true;
  }
  if (doc.consentMarketing === true) return true;
  if (doc.adConsent === true) return true;
  if (doc.attribution && typeof doc.attribution === 'object') {
    const v = String(doc.attribution.marketing_consent || '').toLowerCase();
    if (v === '1' || v === 'true') return true;
  }
  if (doc.consent && typeof doc.consent === 'object') {
    return doc.consent.marketing === true || doc.consent.ads === true;
  }
  return false;
}

function isConfirmedPaidDoc(doc) {
  if (!doc || typeof doc !== 'object') return false;
  const status = String(doc.paymentStatus || doc.payment_status || '').toLowerCase();
  return ['paid', 'no_payment_required', 'complete', 'succeeded'].includes(status);
}

function buildMetaCapiPurchasePayload({
  sessionId,
  amount,
  currency = 'USD',
  eventTimeMs = Date.now(),
  consentGranted = false,
  sourceUrl = '',
} = {}) {
  const id = String(sessionId || '').trim();
  const value = Number(amount);
  if (!consentGranted || !id || !Number.isFinite(value) || value <= 0) return null;
  const time = Number.isFinite(Number(eventTimeMs))
    ? Math.floor(Number(eventTimeMs) / 1000)
    : Math.floor(Date.now() / 1000);
  const url =
    sourceUrl || `https://resumora.net/checkout-success?session_id=${encodeURIComponent(id)}`;
  return {
    data: [
      {
        event_name: 'Purchase',
        event_time: time,
        event_id: id,
        action_source: 'website',
        event_source_url: url,
        custom_data: {
          currency: String(currency || 'USD').toUpperCase(),
          value: Math.round((value + Number.EPSILON) * 100) / 100,
        },
      },
    ],
  };
}

async function forwardVerifiedPurchaseToMetaCapi({
  db,
  sessionId,
  env = process.env,
  nowMs = Date.now(),
  fetchImpl = fetch,
} = {}) {
  let config = getMetaCapiConfig(env);
  // Fallback to the Firestore-reconciled website dataset ID when only the
  // CAPI token is present in Secret Manager. Never uses a browser Pixel ID
  // from an unrelated account.
  if (db && config.token && !config.configured) {
    try {
      const accSnap = await db.collection('ads_guardrails').doc('meta_ads_accounting').get();
      const acc = accSnap && accSnap.exists ? accSnap.data() || {} : {};
      const fallbackId = String(acc.datasetId || acc.pixelId || '').trim();
      if (/^\d{10,20}$/.test(fallbackId)) {
        config = {
          ...config,
          pixelId: fallbackId,
          datasetId: fallbackId,
          configured: true,
        };
      }
    } catch {
      /* fallback optional */
    }
  }
  const base = {
    platform: 'meta_capi',
    eventName: 'Purchase',
    configured: config.configured,
    sent: false,
    skipped: null,
  };
  if (!config.configured) {
    return { ...base, ok: false, skipped: 'meta_capi_not_configured' };
  }
  if (!db || !sessionId) return { ...base, ok: false, skipped: 'session_required' };
  try {
    const sessionSnap = await db.collection('revenue_ledger').doc(String(sessionId)).get();
    const doc = sessionSnap.exists ? sessionSnap.data() || {} : null;
    if (!doc) return { ...base, ok: false, skipped: 'revenue_ledger_missing' };
    if (!isConfirmedPaidDoc(doc)) {
      return { ...base, ok: false, skipped: 'purchase_not_confirmed_paid' };
    }
    if (!hasMarketingConsent(doc)) {
      return { ...base, ok: false, skipped: 'marketing_consent_missing' };
    }
    const markerRef = db.collection('meta_capi_events').doc(String(sessionId));
    const markerSnap = await markerRef.get();
    if (markerSnap.exists && markerSnap.data() && markerSnap.data().sent === true) {
      return { ...base, ok: true, skipped: 'duplicate_event_id_prevented' };
    }
    const payload = buildMetaCapiPurchasePayload({
      sessionId: doc.sessionId || sessionId,
      amount: doc.grossUsd,
      currency: doc.currency || 'USD',
      eventTimeMs: nowMs,
      consentGranted: true,
      sourceUrl: doc.sourceUrl || '',
    });
    if (!payload) return { ...base, ok: false, skipped: 'invalid_payload' };
    if (config.testEventCode) payload.test_event_code = config.testEventCode;
    const destinationId = config.datasetId || config.pixelId;
    const url = new URL(`https://graph.facebook.com/${config.version}/${destinationId}/events`);
    const body = new URLSearchParams({
      data: JSON.stringify(payload.data),
      access_token: config.token,
    });
    if (config.testEventCode) body.set('test_event_code', config.testEventCode);
    const res = await fetchImpl(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      throw new Error(`Meta CAPI failed: ${String(msg).slice(0, 200)}`);
    }
    await markerRef.set(
      {
        sent: true,
        sessionId: String(sessionId),
        eventName: 'Purchase',
        eventId: String(sessionId),
        sentAtIso: new Date(nowMs).toISOString(),
        responseEventsReceived: Number(data.events_received) || null,
      },
      { merge: true }
    );
    return {
      ...base,
      ok: true,
      sent: true,
      skipped: null,
      eventsReceived: Number(data.events_received) || null,
    };
  } catch (err) {
    const sanitized = sanitizeError(err)
      .split(String(config.token || '__no_token__'))
      .join('***');
    return { ...base, ok: false, skipped: 'error', error: sanitized };
  }
}

module.exports = {
  DEFAULT_CAPI_VERSION,
  getMetaCapiConfig,
  hasMarketingConsent,
  buildMetaCapiPurchasePayload,
  forwardVerifiedPurchaseToMetaCapi,
};

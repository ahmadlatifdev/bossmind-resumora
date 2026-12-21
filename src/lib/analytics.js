/**
 * GA4 helpers via the gtag snippet in index.html / MPA HTML.
 * Optional VITE_GA_MEASUREMENT_ID reinforces config when present (public G- ID only).
 * No-ops when gtag is unavailable (SSR, blockers, tests).
 * Never send secrets, full emails, or payment IDs to analytics.
 */

import { hasCookieConsent } from './consent.js';

function getGtag() {
  if (typeof window === 'undefined') return null;
  return typeof window.gtag === 'function' ? window.gtag : null;
}

let measurementConfigured = false;
let metaPixelLoaded = false;
let linkedinInsightLoaded = false;

/**
 * Load the LinkedIn Insight Tag ONLY after cookie consent and only when a valid
 * public Partner ID (`VITE_LINKEDIN_PARTNER_ID`) is configured. No-op without
 * consent or ID.
 */
export function ensureLinkedInInsightLoaded() {
  if (typeof window === 'undefined') return false;
  if (!hasCookieConsent()) return false;
  if (typeof window.lintrk === 'function') return true;
  if (linkedinInsightLoaded) return false;
  const partnerId = String(import.meta.env.VITE_LINKEDIN_PARTNER_ID || '').trim();
  if (!/^\d{4,12}$/.test(partnerId)) return false;
  try {
    const w = window;
    w._linkedin_partner_id = partnerId;
    w._linkedin_data_partner_ids = w._linkedin_data_partner_ids || [];
    if (!w._linkedin_data_partner_ids.includes(partnerId)) {
      w._linkedin_data_partner_ids.push(partnerId);
    }
    w.lintrk = function (a, b) {
      w.lintrk.q.push([a, b]);
    };
    w.lintrk.q = [];
    const s = document.createElement('script');
    s.type = 'text/javascript';
    s.async = true;
    s.src = 'https://snap.licdn.com/li.lms-analytics/insight.min.js';
    const first = document.getElementsByTagName('script')[0];
    if (first && first.parentNode) first.parentNode.insertBefore(s, first);
    else document.head.appendChild(s);
    linkedinInsightLoaded = true;
    return true;
  } catch {
    return false;
  }
}

/**
 * Load the Meta Pixel base code ONLY after cookie consent and only when a valid
 * public Pixel ID (`VITE_META_PIXEL_ID`) is configured. Server-side CAPI token
 * (`META_CAPI_TOKEN`) is never exposed here. No-op when consent is missing or
 * the ID is unset.
 */
export function ensureMetaPixelLoaded() {
  if (typeof window === 'undefined') return false;
  if (!hasCookieConsent()) return false;
  if (typeof window.fbq === 'function') return true;
  if (metaPixelLoaded) return false;
  const pixelId = String(import.meta.env.VITE_META_PIXEL_ID || '').trim();
  if (!/^\d{10,20}$/.test(pixelId)) return false;
  try {
    const f = window;
    const n = function (...args) {
      if (n.callMethod) n.callMethod.apply(n, args);
      else n.queue.push(args);
    };
    if (!f.fbq) f.fbq = n;
    f._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = '2.0';
    n.queue = [];
    const t = document.createElement('script');
    t.async = true;
    t.src = 'https://connect.facebook.net/en_US/fbevents.js';
    const s = document.getElementsByTagName('script')[0];
    if (s && s.parentNode) s.parentNode.insertBefore(t, s);
    else document.head.appendChild(t);
    window.fbq('init', pixelId);
    window.fbq('track', 'PageView');
    metaPixelLoaded = true;
    return true;
  } catch {
    return false;
  }
}

let gtagLoaded = false;

/**
 * Load gtag.js ONLY after cookie consent and only when a valid public GA4
 * measurement ID (`VITE_GA_MEASUREMENT_ID`) is configured. Replaces the
 * commented-out snippet in index.html; no-op without consent or ID.
 */
export function ensureGtagLoaded() {
  if (typeof window === 'undefined') return false;
  if (!hasCookieConsent()) return false;
  if (typeof window.gtag === 'function') return true;
  if (gtagLoaded) return false;
  const mid = String(import.meta.env.VITE_GA_MEASUREMENT_ID || '').trim();
  if (!/^G-[A-Z0-9]+$/i.test(mid)) return false;
  try {
    const w = window;
    w.dataLayer = w.dataLayer || [];
    w.gtag = function () {
      w.dataLayer.push(arguments);
    };
    w.gtag('js', new Date());
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(mid)}`;
    document.head.appendChild(s);
    gtagLoaded = true;
    return true;
  } catch {
    return false;
  }
}

/** Configure GA4 (+ optional Google Ads ID) once gtag is available. */
export function ensureGaConfigured() {
  if (measurementConfigured || typeof window === 'undefined') return;
  const gtag = getGtag();
  if (!gtag) return;
  const mid = String(import.meta.env.VITE_GA_MEASUREMENT_ID || '').trim();
  if (/^G-[A-Z0-9]+$/i.test(mid)) {
    gtag('config', mid, {
      cookie_domain: 'resumora.net',
      linker: { domains: ['resumora.net', 'www.resumora.net'] },
    });
  }
  const adsId = String(import.meta.env.VITE_GOOGLE_ADS_ID || '').trim();
  if (/^AW-[A-Z0-9]+$/i.test(adsId)) {
    gtag('config', adsId);
  }
  measurementConfigured = true;
}

/**
 * @param {string} [pagePath]
 */
export function trackPageView(pagePath) {
  if (!hasCookieConsent()) return;
  ensureGtagLoaded();
  ensureGaConfigured();
  ensureMetaPixelLoaded();
  ensureLinkedInInsightLoaded();
  const gtag = getGtag();
  if (!gtag) return;
  const path =
    pagePath ||
    (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/');
  gtag('event', 'page_view', {
    page_path: path,
    page_location: typeof window !== 'undefined' ? window.location.href : undefined,
    page_title: typeof document !== 'undefined' ? document.title : undefined,
  });
}

/**
 * Pricing card / plan selection (GA4 select_item).
 * @param {{ itemId: string, itemName: string, priceLabel?: string, index?: number }} payload
 */
export function trackSelectItem(payload) {
  if (!hasCookieConsent()) return;
  ensureGtagLoaded();
  ensureGaConfigured();
  const gtag = getGtag();
  if (!gtag) return;
  gtag('event', 'select_item', {
    item_list_id: 'resumora_plans',
    item_list_name: 'Resumora plans',
    items: [
      {
        item_id: String(payload.itemId || ''),
        item_name: String(payload.itemName || payload.itemId || ''),
        index: Number(payload.index) || 0,
        // Display label only (e.g. $29) — never Stripe price_ secrets
        price: payload.priceLabel || undefined,
      },
    ],
  });
}

/**
 * Lead / chat engagement (GA4 generate_lead). Do not pass PII.
 * @param {{ method?: string, leadType?: string }} [payload]
 */
export function trackGenerateLead(payload = {}) {
  if (!hasCookieConsent()) return;
  ensureGtagLoaded();
  ensureGaConfigured();
  const gtag = getGtag();
  if (!gtag) return;
  gtag('event', 'generate_lead', {
    currency: 'USD',
    method: payload.method || 'client_chat',
    lead_type: payload.leadType || 'support_or_review',
  });
}

/**
 * @param {{ title?: string, src?: string, lang?: string }} [payload]
 */
export function trackVideoStart(payload = {}) {
  if (!hasCookieConsent()) return;
  ensureGtagLoaded();
  ensureGaConfigured();
  const gtag = getGtag();
  if (!gtag) return;
  gtag('event', 'video_start', {
    video_title: payload.title || '',
    video_url: payload.src || '',
    language: payload.lang || '',
  });
}

const PURCHASE_TRACKED_KEY = 'resumora_purchase_tracked_v1';

function readTrackedPurchases() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PURCHASE_TRACKED_KEY) || '[]';
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Fire a duplicate-safe, consent-gated purchase conversion for a VERIFIED paid
 * checkout session only. `transactionId` must be the real Stripe Checkout
 * Session ID (never a synthetic/visit ID); duplicate calls for the same ID are
 * ignored to prevent duplicate conversion reporting. No PII is sent.
 * @param {{ planLabel?: string, amountUsd?: number, currency?: string, transactionId?: string }} [payload]
 * @returns {boolean} true if fired, false if skipped (no consent / duplicate / missing ID)
 */
export function trackPurchase(payload = {}) {
  if (!hasCookieConsent()) return false;
  const transactionId = String(payload.transactionId || '')
    .trim()
    .slice(0, 200);
  if (!transactionId) return false;
  const tracked = readTrackedPurchases();
  if (tracked.includes(transactionId)) return false;
  try {
    window.localStorage.setItem(
      PURCHASE_TRACKED_KEY,
      JSON.stringify([...tracked.slice(-49), transactionId])
    );
  } catch {
    /* ignore storage failures */
  }

  ensureGtagLoaded();
  ensureGaConfigured();
  ensureMetaPixelLoaded();
  ensureLinkedInInsightLoaded();
  const currency = payload.currency || 'USD';
  const value = Number(payload.amountUsd) || 0;
  const gtag = getGtag();
  if (gtag) {
    gtag('event', 'purchase', {
      transaction_id: transactionId,
      currency,
      value,
      items: [
        {
          item_id: String(payload.planLabel || 'plan'),
          item_name: String(payload.planLabel || 'plan'),
        },
      ],
    });
    // Optional Google Ads conversion (AW-<id>/<label>) when configured.
    const adsId = String(import.meta.env.VITE_GOOGLE_ADS_ID || '').trim();
    const label = String(import.meta.env.VITE_GOOGLE_ADS_CONVERSION_LABEL || '').trim();
    if (/^AW-[A-Z0-9]+$/i.test(adsId) && label) {
      gtag('event', 'conversion', {
        send_to: `${adsId}/${label}`,
        transaction_id: transactionId,
        currency,
        value,
      });
    }
  }
  const fbq = typeof window !== 'undefined' ? window.fbq : null;
  if (typeof fbq === 'function') {
    fbq('track', 'Purchase', { currency, value }, { eventID: transactionId });
  }
  // Optional LinkedIn conversion event (Insight Tag conversion_id) when configured.
  const lintrk = typeof window !== 'undefined' ? window.lintrk : null;
  const linkedinConversionId = String(import.meta.env.VITE_LINKEDIN_CONVERSION_ID || '').trim();
  if (typeof lintrk === 'function' && /^\d{4,15}$/.test(linkedinConversionId)) {
    lintrk('track', { conversion_id: Number(linkedinConversionId) });
  }
  return true;
}

/**
 * Checkout initiation (consent-gated GA4 begin_checkout).
 * Fired when a signed-in user starts Stripe checkout; never counts as a purchase.
 * @param {{ planLabel?: string, value?: number, currency?: string }} [payload]
 */
export function trackBeginCheckout(payload = {}) {
  if (!hasCookieConsent()) return;
  ensureGtagLoaded();
  ensureGaConfigured();
  const gtag = getGtag();
  if (!gtag) return;
  const currency = payload.currency || 'USD';
  const value = Number(payload.value) || 0;
  gtag('event', 'begin_checkout', {
    currency,
    value,
    items: [
      {
        item_id: String(payload.planLabel || 'plan'),
        item_name: String(payload.planLabel || 'plan'),
      },
    ],
  });
  // Optional secondary Google Ads conversion for checkout initiation.
  const adsId = String(import.meta.env.VITE_GOOGLE_ADS_ID || '').trim();
  const checkoutLabel = String(
    import.meta.env.VITE_GOOGLE_ADS_CHECKOUT_CONVERSION_LABEL || ''
  ).trim();
  if (/^AW-[A-Z0-9]+$/i.test(adsId) && checkoutLabel) {
    gtag('event', 'conversion', {
      send_to: `${adsId}/${checkoutLabel}`,
      currency,
      value,
    });
  }
}

# Consent-Gated Ad Tracking Setup (Meta Pixel/CAPI + Google Ads)

All tracking must load **only after cookie consent** (`src/components/CookieConsent.tsx` /
`src/lib/consent.js` `hasCookieConsent()`), never block auth/Stripe, and never send PII.

## Current state (2026-12-19)

- **No credentials exist** — `META_PIXEL_ID`, `META_CAPI_TOKEN`, `META_ADS_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID`, `GOOGLE_ADS_*`, `GA4_MEASUREMENT_ID` are all empty in Secret Manager.
- GA4 `gtag` snippet is **commented out** in `index.html` (G-QW15ZT1VDX); `src/lib/analytics.js` events are all gated on `hasCookieConsent()`.
- `trackPurchase()` was added to `analytics.js` (consent-gated GA4 `purchase` + Meta `fbq('track','Purchase')`), no-op without tags/IDs.

## Meta Pixel + Conversions API

1. **Get IDs** (Meta Events Manager → Pixel) → store in Secret Manager:
   - `META_PIXEL_ID` (public numeric ID — OK in code)
   - `META_CAPI_TOKEN` (server token — keep server-only, never in client bundle)
2. **Pixel base code (consent-gated)** — load after consent, e.g. in the CookieConsent accept handler:
   ```js
   // after consent granted:
   !(function (f, b, e, v, n, t, s) {
     if (f.fbq) return;
     n = f.fbq = function () {
       n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
     };
     if (!f._fbq) f._fbq = n;
     n.push = n;
     n.loaded = !0;
     n.version = '2.0';
     n.queue = [];
     t = b.createElement(e);
     t.async = !0;
     t.src = v;
     s = b.getElementsByTagName(e)[0];
     s.parentNode.insertBefore(t, s);
   })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
   fbq('init', import.meta.env.VITE_META_PIXEL_ID);
   fbq('track', 'PageView');
   ```
3. **CAPI server-side**: forward the `Purchase` event from the Cloud Function/webhook
   (hashed email + event) to the Meta Graph API `/v16.0/<pixel>/events` using `META_CAPI_TOKEN`.
   Server-side only — never expose the token client-side.
4. Wire `trackPurchase()` on the checkout success page (see `src/lib/analytics.js`).

## Google Ads conversion tag

1. **Get the tag + conversion ID** (Google Ads → Goals → Conversions → Website purchase).
2. **Consent-gated gtag** — uncomment/load the `gtag.js` snippet in `index.html` only after consent,
   or load it from the CookieConsent accept handler with the Google Ads `aw-<id>` config:
   ```js
   gtag('config', 'AW-XXXXXXXXX'); // Google Ads
   gtag('config', 'G-XXXXXXXXXX'); // GA4 (if used)
   ```
3. Fire `gtag('event','purchase',{currency:'USD',value:...})` via `trackPurchase()` (already wired).

## Checklist before activating ads

- [ ] Meta Pixel ID added + Pixel base code consent-gated + `PageView`/`Purchase` firing.
- [ ] (Recommended) CAPI token + server-side Purchase forward configured.
- [ ] Google Ads conversion tag + purchase event firing (or GA4 import).
- [ ] Ad account billing added.
- [ ] Campaigns remain PAUSED until the above are verified, then flip Active.

## Where the code lives

- `src/components/CookieConsent.tsx` + `src/lib/consent.js` — consent gate (`hasCookieConsent`).
- `src/lib/analytics.js` — consent-gated `trackPageView`/`trackSelectItem`/`trackGenerateLead`/`trackVideoStart`/`trackPurchase`.
- `index.html` — (currently commented) `gtag` snippet.

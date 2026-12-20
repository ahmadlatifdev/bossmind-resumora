# Consent-Gated Ad Tracking Setup (Meta Pixel/CAPI + Google Ads/GA4)

All tracking loads **only after cookie consent** (`src/components/CookieConsent.tsx` →
`src/lib/consent.js` `hasCookieConsent()`), never blocks auth/Stripe, and never sends PII.
No-ops safely while IDs/tokens are empty (current state).

## Current state (2026-12-20)

- **No real tracking IDs/tokens exist** — `VITE_META_PIXEL_ID`, `VITE_GA_MEASUREMENT_ID`,
  `VITE_GOOGLE_ADS_ID`, `VITE_GOOGLE_ADS_CONVERSION_LABEL`, `META_CAPI_TOKEN`,
  `META_ADS_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID`, `GOOGLE_ADS_*` are unset/empty.
- **Consent-gated loaders now exist in code** (`src/lib/analytics.js`):
  - `ensureMetaPixelLoaded()` — injects `fbevents.js`, `fbq('init', VITE_META_PIXEL_ID)` +
    `PageView` only after consent + valid numeric Pixel ID.
  - `ensureGtagLoaded()` — injects `gtag.js` only after consent + valid `G-...` ID (replaces the
    commented-out snippet in `index.html`); `ensureGaConfigured()` configures GA4 and optional
    `AW-...` Google Ads ID.
  - `trackPurchase()` — consent-gated GA4 `purchase`, Meta `fbq('track','Purchase')`, and
    optional Google Ads `conversion` (`AW-<id>/<label>`), fired from checkout success.
  - `CookieConsent.tsx` accept → `trackPageView()` → loaders; `App.tsx` also calls
    `ensureMetaPixelLoaded()` on mount when consent was already saved.
- **Server-side Meta CAPI forwarder is NOT wired yet** (no `META_CAPI_TOKEN`). Add it in
  `functions/lib/stripeEventProcessor.js` (`handleCheckoutSessionCompleted`, after the paid
  check) once the token + hashed-email consent approach is approved — never expose the token
  client-side.

## Exact environment variables

### Public, build-time (Vite — inlined into the frontend bundle, no secrets)

| Variable                           | Example / format  | Where to add real value                                          |
| ---------------------------------- | ----------------- | ---------------------------------------------------------------- |
| `VITE_META_PIXEL_ID`               | `123456789012345` | GitHub repo **Secrets** (`gh secret set VITE_META_PIXEL_ID`)     |
| `VITE_GA_MEASUREMENT_ID`           | `G-XXXXXXXXXX`    | GitHub repo **Secrets** (`gh secret set VITE_GA_MEASUREMENT_ID`) |
| `VITE_GOOGLE_ADS_ID`               | `AW-123456789`    | GitHub repo **Secrets**                                          |
| `VITE_GOOGLE_ADS_CONVERSION_LABEL` | `AbCdEfGhIjKlMn`  | GitHub repo **Secrets**                                          |

`deploy-prod.yml` passes these four secrets into `npm run build`; for local testing copy them
into `.env.local`. Vite inlines them at build time — a rebuild/redeploy is required after change.

### Server-only secrets (Google Secret Manager, project `resumora-live`)

| Secret                                                                           | Purpose                                                        |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `META_CAPI_TOKEN`                                                                | Conversions API token (future server-side Purchase forwarder). |
| `META_ADS_ACCESS_TOKEN`                                                          | Meta Marketing API (future budget/pause automation).           |
| `META_AD_ACCOUNT_ID`                                                             | Meta ad account `act_...` (future budget/pause automation).    |
| `GOOGLE_ADS_DEVELOPER_TOKEN`                                                     | Google Ads API access.                                         |
| `GOOGLE_ADS_CLIENT_ID` / `GOOGLE_ADS_CLIENT_SECRET` / `GOOGLE_ADS_REFRESH_TOKEN` | Google Ads OAuth.                                              |
| `GOOGLE_ADS_CUSTOMER_ID` / `GOOGLE_ADS_LOGIN_CUSTOMER_ID`                        | Google Ads account IDs.                                        |

Never put these in `VITE_*` or commit them; functions read them from Secret Manager.

## Meta Pixel + Conversions API — adding real IDs

1. **Pixel ID**: Meta Events Manager → Data sources → your Pixel → copy the numeric ID.
   ```powershell
   gh secret set VITE_META_PIXEL_ID --body "<pixel-id>"
   ```
   The existing consent-gated `ensureMetaPixelLoaded()` then loads `fbevents.js` and fires
   `PageView` only after the visitor accepts cookies. Verify in Events Manager → Test Events.
2. **CAPI token** (recommended after first sales): Events Manager → Settings → Conversions API →
   Generate access token → store server-only:
   ```powershell
   gcloud secrets create META_CAPI_TOKEN --project resumora-live --replication-policy=automatic
   gcloud secrets versions add META_CAPI_TOKEN --project resumora-live --data-file=-
   ```
   Then implement the server-side `Purchase` forward (hashed email; no raw PII) in
   `functions/lib/stripeEventProcessor.js` → `handleCheckoutSessionCompleted`.
3. **Purchase event**: `src/lib/analytics.js` `trackPurchase()` already fires Meta `Purchase` +
   GA4 `purchase` (consent-gated). Make sure the success page calls it with `{ planLabel, amountUsd }`.

## Google Ads / GA4 — adding real IDs

1. **GA4**: Google Analytics → Admin → Data Streams → Web → Measurement ID (`G-...`).
   ```powershell
   gh secret set VITE_GA_MEASUREMENT_ID --body "G-XXXXXXXXXX"
   ```
2. **Google Ads conversion**: Google Ads → Goals → Conversions → Website purchase → copy
   `AW-...` ID and conversion label.
   ```powershell
   gh secret set VITE_GOOGLE_ADS_ID --body "AW-XXXXXXXXX"
   gh secret set VITE_GOOGLE_ADS_CONVERSION_LABEL --body "<label>"
   ```
3. `trackPurchase()` fires `gtag('event','purchase',...)` (GA4) and
   `gtag('event','conversion',{ send_to: 'AW-.../<label>' })` when configured.

## Attribution persistence (no PII) — verified

- `src/lib/attribution.js` captures `utm_source/medium/campaign/content/term`, `gclid`,
  `fbclid`, `msclkid` on landing into `localStorage`/`sessionStorage` (wired in `App.tsx`).
- `/pricing` checkout (`src/lib/stripeCheckout.js`) appends attribution to Payment Links as
  a compound `client_reference_id="<uid>|<encoded-query>"` while keeping `prefilled_email`
  intact. The Checkout Session fallback sends `metadata.attribution` (served by
  `functions/index.js`) with `firebaseUid` unchanged.
- `functions/lib/stripeEventProcessor.js`: `splitClientReference()` splits on the **first**
  `|`; `resolveFirebaseUid()` still returns the plain UID (entitlement unaffected);
  `resolveAttribution()` parses allow-listed keys; `writeRevenueLedger()` writes a redacted
  doc to Firestore `revenue_ledger/{checkoutSessionId}` (`planId`, `grossCents`, `currency`,
  `channel`, `campaign`, `attribution`, timestamps — **no email/name/UID/customer ID**).
- Tests: `functions/tests/revenueAttribution.test.js` (5 assertions).

## Checklist before activating ads

- [ ] `VITE_META_PIXEL_ID` added (`gh secret set`) + consent-gated `PageView`/`Purchase` seen in Test Events.
- [ ] (Recommended) `META_CAPI_TOKEN` + server-side Purchase forward configured.
- [ ] `VITE_GA_MEASUREMENT_ID` / `VITE_GOOGLE_ADS_ID` + label added, `purchase`/`conversion` firing.
- [ ] Ad account billing (and credit) applied.
- [ ] `node scripts/ads-budget-guardrail.mjs --apply` reports effective budget > 0.
- [ ] Owner explicit approval — campaigns remain PAUSED until all of the above.

## Where the code lives

- `src/components/CookieConsent.tsx` + `src/lib/consent.js` — consent gate.
- `src/lib/analytics.js` — `ensureMetaPixelLoaded`, `ensureGtagLoaded`, `ensureGaConfigured`,
  `trackPageView`, `trackSelectItem`, `trackGenerateLead`, `trackVideoStart`, `trackPurchase`.
- `src/lib/attribution.js` — UTM/click-ID capture + `attributionQuery()`.
- `src/lib/stripeCheckout.js` + `functions/index.js` — attribution → Stripe.
- `functions/lib/stripeEventProcessor.js` — UID split + `revenue_ledger` write.
- `.github/workflows/deploy-prod.yml` — build-time `VITE_*` secret passthrough.
- `index.html` — legacy commented `gtag` snippet (superseded by `ensureGtagLoaded`).

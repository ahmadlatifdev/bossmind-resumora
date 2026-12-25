# Consent-Gated Ad Tracking Setup (Meta Pixel/CAPI + Google Ads/GA4 + LinkedIn Insight Tag)

All tracking loads **only after cookie consent** (`src/components/CookieConsent.tsx` →
`src/lib/consent.js` `hasCookieConsent()`), never blocks auth/Stripe, and never sends PII.
No-ops safely while IDs/tokens are empty (current state).

## Current state (2026-12-25)

- **Meta production credentials configured (no activation/spend):** Secret Manager `resumora-live` has `META_ADS_ACCESS_TOKEN` version 2 (non-expiring `SYSTEM_USER`, scopes `ads_management`, `ads_read`, `business_management`, `public_profile`; version 1 disabled), `META_AD_ACCOUNT_ID=1362945322265533` (verified USD `Resumora Ads`), `META_BUSINESS_ID=1846537562512056`, `META_DATASET_ID=1226961459895853`, `META_PIXEL_ID=1226961459895853` (`Resumora Website` dataset recovered, not duplicated), `META_CAPI_TOKEN` (same system-user token), and `FACEBOOK_PAGE_ID=1029999840194518` (`Resumora` Page discovered via business `owned_pages`). Live `refresh_meta_integrations` reports `websiteDataset.action=recovered`, `capi.configured=true`, `pagesOk=true`, `pagesSource=business_owned_pages`, `sufficientForOwnAccount=true`; remaining blockers are `instagram_business_account_not_linked`, `whatsapp_messaging_credentials_missing`, `threads_credentials_missing`. `VITE_META_PIXEL_ID=1226961459895853` is a GitHub build secret and the deployed hosting bundle contains the consent-gated Pixel code for that ID. Post-deploy live re-verification on 2026-12-25 (after `bd9f21f`): `refresh_meta_integrations` returned HTTP 200 with `tokenPermissions.valid=true`, `type=SYSTEM_USER`, `sufficientForOwnAccount=true`, `pagesSource=business_owned_pages`, `pages=[Resumora/1029999840194518]`, `capi.configured=true`, `websiteDataset.action=recovered`, `blockers=[whatsapp_messaging_credentials_missing, threads_credentials_missing, instagram_business_account_not_linked]`; `central_ad_fund` now reports `metaSync.submission.error=null`, `requestedStatus=PAUSED`, `submitted=false`, `blocked=meta_account_not_verified_by_owner`, `metaPixelConfigured=true`, and token health `VALID`. Graph `adspixels` reports `last_fired_time=2026-12-25T05:44:01+0000`; no campaign/ad hierarchy was created and no spend occurred.
- **Browser Pixel base verified after consent (2026-12-25):** In a live browser session on `https://resumora.net/`, no `facebook` request fired before cookie consent. After clicking Accept, `window.fbq` loaded, `https://connect.facebook.net/en_US/fbevents.js` and the config for Pixel `1226961459895853` were requested, and a `PageView` request to `https://www.facebook.com/tr/?id=1226961459895853&ev=PageView` was emitted. No purchase event was fabricated or triggered.
- **Not yet live-verified:** no Meta Events Manager active Test Events session or real consent-gated Stripe purchase has been observed, so Stripe Purchase tracking remains unverified (`purchaseTrackingVerified` false); the token lacks Instagram/WhatsApp scopes and `FACEBOOK_PAGE_ACCESS_TOKEN`/`INSTAGRAM_CREDENTIALS` remain unusable; `WHATSAPP_BUSINESS_ACCOUNT_ID`, `THREADS_ACCESS_TOKEN`, `THREADS_USER_ID` are absent. Google Ads/LinkedIn/GA IDs remain unset and Google Ads stays paused/untouched.
- **Server-side Meta CAPI forwarder is wired and consent-gated** — `functions/lib/metaCapi.js` sends confirmed Stripe purchases only when marketing consent was captured at checkout (Payment Link `client_reference_id` `marketing_consent=1` or Checkout Session metadata written into `revenue_ledger.marketingConsent`), uses Stripe Checkout Session ID as `event_id` for browser/CAPI dedupe, is idempotent via `meta_capi_events/{sessionId}`, and supports `META_DATASET_ID`/`META_PIXEL_ID` plus Firestore accounting dataset fallback. The `advertisingFundTrigger` resolves `META_CAPI_TOKEN` from Secret Manager at runtime before forwarding.
- **Meta integration discovery exists** — `functions/lib/metaIntegrations.js` + admin actions `ensure_meta_dataset`, `verify_whatsapp_messaging`, `verify_threads_account`, `refresh_meta_integrations`; dataset recovery prevents duplicates; token permissions/WhatsApp/Threads are reported read-only until credentials are added.
- **Consent-gated loaders now exist in code** (`src/lib/analytics.js`):
  - `ensureMetaPixelLoaded()` — injects `fbevents.js`, `fbq('init', VITE_META_PIXEL_ID)` +
    `PageView` only after consent + valid numeric Pixel ID.
  - `ensureGtagLoaded()` — injects `gtag.js` only after consent + valid `G-...` ID (replaces the
    commented-out snippet in `index.html`); `ensureGaConfigured()` configures GA4 and optional
    `AW-...` Google Ads ID.
  - `ensureLinkedInInsightLoaded()` — sets `_linkedin_partner_id` and injects
    `snap.licdn.com/li.lms-analytics/insight.min.js` only after consent + valid numeric Partner
    ID.
  - `trackBeginCheckout()` - consent-gated GA4 `begin_checkout` when signed-in checkout starts (never counts as a purchase).
  - `trackPurchase()` - consent-gated GA4 `purchase`, Meta `fbq('track','Purchase')`, optional
    Google Ads `conversion` (`AW-<id>/<label>`), and optional LinkedIn
    `lintrk('track', { conversion_id })`. Requires a real Stripe Checkout Session ID as
    `transactionId` (sent as `transaction_id`, Meta `eventID`) and dedupes by transaction ID in
    localStorage. Fired ONLY by `CheckoutSuccessPage.tsx` after
    `POST /api/verify-checkout-session` (Firebase-auth required) validates the Stripe Checkout
    Session server-side: `status=complete`, `payment_status` paid/no_payment_required, owner UID
    matches `client_reference_id` / metadata, and returns the actual `amount_total`, currency and
    transaction ID. Never fires on ordinary visits or pending/unpaid sessions.
  - `trackBeginCheckout()` - consent-gated GA4 `begin_checkout` plus optional secondary Google Ads
    conversion (`VITE_GOOGLE_ADS_ID` + `VITE_GOOGLE_ADS_CHECKOUT_CONVERSION_LABEL`) when signed-in
    checkout starts; never counts as a purchase.
  - Verified confirmation URL: `https://resumora.net/checkout-success?session_id={CHECKOUT_SESSION_ID}`
    (used by Stripe Payment Links `success_url` + Checkout Session `success_url`).
    Server-side `revenue_ledger/{sessionId}` remains the authoritative record for Google Ads
    offline conversion upload; see `docs/campaigns/google-ads-automation.md`.
  - `CookieConsent.tsx` accept → `trackPageView()` → loaders; `App.tsx` also calls
    `ensureMetaPixelLoaded()` + `ensureLinkedInInsightLoaded()` on mount when consent was saved.
- **Server-side Meta CAPI forwarder is wired** — `functions/lib/stripeEventProcessor.js` persists `marketingConsent` into `revenue_ledger`; `functions/adminEndpoints.js` `advertisingFundTrigger` resolves `META_CAPI_TOKEN`, `META_PIXEL_ID`/`META_DATASET_ID` at runtime and calls `forwardVerifiedPurchaseToMetaCapi` for confirmed paid purchases with explicit marketing consent. Direct CAPI connectivity was proven by accepted test requests to dataset `1226961459895853` (`events_received: 1`), but no production Stripe purchase has been forwarded and no active Test Events session was verified; keep `verify_meta_tracking` untouched until live evidence exists.

## Exact environment variables

### Public, build-time (Vite — inlined into the frontend bundle, no secrets)

| Variable                           | Example / format  | Where to add real value                                               |
| ---------------------------------- | ----------------- | --------------------------------------------------------------------- |
| `VITE_META_PIXEL_ID`               | `123456789012345` | GitHub repo **Secrets** (`gh secret set VITE_META_PIXEL_ID`)          |
| `VITE_GA_MEASUREMENT_ID`           | `G-XXXXXXXXXX`    | GitHub repo **Secrets** (`gh secret set VITE_GA_MEASUREMENT_ID`)      |
| `VITE_GOOGLE_ADS_ID`               | `AW-123456789`    | GitHub repo **Secrets**                                               |
| `VITE_GOOGLE_ADS_CONVERSION_LABEL` | `AbCdEfGhIjKlMn`  | GitHub repo **Secrets**                                               |
| `VITE_LINKEDIN_PARTNER_ID`         | `1234567`         | GitHub repo **Secrets** (`gh secret set VITE_LINKEDIN_PARTNER_ID`)    |
| `VITE_LINKEDIN_CONVERSION_ID`      | `12345678`        | GitHub repo **Secrets** (`gh secret set VITE_LINKEDIN_CONVERSION_ID`) |

`deploy-prod.yml` passes these six secrets into `npm run build`; for local testing copy them
into `.env.local`. Vite inlines them at build time — a rebuild/redeploy is required after change.

### Server-only secrets (Google Secret Manager, project `resumora-live`)

| Secret                                                                           | Purpose                                                                    |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `META_CAPI_TOKEN`                                                                | Conversions API token (server-side Purchase forwarder; system-user token). |
| `META_ADS_ACCESS_TOKEN`                                                          | Meta Marketing API non-expiring system-user token (v2 active).             |
| `META_AD_ACCOUNT_ID`                                                             | Meta ad account `act_1362945322265533` (verified USD account).             |
| `META_BUSINESS_ID`                                                               | Meta business `1846537562512056` (used for `owned_pages` fallback).        |
| `META_PIXEL_ID` / `META_DATASET_ID`                                              | Dedicated website dataset/Pixel `1226961459895853` (`Resumora Website`).   |
| `FACEBOOK_PAGE_ID`                                                               | `Resumora` Page `1029999840194518` (business-owned).                       |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` / `WHATSAPP_ACCESS_TOKEN`                         | WhatsApp Business messaging verification (still missing/blocked).          |
| `THREADS_ACCESS_TOKEN` / `THREADS_USER_ID`                                       | Threads account verification (still missing/blocked).                      |
| `GOOGLE_ADS_CLIENT_ID` / `GOOGLE_ADS_CLIENT_SECRET` / `GOOGLE_ADS_REFRESH_TOKEN` | Google Ads API v26 OAuth (developer token obsolete/sunset 2026-09-09).     |
| `GOOGLE_ADS_CUSTOMER_ID` / `GOOGLE_ADS_LOGIN_CUSTOMER_ID`                        | Optional Google Ads account IDs (customer defaults to `9753489156`).       |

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

## LinkedIn Insight Tag + conversion — adding real IDs

1. **Campaign Manager** (linkedin.com/campaignmanager) → select the Resumora ad account →
   **Measure** → **Conversion tracking** (also reachable via **Account Assets → Insight Tag**).
2. **Create conversion** → Create conversion:
   - Name: `Resumora_Purchase`
   - Conversion type: **Purchase** (or Lead if tracking lead only) with a USD value and
     attribution model (e.g. Last touch, 30-day click / 1-day view).
   - Method: **Event-specific** (recommended — our app fires the event on checkout success).
     Do **not** configure a URL conversion for a non-existent `/thank-you` page; the SPA has no
     `/thank-you` route. The purchase conversion is fired client-side from `trackPurchase()`
     in `src/lib/analytics.js` on the checkout success path.
   - Copy the numeric **Conversion ID** from the generated Insight Tag/conversion snippet
     (`conversion_id: XXXXXXXX`).
3. **Insight Tag**: Account Assets → Insight Tag (or Measure → Conversion tracking → Insight
   Tag) → copy the **Partner ID** from the snippet (`_linkedin_partner_id = "XXXXXXX"`).
4. Add both as GitHub Secrets and redeploy (public IDs only — never secrets):
   ```powershell
   gh secret set VITE_LINKEDIN_PARTNER_ID --body "<partner-id>"
   gh secret set VITE_LINKEDIN_CONVERSION_ID --body "<conversion-id>"
   ```
5. Verify: accept cookies on `https://resumora.net/pricing`, check the Insight Tag in
   Campaign Manager → Measure → Insight Tag diagnostics, then complete a test checkout to see
   the conversion event. Consent-gated: no tag loads before the visitor accepts cookies.
   `lintrk('track', { conversion_id })` is called from `trackPurchase()` alongside GA4/Meta/Google.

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
- [ ] `VITE_LINKEDIN_PARTNER_ID` + `VITE_LINKEDIN_CONVERSION_ID` added, Insight Tag verified + `Resumora_Purchase` conversion firing.
- [ ] Ad account billing (and credit) applied.
- [ ] `node scripts/ads-budget-guardrail.mjs --apply` reports effective budget > 0 (net20 net income > 0, or owner_funded with `externalDailyBudgetUsd` > 0 and `paused=false`).
- [ ] Owner explicit approval — campaigns remain PAUSED until all of the above.

## Where the code lives

- `src/components/CookieConsent.tsx` + `src/lib/consent.js` — consent gate.
- `src/lib/analytics.js` — `ensureMetaPixelLoaded`, `ensureGtagLoaded`, `ensureGaConfigured`,
  `ensureLinkedInInsightLoaded`, `trackPageView`, `trackSelectItem`, `trackGenerateLead`,
  `trackVideoStart`, `trackPurchase`.
- `src/lib/attribution.js` — UTM/click-ID capture + `attributionQuery()`.
- `src/lib/stripeCheckout.js` + `functions/index.js` — attribution → Stripe.
- `functions/lib/stripeEventProcessor.js` — UID split + `revenue_ledger` write.
- `.github/workflows/deploy-prod.yml` — build-time `VITE_*` secret passthrough (including LinkedIn).
- `.env.example` - public `VITE_*` tracking placeholders.
- `index.html` - legacy commented `gtag` snippet (superseded by `ensureGtagLoaded`); no inline LinkedIn tag (loaded only post-consent by `ensureLinkedInInsightLoaded`).

## Live verification status (2026-12-25, read-only)

- **Configured Meta dataset/Pixel:** `1226961459895853` (`Resumora Website`), creation `2026-12-25T01:53:23+0000`, last fired `2026-12-25T05:44:01+0000`; CAPI configured in `meta_integration_state` (`configured=true`, token configured, dataset matches, `v27.0`). Browser base `PageView` verified only after cookie consent.
- **Pixel events observed:** Graph stats for 2026-12-24..26 show `Purchase` count 7 clustered at `2026-12-25T01:00Z` (Graph labels the reported Purchase row `manual_not_detected`, with SERVER count 4 at that hour) and `PageView` count 2 at `02:00Z` / `05:00Z`. These Purchase events are manual verification/test traffic from setup, not customer orders.
- **Live Stripe status:** 20 latest live Checkout Sessions (2026-12-03 through 2026-12-13) are all `expired` / `unpaid`; all 7 succeeded live PaymentIntents predate Pixel creation (latest `2026-12-03T19:22:59Z`). Firestore `revenue_ledger` and `meta_capi_events` both have 0 documents, so `functions/lib/metaCapi.js` has not forwarded a real Purchase yet.
- **Verification gate:** `verify_meta_tracking` was **not** called. It requires `confirm:true` plus `metaPixelConfigured`, `metaCapiConfigured`, `purchaseTrackingVerified`, and `metaConversionTrackingVerified` all true after a real paid purchase is observed in Events Manager. Do not fabricate a purchase or test event to satisfy this.
- **Campaign state:** Meta campaign stays `PAUSED_PREPARED`; live submission is `requestedStatus=PAUSED`, `blocked=meta_account_not_verified_by_owner`, `submitted=false`, `error=null`, `activeAllowed=false`; ad account `act_1362945322265533` has 0 campaigns, 0 ad sets, 0 ads, 0 custom conversions. Meta eligibility remains `BLOCKED` on unverified Stripe purchase/conversion tracking, exact owner expenditure approval, safety-hold release, funding, and minimum budget. Guardrails remain `net20`, $0 revenue/spend, `SETUP_SAFETY_HOLD`, hard ceiling US$10, Google Ads owner-confirmed paused.
- **Next real sequence:** run one genuine consent-gated Stripe purchase (or approved live test order) so the Stripe webhook writes `revenue_ledger/{sessionId}` and CAPI writes `meta_capi_events/{sessionId}`; confirm the Purchase in Meta Events Manager; then call `verify_meta_tracking` with real evidence. Only after tracking + explicit `approve_meta_launch` exact expenditure (<= CA$10) + funding + Meta safety-hold release may a paused campaign be created/activated.

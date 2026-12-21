# Google Ads Automation — CAD Funding Controls, Conversions & EN/FR/ES Plan

Status (2026-12-21): **offline implementation complete and tested; live Google Ads API publication blocked by missing credentials.** No campaigns were activated; `net20` remains the live funding mode.

## Financial policy (confirmed)

- **Funding mode:** `net20` only. Do **not** activate `owner_funded` without explicit owner approval.
- **Allocation:** 20% of eligible realized net revenue, converted USD→CAD at the live USD/CAD rate (Frankfurter; existing `getFxRates` infrastructure). When funding is zero or FX is unavailable → paused.
- **Combined Google Ads budget:** **CA$2/day average** and **CA$61/month** across EN + FR + ES combined (not per language).
- **Reserves/liabilities:** 15% safety reserve + 13% tax reserve (configurable) and outstanding liabilities are held back before computing available funding. Pending/unearned promotional credit is never counted.
- **Verified promotional credit:** allowed to fund Google Ads independently of revenue only when `verified=true`, `status=available`, non-expired, CAD/USD convertible, with remaining > 0. All spending caps, reserves and pause rules still apply. Never increase spend just to qualify for CA$500 credit.
- **Auto pause/resume:** `paused=true` and effective daily budget CA$0 when funding/quota is insufficient; resumes automatically on the next calculation when eligible funding/quota exists. Explicit manual pause also forces $0.
- **Language rotation:** if daily budget can't satisfy the configured minimum per campaign, active languages rotate deterministically by UTC day; total allocation never exceeds the combined daily budget.
- **Duplicate allocation prevention:** one deterministic allocation document per UTC day (`ads_guardrails/google_ads_allocation_{YYYY-MM-DD}`, id `google_ads_{YYYY-MM-DD}`); repeated `--apply` is an idempotent update.
- **Audit logging:** settings/promo-credit/spend/liability/pause changes via owner endpoint are written to `admin_audit`; `--apply` writes a daily audit entry.

## Implementation

| Area                                                                                                                                        | File                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| CAD funding engine, FX conversion, promo credit, reserve, liabilities, daily/monthly caps, language rotation, pause/resume, duplicate guard | `functions/lib/adsGuardrail.js`                                                                                                                      |
| Offline EN/FR/ES campaign config + LAUNCH20 policy/validation/plan                                                                          | `docs/campaigns/google-ads-campaign-config.json`, `functions/lib/googleAdsCampaign.js`                                                               |
| Admin status + audited accounting endpoint                                                                                                  | `functions/adminEndpoints.js` (`getAdsGuardrailStatus` now includes `googleAds`; `POST /api/admin/google-ads-accounting` → `setGoogleAdsAccounting`) |
| CLI — CAD budgets, allocation + audit persistence (separate from core USD snapshot CLI)                                                     | `scripts/google-ads-finance.mjs`                                                                                                                     |
| CLI — core shared budget snapshot (existing 4-channel guardrail, preserved)                                                                 | `scripts/ads-budget-guardrail.mjs`                                                                                                                   |
| CLI — offline campaign plan, Stripe LAUNCH20 check, credential readiness                                                                    | `scripts/google-ads-launch.mjs`                                                                                                                      |
| Tests                                                                                                                                       | `functions/tests/googleAdsFinance.test.js`, `functions/tests/googleAdsCampaign.test.js`, `functions/tests/adsGuardrail.test.js`                      |

Existing Meta/LinkedIn/Google/TikTok shared guardrail fields and `net20`/`owner_funded` behavior are preserved. Live settings remain `net20`; current Google Ads CAD funding computes a small available amount (from a $1 Dec-3 legacy Stripe payment) below the CA$1 minimum campaign budget → paused.

### Commands

```powershell
node scripts/google-ads-finance.mjs               # dry-run: CAD funding controls + language rotation
node scripts/google-ads-finance.mjs --apply       # persists deterministic daily allocation + audit (idempotent)
node scripts/ads-budget-guardrail.mjs             # existing shared 4-channel net snapshot (dry-run)
node scripts/google-ads-launch.mjs                # offline readiness + PAUSED plan + LAUNCH20 check
node scripts/google-ads-launch.mjs --json         # machine-readable plan
```

Accounting updates (owner password, audited) use `POST /api/admin/google-ads-accounting` with any of:
`promoCredit` (`verified`, `status`, `currency`, `remainingAmount`, `expiresAt`, `source`), `monthSpendCad`, `todaySpendCad`, `outstandingLiabilitiesCad`, `minCampaignDailyBudgetCad`, `spendDayKey`, `paused`.

## Live 20% funding protection (connected control layer)

- `googleAdsProtectionCron` runs every 30 minutes (America/Toronto) via Cloud Scheduler/Functions; `POST /api/admin/google-ads-control` (owner password, audited) supports `sync_now`, `emergency_pause` and `clear_manual_pause`.
- Shared guardrail `googleEffective` is the hard upper limit for Google revenue funding (converted USD→CAD); Google Ads never independently allocates another 20%. Verified available promo credit is separate; pending/unearned/expired credit is never counted. 15% safety + 13% tax reserve, outstanding liabilities, unreported-today reserve (CA$2 when today's spend report is delayed), CA$2/day and CA$61/month combined caps are enforced.
- Controller uses Google Ads API v26 (latest stable; no developer token), reads live account/campaign/spend (today's spend computed in the advertising account's time zone via `customer.time_zone` and explicit `segments.date BETWEEN start..today`), computes fail-closed decisions, applies status/budget mutations only when required (always status pause first; budget reduction after pause; budget increase only within approved CA$2 cap; never resume when owner manual pause/owner-confirmed pause is active), then performs an independent read-back. Any API failure, stale/missing spend (>72h), currency mismatch, mutation failure or read-back mismatch produces `FAIL_CLOSED`/`UNVERIFIED`, attempts pause where authorized, writes `admin_audit`, and emails `bossmind369@gmail.com` (throttled 1h). Owner manually paused `Power Resume Builder` → recorded live as **OWNER_CONFIRMED_PAUSED** pending independent API verification; `SETUP_SAFETY_HOLD` remains active and hold release is blocked while any owner-confirmed pause exists.
- Concurrency: atomic Firestore lock `ads_guardrails/google_ads_controller_lock` (5-min TTL); duplicate action prevention via live state comparison (no API mutation when live already matches desired status/budget).
- Dashboard: `GoogleAdsProtectionPanel` in Master Admin reads `/api/admin/ads-guardrail-status` (`googleAdsLive`, `googleAdsControl`) and shows connection status, campaign status, revenue/20% allocation, authorized Google budget, available funds, actual spend, monthly remaining, promo credit, reserves/liabilities, protection status, last sync, alerts. It displays **CONNECTED AND VERIFIED** only after successful live API communication + read-back verification; current state stays NOT_CONFIGURED/UNVERIFIED until Google Ads credentials are supplied and synced.
- Recorded CA$30 personal payment is displayed separately as non-revenue/unverified metadata only; `owner_funded` remains off and no funding calculation uses it. Actual Google Ads remaining balance cannot be verified until live API/OAuth access is available.
- Stripe revenue now uses `functions/lib/stripeRevenue.js` cursor pagination + duplicate transaction guard; `scripts/google-ads-finance.mjs` uses this and shared `googleEffective` cap, valid Firestore document path `ads_guardrails/google_ads_allocation_{date}`, and fail-closed when shared snapshot is missing.

## Google Ads API v26 integration — credentials & official manual steps

Updated 2026-12-21: Google Ads API **v26** (latest stable major; v26.3 released 2026-12-09) is the default. **Developer tokens were sunset on September 9, 2026** and are no longer required or sent; API access level is managed per Google Cloud project. Google Cloud project `resumora-live` has `googleads.googleapis.com` **ENABLED** (granting Test access; production accounts require Explorer access via the Google Ads API Overview page). No project Google Ads OAuth refresh token exists in Secret Manager, local env, or gcloud ADC; `GOOGLE_ADS_DEVELOPER_TOKEN` is obsolete and must not be requested.

OAuth credentials (Secret Manager `resumora-live`; never paste in chat/commit):

- `GOOGLE_ADS_CLIENT_ID`
- `GOOGLE_ADS_CLIENT_SECRET`
- `GOOGLE_ADS_REFRESH_TOKEN` (scope `https://www.googleapis.com/auth/adwords`, read-only connectivity first)
- `GOOGLE_ADS_CUSTOMER_ID=9753489156` optional (defaults to authorized account `9753489156`; if set must match)
- `GOOGLE_ADS_LOGIN_CUSTOMER_ID` only if accessing via an MCC

Current state: **OAuth credentials missing** (Secret Manager has no `GOOGLE_ADS_*`; local env empty; gcloud user token has no `adwords` scope). Campaign `Power Resume Builder` was manually paused by the owner and is recorded as **OWNER_CONFIRMED_PAUSED** pending independent read-only API verification; `SETUP_SAFETY_HOLD` remains active and `ownerManualPause=true` prevents auto-resumption.

Official links:

- Google Ads API v26 release notes: https://developers.google.com/google-ads/api/docs/release-notes
- Google Ads API overview / Explorer access application (project `resumora-live`): https://console.cloud.google.com/google/ads-apis/overview?project=resumora-live
- API access levels (Test/Explorer/Basic/Standard): https://developers.google.com/google-ads/api/docs/api-policy/access-levels
- OAuth overview / refresh token: https://developers.google.com/google-ads/api/docs/oauth/overview
- Google Cloud OAuth credentials console: https://console.cloud.google.com/apis/credentials
- Conversion tracking setup: https://support.google.com/google-ads/answer/6095821

**Single next manual action:** open the Google Ads API Overview for `resumora-live` and verify/apply **Explorer access** (production read-only connectivity) at https://console.cloud.google.com/google/ads-apis/overview?project=resumora-live. Do not create a duplicate Google Ads account or use a developer token.

## LAUNCH20 verification & auto-discontinue

- Verified read-only via Stripe API on 2026-12-21: `active=true`, `times_redeemed=0`, `max_redemptions=20`, no expiry, coupon valid, 20% off once. **Offer active with 20 remaining.**
- `isLaunchPromoEligible()` discontinues promotional wording when: 20 redemptions reached, `active=false`, coupon invalid, or expiry reached. `applyPromoPolicy()` removes LAUNCH20/20% promo headlines/descriptions while preserving non-promo copy (minimum RSA counts remain valid).
- Google Ads CA$500 promotional credit: **not yet verifiable** (no account API access). Keep it as `verified=false`/not counted until the account's credit status, eligibility, qualifying spend, deadline, and expiry are verified via Google Ads Billing → Promotions.

## Conversion tracking (verified purchase flow implemented 2026-12-21)

- Consent-gated GA4 + Google Ads + Meta + LinkedIn events remain in `src/lib/analytics.js`.
- `trackBeginCheckout()` fires consent-gated GA4 `begin_checkout` when a signed-in user starts checkout (never counts as a purchase) plus optional secondary Google Ads conversion when `VITE_GOOGLE_ADS_ID` + `VITE_GOOGLE_ADS_CHECKOUT_CONVERSION_LABEL` are configured.
- **Verified purchase confirmation flow:** `https://resumora.net/checkout-success?session_id={CHECKOUT_SESSION_ID}` (`src/pages/CheckoutSuccessPage.tsx`) → `POST /api/verify-checkout-session` (`functions/index.js` `verifyCheckoutSession`, Firebase ID token required, rate-limited, CORS allow Authorization). Server retrieves the Stripe Checkout Session with `STRIPE_SECRET_KEY`; `functions/lib/checkoutVerification.js` validates `status=complete`, `payment_status` paid/no_payment_required, owner UID match (`client_reference_id` compound split / `metadata.firebaseUid`), positive `amount_total`, valid currency; returns only safe fields (`transactionId`, `amount`, `currency`, `planId`, `paymentStatus`, `mode`; no PII).
- `trackPurchase()` fires ONLY after that server verification succeeds, with the real Stripe session `transaction_id`, actual `amount_total`/100, actual currency, `planId`; GA4 `purchase` + Google Ads conversion send `transaction_id`; Meta uses `eventID`; localStorage dedupe prevents duplicate conversion reporting; consent gate preserved (no-op without consent).
- Stripe Payment Links `success_url` and Checkout Session fallback `success_url` now point to `https://resumora.net/checkout-success?session_id={CHECKOUT_SESSION_ID}` (verified purchase confirmation URL, not a fake/non-existent page). Server-side `revenue_ledger/{sessionId}` remains authoritative for offline conversion upload/ROAS/CAC once Google Ads API is authorized.
- Env vars: `VITE_GA_MEASUREMENT_ID`, `VITE_GOOGLE_ADS_ID` (`AW-...`), `VITE_GOOGLE_ADS_CONVERSION_LABEL` (primary purchase), `VITE_GOOGLE_ADS_CHECKOUT_CONVERSION_LABEL` (secondary checkout initiation) — all still missing until Google Ads/GA4 IDs are added as GitHub Secrets and redeployed.
- **Google Ads conversion actions (manual while browser session is signed out):** in Google Ads `975-348-9156` → Goals → Conversions → + New conversion action → Website:
  1. **Purchase (primary, bid-optimizable):** category Purchase, name `Resumora Purchase`, value = Use different values for each conversion (dynamic) with currency USD, count = One, click-through window 30 days, view-through 1 day, attribution last click (or data-driven). Choose **Use Google tag** event/URL: with gtag conversion label copy `AW-.../<label>` into `VITE_GOOGLE_ADS_CONVERSION_LABEL`; the verified page URL is `https://resumora.net/checkout-success` (dynamic `session_id` query allowed) but event-based gtag fired only after server verification is preferred. Do **not** select "Page load" alone as that would count ordinary visits; use the event/conversion snippet (`gtag('event','conversion', ...)`) fired by `trackPurchase`.
  2. **Checkout initiation (secondary, observation only, not primary):** action `Resumora Checkout Initiation`, category Lead/Other, count One, optimize = Secondary/observation; copy its label into `VITE_GOOGLE_ADS_CHECKOUT_CONVERSION_LABEL`.
  3. Set campaign `Power Resume Builder` primary bidding objective to **Purchase** (`Customers complete a purchase`) using the verified purchase conversion action, not page visits.
  4. Verify in Google Ads Tag Assistant / GA4 DebugView: begin_checkout fires on checkout start; purchase fires once only on `/checkout-success` after Stripe paid verification with transaction ID/value.

## Offline multilingual campaign configuration

`docs/campaigns/google-ads-campaign-config.json` (always **PAUSED**; validated by tests):

- **Account:** `9753489156`, Resumora, `https://resumora.net`, CAD, **geo `CA` only**.
- **Separate language campaigns** (prevents Google mixing EN/FR/ES copy): `Power Resume Builder` (existing EN campaign — existing 15 headlines + 4 descriptions preserved verbatim), `Power Resume Builder - FR`, `Power Resume Builder - ES`.
- Shared brand assets: `public/resumora-logo.png`, `public/og-image.png`; destination UTM `https://resumora.net/pricing?utm_source=google&utm_medium=cpc&utm_campaign=launch_first20`.
- Purchase-intent keywords per language; negative keywords include free/gratuit/gratis/templates/etc. to avoid free-service traffic.
- Validation preserves existing copy verbatim and reports length warnings (e.g. one EN description >90 chars, FR/ES headlines >30 chars) to review before live publication — do not silently change preserved copy.
- `buildGoogleAdsPlan()` applies LAUNCH20 policy, CA$2/CA$61 combined budget + language rotation, and keeps every campaign `status: PAUSED` (`shouldActivate` only indicates eligibility; never publishes).

## Remaining external blockers

1. Google Ads API v26 production (Explorer) access + OAuth read-only refresh token in Secret Manager to inspect the owner-paused `Power Resume Builder` campaign, actual spend, and billing visibility. No developer token is required (sunset 2026-09-09).
2. Google Ads CA$500 promotional credit eligibility and CA$30 manual payment/billing balance verification (where accessible; billing/payment services are restricted for Explorer access and promo eligibility may require the Google Ads UI).
3. Conversion IDs (`VITE_GA_MEASUREMENT_ID`, `VITE_GOOGLE_ADS_ID`, `VITE_GOOGLE_ADS_CONVERSION_LABEL`) and choice of client success-URL vs server-side offline conversion upload.
4. Live Google Ads minimum campaign daily budget confirmation (sets `minCampaignDailyBudgetCad`; CA$2/day with CA$1 min rotates 2 of 3 languages per UTC day).

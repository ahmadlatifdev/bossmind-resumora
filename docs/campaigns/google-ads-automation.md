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
- **Duplicate allocation prevention:** one deterministic allocation document per UTC day (`ads_guardrails/google_ads_allocations/{YYYY-MM-DD}`, id `google_ads_{YYYY-MM-DD}`); repeated `--apply` is an idempotent update.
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

## Google Ads API integration — credentials & official manual steps

Required (Secret Manager `resumora-live`; never paste in chat/commit):

- `GOOGLE_ADS_DEVELOPER_TOKEN`
- `GOOGLE_ADS_CLIENT_ID`
- `GOOGLE_ADS_CLIENT_SECRET`
- `GOOGLE_ADS_REFRESH_TOKEN`
- `GOOGLE_ADS_CUSTOMER_ID=9753489156`
- `GOOGLE_ADS_LOGIN_CUSTOMER_ID` only if accessing via an MCC

Current state: **all missing** (Secret Manager has no `GOOGLE_ADS_*`; local env empty; GitHub Secrets has no Google Ads IDs). GCP project `resumora-live` exists and `gcloud` is authenticated; no Google Ads API OAuth client/refresh token was found.

Official links:

- Developer token: https://developers.google.com/google-ads/api/docs/get-started/developer-token
- OAuth overview / refresh token: https://developers.google.com/google-ads/api/docs/oauth/overview
- Google Cloud OAuth credentials console: https://console.cloud.google.com/apis/credentials
- API access levels (Basic/Standard): https://developers.google.com/google-ads/api/docs/access-levels
- Conversion tracking setup: https://support.google.com/google-ads/answer/6095821

**Single next manual action:** in Google Ads (account `975-348-9156`) → Tools → API Center, request/retrieve the **developer token** (Basic access is enough for a single account). Once that exists, the next step is creating an OAuth Desktop/Web client in GCP project `resumora-live` and minting a refresh token with the `https://www.googleapis.com/auth/adwords` scope. Do not create a duplicate Google Ads account.

## LAUNCH20 verification & auto-discontinue

- Verified read-only via Stripe API on 2026-12-21: `active=true`, `times_redeemed=0`, `max_redemptions=20`, no expiry, coupon valid, 20% off once. **Offer active with 20 remaining.**
- `isLaunchPromoEligible()` discontinues promotional wording when: 20 redemptions reached, `active=false`, coupon invalid, or expiry reached. `applyPromoPolicy()` removes LAUNCH20/20% promo headlines/descriptions while preserving non-promo copy (minimum RSA counts remain valid).
- Google Ads CA$500 promotional credit: **not yet verifiable** (no account API access). Keep it as `verified=false`/not counted until the account's credit status, eligibility, qualifying spend, deadline, and expiry are verified via Google Ads Billing → Promotions.

## Conversion tracking (prepared)

- Consent-gated GA4 + Google Ads + Meta + LinkedIn events remain in `src/lib/analytics.js`.
- `trackBeginCheckout()` fires consent-gated GA4 `begin_checkout` when a signed-in user starts checkout (never counts as a purchase).
- `trackPurchase()` now requires a real Stripe Checkout Session ID as `transaction_id`, sends the purchase/conversion value + currency (no PII), includes `transaction_id` in GA4/Google Ads, Meta `eventID`, and dedupes transaction IDs in localStorage to prevent duplicate conversions.
- `StudioPage.tsx` fires `trackPurchase()` **only after the Stripe webhook confirms the user's Firestore `paid`/active entitlement** (the 60-second timeout no longer marks a payment verified); ordinary visits never trigger a purchase.
- Server-side authoritative conversion records already exist in Firestore `revenue_ledger/{checkoutSessionId}` (plan/gross/currency/channel/campaign/attribution, written by the Stripe webhook). This is the source for future Google Ads offline conversion upload + ROAS/CAC reporting once API credentials exist.
- Env vars: `VITE_GA_MEASUREMENT_ID`, `VITE_GOOGLE_ADS_ID` (`AW-...`), `VITE_GOOGLE_ADS_CONVERSION_LABEL` — all currently missing. Add as GitHub Secrets and redeploy.
- **Important:** active Stripe Payment Links currently have `success_url = null` (Stripe hosted/default confirmation), so the app may not receive `?session_id=` after Payment Link checkout. Do not invent a confirmation URL; choose one of: (a) configure the Payment Link success URL to `https://resumora.net/resume-studio?session_id={CHECKOUT_SESSION_ID}`, or (b) use server-side Google Ads offline conversions from `revenue_ledger` (recommended source of truth).

## Offline multilingual campaign configuration

`docs/campaigns/google-ads-campaign-config.json` (always **PAUSED**; validated by tests):

- **Account:** `9753489156`, Resumora, `https://resumora.net`, CAD, **geo `CA` only**.
- **Separate language campaigns** (prevents Google mixing EN/FR/ES copy): `Power Resume Builder` (existing EN campaign — existing 15 headlines + 4 descriptions preserved verbatim), `Power Resume Builder - FR`, `Power Resume Builder - ES`.
- Shared brand assets: `public/resumora-logo.png`, `public/og-image.png`; destination UTM `https://resumora.net/pricing?utm_source=google&utm_medium=cpc&utm_campaign=launch_first20`.
- Purchase-intent keywords per language; negative keywords include free/gratuit/gratis/templates/etc. to avoid free-service traffic.
- Validation preserves existing copy verbatim and reports length warnings (e.g. one EN description >90 chars, FR/ES headlines >30 chars) to review before live publication — do not silently change preserved copy.
- `buildGoogleAdsPlan()` applies LAUNCH20 policy, CA$2/CA$61 combined budget + language rotation, and keeps every campaign `status: PAUSED` (`shouldActivate` only indicates eligibility; never publishes).

## Remaining external blockers

1. Google Ads API developer token + OAuth client/refresh token (above) to inspect the live `Power Resume Builder` campaign and publish/verify changes.
2. Google Ads CA$500 promotional credit verification (requires account API/billing access).
3. Conversion IDs (`VITE_GA_MEASUREMENT_ID`, `VITE_GOOGLE_ADS_ID`, `VITE_GOOGLE_ADS_CONVERSION_LABEL`) and choice of client success-URL vs server-side offline conversion upload.
4. Live Google Ads minimum campaign daily budget confirmation (sets `minCampaignDailyBudgetCad`; CA$2/day with CA$1 min rotates 2 of 3 languages per UTC day).

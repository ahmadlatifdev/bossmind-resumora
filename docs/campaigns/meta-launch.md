# Facebook + Instagram priority launch — CONTROLLED PAUSED

Status: **PAUSED / NOT PUBLISHED** — `SETUP_SAFETY_HOLD` active, Meta Ads credentials
(`META_ADS_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID`) missing, no payment authorized.

## Single combined campaign

- **Campaign name:** `Resumora_Launch_Meta_Conversions`
- **Objective:** Sales (`OUTCOME_SALES`)
- **Conversion event:** Verified website `Purchase` (`OFFSITE_CONVERSIONS`)
- **Market:** Canada (`CA`) only
- **Languages:** EN / FR / ES creative variants in one combined campaign
- **Budget:** Shared campaign-level budget (Advantage campaign budget); no duplicate per-platform campaign
- **Placements:** Facebook + Instagram Feed, Stories and Reels
- **Creatives:** short vertical résumé demonstration videos (`public/reels/tailor-en|fr|es.mp4`) + localized before/after résumé presentation cards (`public/meta-ads/`) + EN/FR/ES copy
- **Offer/checkout:** LAUNCH20 promotional copy only while the Stripe promotion is active; destination `https://resumora.net/pricing` with UTM attribution → existing Stripe checkout
- **Optimization:** only verified website Purchase; never impressions/followers/likes/engagement. Meta may charge for delivery even with zero purchases.
- **Independent Meta eligibility:** `functions/lib/metaEligibility.js` evaluates Meta credentials/account/minimum budget/taxes/Meta Pixel/verified Stripe purchase tracking/owner approval/Meta-scoped safety release/emergency stops without requiring Google Ads OAuth; Google Ads remains deferred and paused.
- **Page transparency / privacy review:** verify existing Page ownership/admin roles and business verification in Meta Business Suite; hide personal ownership details only where officially permitted; never place owner personal name, home address, private phone/email, identity documents, CAPTCHA/OTP into public Page fields, ads, code, logs or reports. Use only verified business contacts. Current repo/ads/assets contain no personal contact details; local Downloads contains personal documents/screenshots that were not uploaded or committed.
- **Owner approval + safety release:** `POST /api/admin/advertising-fund-control` actions `approve_meta_launch` (requires owner password, `confirm:true`, exact expenditure ≤ CA$10, lifetime budget ≤ exact expenditure, future end date) and `revoke_meta_launch_approval` record explicit approval and a Meta-platform-scoped safety hold release while preserving the global hold for Google and all emergency stops/manual pauses. No approval or release has been recorded yet; payment verification remains separate and no automatic payment is authorized.

Canonical config: `docs/campaigns/meta-campaign-config.json` and
`functions/lib/metaCampaign.js` (validated offline; API payload builder always
returns `PAUSED`, `willPublish:false`). Readiness CLI:
`node scripts/meta-ads-launch.mjs`.

## Minimum startup funding (proposed, not approved/paid)

- Proposed maximum one-time initial campaign limit: **CA$10 combined** (`MAX_INITIAL_META_DEPOSIT_CAD=10`).
- Owner-confirmed Resumora Ads deposit **US$40.00** (GST/HST **CA$0.00**, 2026-12-22, **FUNDED**) is reconciled as a separate non-revenue account balance; the **CA$10 initial campaign limit** remains pending explicit owner expenditure approval, and the excess deposit is **not authorized for spend**; no auto-renew/recharge or additional personal funding is allowed.
- Exact currency, taxes, account minimum budget, prepay minimum and promotional credits must be read from the authorized Meta Ad Account (`min_daily_budget`, `minimum_budgets` edge, `funding_source_details`) before any payment.
- Smallest enforceable test is derived from the account minimum daily budget, capped at CA$10, with a fixed lifetime spending limit and fixed end date.
- `autoRenew:false`, `autoRecharge:false`, one-time only; no additional personal funding without new explicit owner approval; personal startup payments are **never business revenue** and never counted in the 20% central fund.
- Verified taxes and fees are included before setting the lifetime media budget so total cash required (media + taxes/fees) stays within the CA$10 combined one-time maximum; unverified taxes/fees keep Meta paused as `TAXES_FEES_UNVERIFIED`.
- If the minimum viable campaign exceeds CA$10, the exact required amount is reported and the campaign remains paused pending explicit owner approval.
- After the approved startup period is exhausted/expired, the controller transitions automatically to NET20 revenue-based funding or pauses if NET20 is unavailable.

Implementation: `functions/lib/metaStartupFunding.js` + `functions/lib/advertisingFund.js`.

## Meta system-user token blocker — root cause (official docs)

Permissions showing **Ready for testing** are not App Review/live-approved; per official Meta docs (System Users overview, Install Apps and Generate Tokens, App Review, Access Levels), a system user needs the app to complete **App Review + Business Verification** for `ads_read`/`ads_management`, the app installed on the system user (`POST /{system-user-id}/applications` with `business_app`), and assigned ad account/Page tasks. Standard Access permissions can only be requested from app-role users, and a system user is not an app-role user. After approval, generate an expiring token with `POST /{system-user-id}/access_tokens` including `scope=ads_read,ads_management`, `appsecret_proof`, and `set_token_expires_in_60_days=true`. Routine sync is hardened and will not create even a PAUSED campaign against an unverified account; `verify_meta_account` / `verify_meta_tracking` owner actions record verified account/taxes/tracking, and credential expiration health is monitored in the dashboard.

## Proposed channel allocation (simulation only — NOT ACTIVATED)

Proposed: **Google 40% / Facebook+Instagram 50% / LinkedIn 10% / TikTok 0%**.
Simulation in `functions/lib/advertisingAllocation.js` resolves the Meta minimum-budget conflict
within the existing global ceiling (at the approved US$10/day ceiling: Google US$4, Meta US$5,
LinkedIn US$0 because below its US$10/day minimum, TikTok US$0; total effective US$9 ≤ US$10).
The global ceiling is not increased and the revised split requires explicit owner approval before activation.

## Tracking and profitability

- Consent-gated Meta Pixel (`trackPurchase` with Stripe Checkout Session ID as `event_id`), GA4, Google Ads conversion tracking and verified Stripe purchase flow already wired.
- Optional server-side Meta Conversions API (`functions/lib/metaCapi.js`) is idempotent by Checkout Session ID and requires `META_CAPI_TOKEN`, `META_PIXEL_ID` and explicit marketing consent; currently not configured.
- Central performance (`functions/lib/advertisingPerformance.js`) uses only confirmed paid purchases deduplicated by session, computes purchases, CPA, ROAS, net profit after ad expenses, and applies existing approved kill rules to suspend campaigns automatically. Impressions/clicks/engagement never increase spend.

## Safety and Google Display Pay for Conversions

- Google Ads account `975-348-9156` and campaign `Power Resume Builder` manual pause are preserved.
- Google Ads API v26 integration remains in place; no reactivation.
- Google Display genuine Pay for Conversions is **DISABLED pending eligibility** (`functions/lib/googleDisplayPfc.js`): official requirements include Display campaign + Target CPA bidding + Pay for Conversions billing, >100 conversions in last 30 days, 90% within <7 days, max conversion delay ≤7 days, Target CPA <US$200 equivalent, no shared budget/portfolio bid strategy, Store visits excluded, and direct Google account eligibility + billing availability. Ordinary Target CPA pay-for-clicks is never substituted for genuine Pay-for-Conversions. Qualifying conversion intended: confirmed website `Purchase`.

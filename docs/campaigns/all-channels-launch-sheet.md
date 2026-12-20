# All-Channels Paid Launch Sheet — Google Search + Meta + LinkedIn

Owner launch checklist for Resumora.net. **No live ads are activated by code**; every platform
campaign remains **PAUSED** until tracking + billing/credit + guardrail are verified and the
owner flips it on. No secrets are stored in this repo.

## Shared facts

- **LAUNCH20** is live on all 3 Stripe Payment Links: 20% off first 20, one-time, max 20
  redemptions. Basic $29 → **$23.20** · Pro $49 → **$39.20 (Best Value)** · Business $79 →
  **$63.20** (USD, one-time payment, secure Stripe checkout).
- **Monitor conversions:** Stripe Dashboard → **Promotion codes → `LAUNCH20`** (redemptions) +
  **Payments** (amount/net). Cross-check `revenue_ledger` (channel/campaign) and each ad
  platform's conversion report.
- **Guardrail (3 channels):** default `net20` = total Google + Meta + LinkedIn spend ≤ 20% of
  net income; net ≤ $0 ⇒ $0 + PAUSED. **Owner-funded mode** lets the owner fund initial ads at
  net $0 up to `externalDailyBudgetUsd` and `hardCeilingUsd` (`POST /api/admin/ads-funding-mode`,
  owner password, audited). Split: 40% Google / 35% Meta / 25% LinkedIn in `owner_funded`
  (60/40 Google/Meta in `net20` when LinkedIn disabled). See `docs/campaigns/budget-guardrail.md`.
- **Suggested starting total:** **$30–$40/day** across channels (Google $10 + Meta $10 +
  LinkedIn $10–$15; in `owner_funded` mode use **$40/day** so 25% = **$10 LinkedIn** minimum
  per ad set; $40 → Google $16 / Meta $14 / LinkedIn $10). Set per-platform daily budgets to
  the effective values returned by the guardrail, not above them.
- **Before activating any channel:** tracking live → billing/credit applied → guardrail
  `paused=false` with effective budget > 0 → owner approval.

### Exact UTM links (use these, do not improvise)

- **Google:** `https://resumora.net/pricing?utm_source=google&utm_medium=cpc&utm_campaign=launch_first20`
- **Meta (Facebook/Instagram):** `https://resumora.net/pricing?utm_source=facebook&utm_medium=paid&utm_campaign=launch_first20`
  (Instagram variants in `meta-launch.csv` use `utm_source=instagram`)
- **LinkedIn:** `https://resumora.net/pricing?utm_source=linkedin&utm_medium=paid&utm_campaign=launch_first20`

## 1. Google Ads (Search — `Resumora_Launch_Google_Search`, PAUSED)

Reference: `docs/campaigns/google-search-launch.md` + `docs/campaigns/google-search-keywords.csv`.

1. **Apply $500 USD credit:** Google Ads → **Billing → Promotions** → enter the promo code from
   the Google email/offer; verify credit balance, expiry, and eligibility. Track credit burn
   separately; once exhausted, spend folds into the 20% cash cap (or owner-funded mode).
2. **Conversion tracking:** Tools → Conversions → Website purchase; add `VITE_GOOGLE_ADS_ID`
   (`AW-...`) + `VITE_GOOGLE_ADS_CONVERSION_LABEL` as GitHub Secrets, redeploy, verify
   `gtag('event','conversion',{send_to:'AW-.../<label>'})` on a test checkout (consent-gated;
   see `docs/campaigns/tracking-setup.md`).
3. **Create campaign PAUSED:** + New campaign → Search → Website visits → Manual CPC (max CPC
   cap **$1.50**) → budget **$10/day** (or effective budget returned by guardrail; never more).
4. **Import** `google-search-keywords.csv` (Google Ads Editor → Make multiple changes → paste)
   or paste the Brand + EN/FR/ES ad groups, RSAs, and campaign negative keywords.
5. **Verify:** conversion tracking + billing/credit + guardrail effective Google budget > 0.
6. **Activate only with owner approval.**

## 2. Meta Ads (Facebook/Instagram — `Resumora_Launch_Meta_Conversions`, PAUSED)

Reference: `docs/campaigns/meta-launch.md` + `docs/campaigns/meta-launch.csv`.

1. **Claim $10 USD WhatsApp marketing ad credit:** use Meta's offer link/notification (Ads
   Manager/Business Suite) or **Billing → Payment settings → Credits/Promotions**; verify
   expiry, minimum spend, and eligibility; log credit spend separately.
2. **Pixel/CAPI tracking:** add `VITE_META_PIXEL_ID` (GitHub Secret) → redeploy → verify
   consent-gated `PageView` + `Purchase` in Events Manager Test Events (CAPI token optional;
   see `docs/campaigns/tracking-setup.md`).
3. **Billing:** Ad account → Payment settings → add card (required before activation).
4. **Create campaign PAUSED:** objective **Sales → Purchase**; ad set A **Canada $5/day** (EN/FR),
   ad set B **France or Spain $5/day** — total **$10/day** max (or effective Meta budget from
   guardrail, never above).
5. **Import** `meta-launch.csv` or paste ad copy/creative (`public/social-ready/tailor-en/fr/es.mp4`
   - static); destination = Meta UTM link above.
6. **Verify:** Pixel + billing/credit + guardrail effective Meta budget > 0.
7. **Activate only with owner approval.**

## 3. LinkedIn Ads (LinkedIn — `Resumora_LinkedIn_Paid_Conversions`, PAUSED)

Reference: `docs/campaigns/linkedin-launch.md` + `docs/campaigns/linkedin-targeting.csv`.

1. **Insight Tag + conversion:** Campaign Manager → Human Resources/account → **Measure →
   Conversion tracking** → Create conversion `Resumora_Purchase` (Purchase, event-specific;
   no `/thank-you` route) → copy **Conversion ID**; Account Assets → Insight Tag → copy
   **Partner ID**. Add `VITE_LINKEDIN_PARTNER_ID` + `VITE_LINKEDIN_CONVERSION_ID` as GitHub
   Secrets, redeploy, verify tag + test purchase event (consent-gated).
2. **Billing:** Campaign Manager → Account settings → Billing → add payment method.
3. **Build campaign PAUSED:** `Resumora_LinkedIn_Paid_Conversions` → objective **Website
   Visits** (or Lead Gen for Document Ad) → **LinkedIn Feed only** → budget **$10/day** min
   (suggest $10–$15/day total) → Manual CPC **$2–$3** cap (expect $5–$11 CPC) → locations
   Canada (start) / US/UK/France/Spain → ages 22–54 → Job Seeker, Career Coach, HR, Recruiter,
   Talent Acquisition → narrow 1,000–5,000 audience → exclude existing customers → retargeting
   Matched Audience via Insight Tag.
4. **Ads:** Document Ad (4-page ATS Resume Playbook PDF) + Single Image/Video
   (`tailor-en/fr/es.mp4`); paste EN/FR/ES copy from `linkedin-launch.md`; destination =
   LinkedIn UTM link above.
5. **Verify:** Insight Tag live + billing + guardrail `linkedinEffective >= 10` and
   `paused=false` (net20 positive net, or `owner_funded` with `externalDailyBudgetUsd >= 40`
   and `hardCeilingUsd >= 40`) → **owner approval**.

## 4. Owner-funded mode (when net income is still $0)

Only if the owner is funding ad spend before sales (audited, reversible):

```http
POST https://resumora.net/api/admin/ads-funding-mode
X-Admin-Password: <OWNER_PASSWORD>
Content-Type: application/json

{ "fundingMode": "owner_funded", "externalDailyBudgetUsd": 40, "hardCeilingUsd": 40 }
```

- Pause instantly: `{ "paused": true }` (guardrail returns paused + $0 for all channels).
- Back to 20%-of-net: `{ "fundingMode": "net20" }` (net ≤ $0 ⇒ paused/$0).
- Verify with `GET https://resumora.net/api/admin/ads-guardrail-status` (admin password):
  check `fundingMode`, `externalDailyBudgetUsd`, `googleEffective`, `metaEffective`,
  `linkedinEffective`, `paused`.
- Run `node scripts/ads-budget-guardrail.mjs` (or `--apply`) daily to persist the snapshot.

## 5. Daily kill-rule review (all channels)

- Pause any ad set/ad group with **0 purchases after $70–$100** spend, **7-day CPA > plan price**
  (Basic $23.20 / Pro $39.20 / Business $63.20), or **ROAS < 2.5×**.
- Reallocate only within the same guardrail ceiling; never auto-scale above it.
- If guardrail `paused=true` or a channel's effective budget is $0, pause that platform's
  campaigns immediately.

## Remaining external blockers (cannot be done from code)

- Missing real tracking IDs: Meta Pixel/CAPI IDs, Google Ads conversion ID/label, GA4 ID,
  LinkedIn Partner/Conversion IDs (GitHub Secrets + server secrets).
- Missing ad account billing/payment methods + credit claims (Google $500, Meta $10).
- Missing Ads API credentials (Meta/Google/LinkedIn) — campaigns are created manually in each
  platform UI as PAUSED.
- Owner must choose and set the `owner_funded` budget via `POST /api/admin/ads-funding-mode`
  (audited) if launching before net income > 0.

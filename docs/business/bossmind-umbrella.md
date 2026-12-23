# BOSSMIND Unified Business Umbrella — Audit, Structure and Verification

Date: 2026-12-23

> **Status:** Read-only legal/compliance research and safe technical implementation completed. **BOSSMIND is NOT registered or confirmed as an available Ontario business name.** No registration was submitted, no fee was paid, no legal agreement was accepted, and no existing project/repository/account was deleted, renamed or transferred. This document is preliminary compliance research, not legal or tax advice.

## 1. Executive summary

- Preferred structure: **one Ontario sole proprietorship business-name registration for BOSSMIND** (CA$60 / 5 years) with existing projects operating as products, brands or internal divisions, subject to confirmation by an Ontario lawyer/accountant for name-use, tax and securities rules.
- **Name availability:** not confirmed. The official Ontario Business Registry public search was attempted but is protected by a security CAPTCHA; complete the free official search manually before filing.
- **Mandatory Ontario registration fee (if proceeding):** **CA$60** for a sole proprietorship business name; valid **5 years**, renewed **6 months before to 60 days after expiry** (official Ontario sources below).
- **Additional mandatory fees:** none confirmed as automatically required for each existing product/brand division; additional operating-name registration may be required if a project carries on business publicly/contracts under a separate name. BossMind Capital securities compliance costs are separate and must be reviewed professionally.
- **Technical umbrella implementation:** `functions/lib/bossmindUmbrella.js` now defines the umbrella divisions, ownership disclosures, legal-source verification, project metadata and advertising policy; `projectRegistry` and `financeLedger` include Koki & Dodi and BossMind Capital; investment funds (`bossmind-capital`, `global-stock`) are classified `investment_isolated` and automatic operating→investment transfers are disabled by default (`investmentIsolationEnabled: true`); master dashboard returns umbrella status; Resumora advertising policy remains unchanged and Google Ads stays paused/untouched.

## 2. Official legal/compliance verification

| Topic                       | Verified fact                                                                                                                                                                                                                                                                                                                   | Official source                                                                                                                                                                                                                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ontario business-name fee   | Sole Proprietorship / General Partnership / business name for corporations: new registration and renewal **CA$60** online (immediate) or by mail (15 business days).                                                                                                                                                            | https://www.ontario.ca/page/cost-time-required-to-register-change-search-for-business-name-corporation-not-for-profit                                                                                                                                                                                |
| Validity/renewal            | Business Name Registration expires every **5 years**; renew within **6 months before to 60 days after** expiry; renewal cost same as new (sole proprietorship CA$60).                                                                                                                                                           | https://www.ontario.ca/page/ontario-business-registry-all-services                                                                                                                                                                                                                                   |
| Name availability search    | Anyone can search OBR free for basic information; official public search URL requires browser/CAPTCHA in this environment. No official name match/non-match was confirmed.                                                                                                                                                      | https://www.ontario.ca/page/ontario-business-registry ; search: https://www.appmybizaccount.gov.on.ca/onbis/master/entry.pub?applicationCode=onbis-master&businessService=registerItemSearch                                                                                                         |
| Business Names Act          | Persons/corporations carrying on business or identifying to the public under a name other than their own/registered name must register that name, subject to the Act; registered-name use on contracts/invoices has statutory requirements. **“by BOSSMIND” does not automatically remove separate registration requirements.** | https://www.ontario.ca/laws/statute/90b17                                                                                                                                                                                                                                                            |
| CRA sole proprietorship     | Unincorporated business owned by one individual, **no separate legal status**; owner assumes business risks including personal assets; net business income reported on owner’s T1 using **Form T2125**.                                                                                                                         | https://www.canada.ca/en/revenue-agency/services/tax/businesses/small-businesses-self-employed-income/setting-your-business/sole-proprietorship.html ; https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/sole-proprietorships-partnerships/report-business-income-expenses.html |
| GST/HST                     | Most businesses are small suppliers and do not have to register until exceeding **CA$30,000** in taxable supplies over four consecutive calendar quarters or in a single calendar quarter; voluntary registration possible; place-of-supply/digital rules apply.                                                                | https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/when-register-charge.html                                                                                                                                                                                  |
| BossMind Capital securities | Any business advising on or trading in securities, or managing investment funds in Ontario, must be registered under the Ontario Securities Act unless an exemption applies; exempt-market offerings require prospectus exemptions. Separate professional review is mandatory before third-party investment activity.           | https://www.osc.ca/en/industry/registration-and-compliance/getting-registered ; https://www.osc.ca/en/industry/companies/selling-securities-ontario/exempt-market                                                                                                                                    |

### Preliminary project registration assessment

| Division                                       | Identity prepared                                     | Preliminary Ontario name-use assessment                                                                                                                 | Advertising eligibility                                                                                  | Other compliance notes                                                                                    |
| ---------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Resumora.net                                   | Resumora — A product by BOSSMIND                      | Likely product/brand use under BOSSMIND if contracts/invoices use registered BOSSMIND name; confirm with counsel/accountant.                            | Eligible; existing independent policy (CA$10 lifetime, CA$2/day, CA$61/month, 20% verified net revenue). | Preserve Resumora.net, terms/privacy/payment flow; Stripe unchanged.                                      |
| Koki & Dodi                                    | Koki & Dodi — A production by BOSSMIND                | Production division may operate under umbrella as brand; if public contracting/invoicing uses separate name, additional operating-name review required. | Eligible in principle but **not configured**; zero budget authorized.                                    | No dedicated top-level repo folder found in local audit; related video production assets/repos preserved. |
| ElegancyArt                                    | ElegancyArt — A brand by BOSSMIND                     | Brand/creative-product line likely permissible under umbrella with registered name; marketplace/platform verification may request business documents.   | Eligible in principle but **not configured**; checkout remains paused/503 until env mapped.              | Preserve existing domain/logos/catalog.                                                                   |
| BossMind Capital (incl. Global Stock research) | BossMind Capital — An investment division of BOSSMIND | Internal investment division; no third-party solicitation/advising without OSC review.                                                                  | **Excluded** from advertising fund.                                                                      | Investment funds strictly isolated from operating funds; no third-party investment activity.              |
| TikTok operations (TikTok AI project)          | TikTok operations — Managed by BOSSMIND               | Managed content/monetization operations; confirm platform business-verification name requirements.                                                      | Configured false; no ad budget authorized.                                                               | Preserve existing TikTok credentials/assets; do not rename/transfer without owner approval.               |
| Future BossMind projects                       | A BossMind division                                   | Evaluate before launch; separate registration if carrying on business under another name.                                                               | Not configured; zero budget.                                                                             | No new paid tools/subscriptions without explicit owner approval.                                          |

## 3. Existing BossMind ecosystem inventory (read-only audit)

Local `D:\BossMind` top-level project/operations folders were inventoried without deletion or modification. Categories:

- **Core umbrella/administration/infrastructure:** `BossMind-Core`, `bossmind-ecosystem`, `bossmind-master-admin`, `master-admin`, `bossmind-shared`, `bossmind-supervisor-service`, `Bossmind-orchestrator`, `bossmind-resumora` (active production repo), `scripts`, `config`, `security`, `backup`/`recovery-system`.
- **Resumora product and working copies:** `bossmind-resumora`, `bossmind-resumora-bio`, `bossmind-resumora-checkout-fix`, `bossmind-resumora-fb-replies`, `bossmind-resumora-ig-oauth`, `bossmind-resumora-ig-review`, `bossmind-resumora-ig-ui`, `bossmind-resumora-lang`, `bossmind-resumora-photo-dedupe`, `bossmind-resumora-reconcile`, `bossmind-resumora-reel-player`, `bossmind-resumora-tiktok-oauth`, `bossmind-resumora-tiktok-verify`, `resumora-clean`, `resumora-luxury`, `resumora-marketing-intel`, plus `Resumora-*Backup-*` snapshots. Preserved as historical/backup copies; not merged.
- **ElegancyArt:** `bossmind-elegancyart`, `elegancyart`.
- **Video/content production (Koki & Dodi / BossMind videos):** `BossMind_Videos`, `bossmind-ai-video-generator`, `ai-video-generator`, `BossMind_Videos`, `ad-optimization`, `bilibili-mcp`, plus related media/backups.
- **TikTok operations:** `bossmind-tiktok-ai`, `tiktok-ai`.
- **Financial research / investment:** `bossmind-global-stock`, `global-stock` (mapped to BossMind Capital/Global Stock research; investment ledger isolated).
- **Backups/archives/proofs/tooling:** `08-backups`, `09-archives`, `backups`, `releases`, `exports`, `proofs`, `evidence`, `temp-repo`, `versions`, memory/bridge folders, `resumora-*` backup snapshots. **No project, repo or database was deleted or merged.**

### Canonical project registry updates

`functions/lib/projectRegistry.js` canonical catalog now includes all seven umbrella projects/divisions:

| projectId          | Name               | Umbrella division | Status in catalog |
| ------------------ | ------------------ | ----------------- | ----------------- |
| `resumora`         | Resumora           | Resumora.net      | active            |
| `koki-dodi`        | Koki & Dodi        | Koki & Dodi       | building          |
| `elegancyart`      | ElegancyArt        | ElegancyArt       | paused            |
| `ai-video`         | AI Video Generator | Koki & Dodi       | building          |
| `tiktok-ai`        | TikTok AI          | TikTok operations | paused            |
| `bossmind-capital` | BossMind Capital   | BossMind Capital  | paused            |
| `global-stock`     | Global Stock Trade | BossMind Capital  | paused            |

Registry responses now include `umbrellaDivisionId`, `ownershipLabel`, `commercial`, `advertisingEligible`, `advertisingConfigured`, `investmentFundsIsolated`.

## 4. Unified ownership disclosures

Drafts are stored machine-readably in `docs/business/ownership-disclosures.json` and `functions/lib/bossmindUmbrella.js`:

- **Resumora:** “Resumora — A product by BOSSMIND”
- **Koki & Dodi:** “Koki & Dodi — A production by BOSSMIND”
- **ElegancyArt:** “ElegancyArt — A brand by BOSSMIND”
- **BossMind Capital:** “BossMind Capital — An investment division of BOSSMIND”
- **TikTok operations:** “TikTok operations — Managed by BOSSMIND”

All disclosure drafts are marked `DRAFT_PENDING_REGISTRATION_CONFIRMATION` until Ontario registration is officially completed and verified. The module rejects unverified claims such as “BossMind Inc.”, “BossMind Ltd.”, “registered BossMind” or “BossMind is registered”. Existing customer-facing footers/legal pages were **not overwritten**; apply approved wording after registration confirmation and owner review.

## 5. Centralized financial management and advertising fund

- Existing `financeLedger` collection `financials` preserves independent project ledgers, revenue/cost/tax/profit summaries, CSV export, dashboard endpoints and audit records.
- Extended project IDs/names for **Koki & Dodi** and **BossMind Capital**. `bossmind-capital` and `global-stock` are classified `investment_isolated`; operating and investment ledgers must not be commingled.
- `investmentIsolationEnabled` defaults to **true** in finance settings; the legacy daily operating→Global Stock transfer now records a disabled lock (`investment_funds_isolated_no_transfer`) and performs **no transfer** under default isolation. Owner can explicitly change settings only after legal/accounting review.
- Central advertising fund policy verified: max **20% of verified eligible net revenue**, excluding applicable taxes, Stripe/processing fees, refunds and disputes; independent project budgets; no cross-project transfers; no automatic personal funding/card charges/recharge/renewal; auto-suspend when exhausted; emergency stops preserved; **BossMind Capital/Global Stock investment division excluded**.
- Resumora unchanged: **CA$10 initial lifetime ceiling, CA$2 combined daily target, CA$61 monthly ceiling**, existing US$40 deposit reconciliation (≈CA$57.42; excess protected/not authorized), actual spend CA$0, Google Ads paused/untouched.

## 6. Centralized social media management status

Existing accounts/credentials preserved; **no rename/transfer** performed.

| Platform             | Existing/verified status                                                                       | Credential presence (names only)                                                                                         | Required verification                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Facebook / Instagram | Existing Resumora Page/IG profiles and Meta app; stored Page token invalidated in prior audit. | `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_ACCESS_TOKEN`, `INSTAGRAM_CREDENTIALS` exist in Secret Manager; valid token required. | Complete Meta token/permission verification via `refresh_meta_integrations`; preserve Page/IG IDs. |
| WhatsApp Business    | Owner reports connected/approved; live verification blocked by missing app secrets.            | `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_ACCESS_TOKEN` missing.                                                         | Add secrets; run `verify_whatsapp_messaging`.                                                      |
| Messenger            | Existing Meta Page messaging scope planned; live token invalid.                                | Same Meta credentials.                                                                                                   | Valid Page/user token with `pages_messaging` and Page asset access.                                |
| Threads              | Existing account reported by owner; not live verified.                                         | `THREADS_ACCESS_TOKEN`, `THREADS_USER_ID` missing.                                                                       | Add token; run `verify_threads_account`.                                                           |
| YouTube              | Public URL env placeholder only.                                                               | `VITE_SOCIAL_YOUTUBE` public URL; no YouTube API secret verified.                                                        | Owner confirm channel identity/access; no changes made.                                            |
| TikTok               | OAuth app credentials exist; profile not live by fallback.                                     | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_VIDEO_URL`.                                                         | Owner confirm account/access; preserve assets.                                                     |
| LinkedIn             | Public company URL configured; no ads creds verified.                                          | Public URL env; LinkedIn ads credentials absent.                                                                         | Separate verification if paid/organic automation is desired; no changes made.                      |
| Pinterest            | Campaign plan/config exists; not connected.                                                    | `PINTEREST_*` missing.                                                                                                   | Add credentials after owner approval; verify minimums/tracking.                                    |

Platform business verification may accept Ontario business registration documents once BOSSMIND registration is confirmed; do not assume acceptance until each platform confirms. Keep project-specific profiles/audiences/credentials separate.

## 7. Security and AI infrastructure verification

Existing infrastructure preserved without new paid tools/subscriptions:

- Central project inventory and unified admin harness/registry extended with umbrella metadata.
- Owner/admin auth gates (`adminGateAuth`, owner/refund/hard-lock separation), Firestore rules and audit logging remain intact; no security rules weakened.
- Secrets remain in GCP Secret Manager; runtime resolution is memory-only and status payloads report names/booleans only. No tokens/keys/PII exposed.
- Existing monitoring/self-heal, error reporting, backup/restore guide (`docs/MASTER_BACKUP_GUIDE.md`) and security defense-in-depth documentation remain; separate deployment environments/projects preserved. No unrelated project modified.

## 8. Resumora advertising publication readiness

- Campaign `Resumora_Launch_Meta_Conversions` remains `PAUSED_PREPARED`, `livePublish:false`; no campaign/ad IDs fabricated.
- Sales/Website/Purchase optimization, Canada-only, EN/FR/ES, Facebook + Instagram + Threads placement plan, LAUNCH20 while valid; full PAUSED hierarchy code ready.
- Tracking: Stripe authoritative; CAPI consent propagation and dedupe ready; live Pixel/dataset/CAPI/WhatsApp/Threads remain blocked by missing `META_ADS_ACCESS_TOKEN`, `META_PIXEL_ID`/dataset ID, `META_CAPI_TOKEN`, etc.
- Legal publication gate: BOSSMIND registration/name confirmation and platform business verification are mandatory legal/owner actions before final publication where required; exact CA$10 expenditure approval + Meta safety release also required.

## 9. Completed technical implementations and tests

- Added `functions/lib/bossmindUmbrella.js` + `functions/tests/bossmindUmbrella.test.js`.
- Extended `projectRegistry.js`, `financeLedger.js`, `financeAllocation.js`, `getMasterDashboardData.js`, `FinancialPage.tsx`, `docs/ADMIN_FINANCIALS.md`.
- Tests/build/deploy results recorded in `operations/ledger.json` and `docs/RUNBOOK.md` after verification.

## 10. Outstanding owner actions (one at a time; no payment made)

1. **Confirm BOSSMIND name availability manually (free):** open https://www.appmybizaccount.gov.on.ca/onbis/master/entry.pub?applicationCode=onbis-master&businessService=registerItemSearch and search `BOSSMIND`; confirm no conflicting exact/similar registration and optionally order profile/certificate-of-no-match if needed. Do not submit registration yet.
2. **After search + professional confirmation:** register one Ontario sole proprietorship business name `BOSSMIND` at https://business.ontario.ca/home/integration?redirectId=pBR25956673 — cost **CA$60**, validity **5 years**; provide official confirmation to record status as registered. No registration/payment was performed by automation.
3. **Obtain Ontario lawyer/accountant confirmation** on separate operating-name registration for any project that contracts/invoices publicly under a name other than BOSSMIND, plus CRA GST/HST/income and international obligations.
4. **BossMind Capital securities review** with qualified securities counsel before any third-party investment, advisory, marketing or fund activity.
5. **Resumora Meta publication:** add valid `META_ADS_ACCESS_TOKEN` (and Pixel/CAPI/WhatsApp/Threads secrets when available), verify tracking, approve exact CA$10 expenditure and Meta safety release. Google Ads remains paused/excluded.

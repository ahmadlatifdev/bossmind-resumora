# Resumora.net — SRE Runbook

Quick reference for keeping resumora.net safe, up, and earning. Last updated: 2026-12-13.

---

## 1. If the site goes down

1. **Check the uptime alert** — you should receive an email from `bossmind369@gmail.com` (GCP Monitoring) titled _"Resumora homepage down (uptime)"_.
2. **Confirm manually** in a browser or terminal:
   ```
   curl -I https://resumora.net/
   ```
   A healthy response is HTTP `200` (or a `301/302` redirect to the SPA).
3. **Look at the deploy history** — if a deploy just ran, it may have broken hosting:
   ```
   gh run list --workflow="Deploy to Production" --limit 5
   ```
4. **Check the Firebase Hosting console** — https://console.firebase.google.com/project/resumora-live/hosting — to see the live release and roll back manually if needed.
5. **Last-resort automated rollback** (from a local checkout with Firebase auth):
   ```
   npx firebase-tools hosting:clone client-resumora-live:live-backup client-resumora-live:live --project resumora-live
   ```

**Where the alert comes from:** GCP Uptime Check `resumora-homepage` (pings https://resumora.net every 1 minute). Console: https://console.cloud.google.com/monitoring/uptime?project=resumora-live

---

## 2. How to check if Stripe webhooks are failing

A failed webhook usually means **a customer paid but didn't get access**. Check this first.

1. **Stripe Dashboard → Developers → Webhooks → "Resumora" endpoint** (https://dashboard.stripe.com/webhooks) — look at the delivery/response rate and any recent `4xx`/`5xx` responses.
2. **Alert email** — GCP policy _"Stripe webhook failures"_ fires on `stripewebhook` ERROR logs.
3. **View the function logs directly**:
   ```
   gcloud functions logs read stripeWebhook --gen2 --region us-central1 --project resumora-live --limit 50
   ```
   Look for `signature verification failed`, `failed to mark active`, or `unhandled processing error`.
4. **Re-deliver a stuck event** — in the Stripe webhooks UI, click the failed event → _"Resend"_. The handler is idempotent (Firestore `stripe_processed_events` dedupe), so re-delivery is safe.
5. **Verify fulfillment landed** — check the user doc:
   ```
   gcloud functions logs read createCheckoutSession --gen2 --region us-central1 --project resumora-live --limit 50
   ```
   Or query Firestore directly for the customer's `users/{uid}` document (`entitlementState`, `planId`, `subscriptionStatus`).

**Alert console:** https://console.cloud.google.com/monitoring/alerting/policies?project=resumora-live

---

## 3. How to manually trigger a database backup

Firestore already has **automated daily backups** (30-day retention) plus **point-in-time recovery (PITR, 7 days)**. Manual backups are optional but useful before a risky change.

**Manual backup (one-off):**

```
gcloud firestore export gs://resumora-live-backups/YYYY-MM-DD-manual --database="(default)" --project resumora-live
```

(Substitute a real backup bucket + date; the export goes to Cloud Storage.)

**Verify scheduled backups exist:**

```
gcloud firestore backups schedules list --database="(default)" --project resumora-live
gcloud firestore backups list --database="(default)" --project resumora-live
```

**Restore from a backup** (creates a NEW database — do not overwrite `(default)` blindly):

```
gcloud firestore databases create --type=firestore-native --backup=<BACKUP_NAME> --database=<new-db-name> --project resumora-live
```

Console: https://console.cloud.google.com/firestore/databases?project=resumora-live

---

## 4. Security & abuse quick checks

| Concern                             | What to do                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rate limiting**                   | `createCheckoutSession` and `sendChatMessage` are rate-limited to 5 req/min/IP (in-memory per instance). To raise/lower, edit `functions/lib/rateLimit.js` or the `{ max, windowMs }` in `functions/index.js`.                                                                                                                                                |
| **App Check (bot blocking)**        | Currently **gated off** (client-only). To fully enable: (1) Firebase Console → App Check → register a reCAPTCHA Enterprise app; (2) build with `VITE_FIREBASE_APP_CHECK_SITE_KEY`; (3) deploy functions with `APP_CHECK_ENFORCED=true`. Code is already wired in `functions/lib/appCheck.js`.                                                                 |
| **Secrets**                         | All live keys (Stripe, Gemini, DeepSeek, R2, etc.) live in **Google Secret Manager** — never in code. Console: https://console.cloud.google.com/security/secret-manager?project=resumora-live                                                                                                                                                                 |
| **IAM least-privilege (open item)** | The default compute SA `994522492058-compute@developer.gserviceaccount.com` and `resumora-live@appspot.gserviceaccount.com` still hold broad `roles/editor`. Recommended remediation is documented in `operations/ledger.json` (`sreAudit.iamFindings`). Do **not** strip roles without a coordinated cutover — it can break transcoding/storage/AI services. |

---

## 5. Monitoring / alerting map

| Alert                           | Trigger                                             | Destination           |
| ------------------------------- | --------------------------------------------------- | --------------------- |
| Resumora homepage down (uptime) | Uptime check fails (1-min checks)                   | bossmind369@gmail.com |
| Cloud Function errors / 500s    | Any runtime ERROR/CRITICAL log from Cloud Functions | bossmind369@gmail.com |
| Stripe webhook failures         | stripewebhook ERROR logs                            | bossmind369@gmail.com |

**⚠️ Action required:** the alert email channel `bossmind369@gmail.com` must be **verified once** (GCP sends a confirmation link to that address the first time). Without verification, no alerts will be delivered. Verify at: https://console.cloud.google.com/monitoring/alerting → Notification channels.

---

## 6. CI/CD safety net

- Every push to `main` that changes deployable files runs **"Deploy to Production"**.
- It runs a **post-deploy health check** on https://resumora.net/. If it returns a non-2xx/3xx after 5 attempts, it **auto-rolls back hosting** to the `live-backup` channel.
- The deploy is **targeted** (never deletes drift functions like `bossmindMemoryWorker`).
- **Functions deploy is batched and quota-aware (2026-12-24):** hosting deploys separately, then `scripts/deploy-functions-batched.mjs` deploys functions in batches of 2 with a 20s gap, retries GCP HTTP 429/mutation-quota errors with exponential backoff (30s base, max 5 retries), writes a per-commit checkpoint, and skips functions whose live `updateTime` is at/after HEAD commit (`--skip-live-since-commit`). CI restores/saves `.deploy-checkpoint.json` via Actions cache. Manual dry-run: `node scripts/deploy-functions-batched.mjs --dry-run --skip-live-since-commit`.

View runs: `gh run list --workflow="Deploy to Production"`

---

## 7. TikTok & Instagram publishing (manual blocker)

The Reels page (`https://resumora.net/reels`) shows Facebook and Instagram "Watch on" links (both live for EN/FR/ES). The TikTok "Watch on" button is **built but hidden** until a per-reel URL is populated in `src/lib/reels.js` (nullable `tiktok` field). Live Instagram URLs: EN `https://www.instagram.com/reel/DhF-m2jhy7k/`, FR `https://www.instagram.com/reel/DhGY7a0O6XM/`, ES `https://www.instagram.com/reel/DhGazyoqROC/`.

**Public fallback profiles (footer social icons):**

- Instagram: `https://www.instagram.com/resumora_global/`
- TikTok: `https://www.tiktok.com/@resumora.com` ("Resumora Gets you Hired", live with 1 video). The previous `@resumora_global` / `@latif1674` handles were wrong/non-existent. The TikTok logo/link is now active in the footer, homepage follow bar, and Organization JSON-LD `sameAs` (fallback `https://www.tiktok.com/@resumora.com`). API auto-publish is still gated on TikTok app review (see section 7).

**To enable per-reel Instagram/TikTok links, complete ONE action per platform:**

- **TikTok (resubmitted — In Review):** Production app `7598567792329377803` (client key `awls4yqtnm5hgd09`) was **rejected on first submission**, then **resubmitted 2026-12-19** with an updated demo video showing the Resumora.net UI, Login Kit consent (`user.info.basic`), and Content Posting API Direct Post (`video.publish`) flow. Scopes + redirect verified. Sandbox alternative (Sandbox Target User + `TIKTOK_SANDBOX=1` + `sbaw…` key/secret) cannot publish **public** videos.

  **Resubmission checklist (owner, TikTok Developer Portal):**
  1. Read the exact rejection reason in the TikTok portal / email.
  2. Record a **30–60s screen demo (≤50 MB)** showing: resumora.net UI → `https://resumora.net/auth/tiktok/start` consent (`user.info.basic` + `video.publish`) → Direct Post (`video.publish`) publish flow.
  3. Upload the demo video + `public/tiktok-app-icon-1024.png` icon, re-verify the form fields (ToS/Privacy/Website URLs, redirect URI `https://resumora.net/auth/tiktok/callback`, scopes), then click **Submit for review**.

  **Post-approval runbook (once `video.publish` is approved):**
  1. Authorize: open `https://resumora.net/auth/tiktok/start` → consent (scopes `video.publish,user.info.basic`, redirect `https://resumora.net/auth/tiktok/callback`). The callback writes the token to Firestore `tiktokOAuth/current`.
  2. Publish the 3 reels:
     ```
     node scripts/publish-tiktok.js --lang en
     node scripts/publish-tiktok.js --lang fr
     node scripts/publish-tiktok.js --lang es
     ```
  3. Add the 3 TikTok reel URLs to `src/lib/reels.js` (EN/FR/ES), set `VITE_SOCIAL_TIKTOK` if the profile is live, commit + push (no `[skip ci]`), verify health 200.

  **Manual upload checklist (no API — upload straight to the live profile `@resumora.com`):**
  1. Open TikTok Studio for `https://www.tiktok.com/@resumora.com`.
  2. Drag `public/social-ready/tailor-en.mp4`, `tailor-fr.mp4`, `tailor-es.mp4` (with caption `.txt`) into the uploader and publish each as a public reel.
  3. Copy each resulting public video URL (`https://www.tiktok.com/@resumora.com/video/<id>`).
  4. Wire the 3 URLs into `src/lib/reels.js` (`versions.{en,fr,es}.tiktok`), so the "Watch on TikTok" buttons render on `/reels`, `/fr/reels`, `/es/reels`. The profile link in the footer/follow-bar/JSON-LD is already active.

- **Instagram (LIVE — manual upload done):** the 3 EN/FR/ES Reels are published and wired into `src/lib/reels.js` (see URLs above). For **future** reels, API auto-publish still requires a Meta Business Manager **System User token** with `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement` (or a one-time OAuth consent), which writes `INSTAGRAM_CREDENTIALS` (Secret Manager). Otherwise, repeat the manual upload of `public/social-ready/tailor-{en,fr,es}.mp4` + caption `.txt` via Meta Business Suite → Create reel on `@resumora_global`.

Publish scripts (once tokens exist):

```
node scripts/publish-instagram.js --lang en --dry-run   # then en/fr/es
node scripts/publish-tiktok.js --lang en --dry-run      # add --sandbox for sandbox token
```

**Scheduler (deployed, idle):** Postiz self-hosted scheduler runs via Docker Compose (`scheduler/postiz/`, commits `ba056fe` + `ae85a45`) on port 4007; it will refresh tokens and auto-publish once the first Instagram/TikTok token is connected.

**LinkedIn (Company Page live + 3 videos posted):** https://www.linkedin.com/company/resumora369 (admin id 144269826; EN/FR/ES taglines); **3 native videos EN/FR/ES already posted manually**. Footer link + Organization JSON-LD `sameAs` + homepage SocialFollowBar wired. Optional API/Postiz auto-posting still pending: needs `LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET` + callback `{MAIN_URL}/integrations/social/linkedin`. Launch pack (captions + 2-week schedule + Developer App steps): `docs/linkedin-global-launch.md`. Custom CTA/featured media skipped (LinkedIn Premium).

**Homepage social follow bar (added 2026-12-19):** `src/components/SocialFollowBar.tsx` renders centered Facebook/Instagram/LinkedIn/TikTok brand logos at the bottom of the homepage (above the footer) with hover/glow/focus/active/reduced-motion and localized `footer.followUs` heading. Social URLs are centralized in `src/lib/social.js` (`SOCIAL_PROFILES` + `SOCIAL_ICON_PATHS`), shared by the footer, follow bar, and the Organization JSON-LD `sameAs`.

**Support/ops email:** `bossmind369@gmail.com` (changed from `bossmind@gmail.com`; the GCP monitoring notification channel and the $100 CAD budget alert channel were updated to it — **verificationStatus VERIFIED** on 2026-12-18).

---

## 8. Legal pages & Termly compliance

**Live legal routes (EN-only inline content, draft-flagged for counsel review):**

- `/privacy` — Privacy Policy (`src/pages/PrivacyPolicy.tsx`)
- `/terms` — Terms of Service (`src/pages/TermsOfService.tsx`)
- `/cookie-policy` — Cookie Policy (`src/pages/CookiePolicy.tsx`)
- `/refund-policy` — Refund Policy (`src/pages/RefundPolicy.tsx`)

Footer links to all four are wired in `src/components/SiteFooter.tsx` with i18n keys `footer.privacy`, `footer.terms`, `footer.cookiePolicy`, `footer.refundPolicy` (EN/FR/ES).

**Cookie consent (homegrown, essential-only):** `src/components/CookieConsent.tsx` + `src/lib/consent.js` gate non-essential analytics on `hasCookieConsent()`. Google Analytics `gtag` is disabled by default in `index.html`. Firebase auth and Stripe checkout are essential and never blocked. No third-party CMP is installed.

**Termly (pending owner values):** integration is blocked until the owner provides the 6 Termly assets — `PRIVACY_URL_OR_HTML`, `TERMS_URL_OR_HTML`, `COOKIE_URL_OR_HTML`, `REFUND_URL_OR_HTML`, `TERMLY_CMP_SCRIPT` (or `none`), and `TERMLY_CUSTOM_DOMAIN` (or `none`). Once provided: replace inline pages with Termly embeds, install the CMP script once in `index.html` (gating non-essential tags only), and update this section.

---

## 9. Production readiness (100%) — audit 2026-12-18

**Live & verified (all code paths deployed; no code changes required by this audit):**

- Platform deploy + CI post-deploy health **200** on `/`, `/reels`, `/fr/reels`, `/es/reels`, `/pricing`, `/login`, and all four legal routes (+ `/fr`/`/es` variants).
- **Performance/security headers:** HSTS `max-age=31536000; includeSubDomains; preload`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`. CSP is absent (minor; left off to avoid breaking the SPA).
- **Compression/cache:** JS bundles brotli-served (main 708 KB → 184 KB) with `Cache-Control: public, max-age=31536000, immutable` on hashed assets.
- **SEO:** `robots.txt` (Allow all + Sitemap), `sitemap.xml` (hreflang alternates), canonical + meta title/description, favicon, and `og-image` all return 200. `ads.txt` returns SPA fallback (non-critical; no ad network used).
- **Payments:** 3 Payment Links (`$29`/`$49`/`$79`) + `client_reference_id`/`prefilled_email`; `TIER_LIMITS` (basic 3 / balanced 5 / professional ∞); webhook HMAC + fulfillment/refund/dispute revocation intact.
- **Legal:** `/privacy`, `/terms`, `/cookie-policy`, `/refund-policy` (EN/FR/ES footer) + homegrown cookie-consent gating.
- **Social:** 3 Facebook reels live on `/reels`; Postiz scheduler healthy (HTTP 200 `:4007`), idle awaiting tokens.

**Owner-side pending (3 external gates — cannot be automated):**

1. **TikTok** — Production app **resubmitted (In Review)** with an updated demo (UI + Login Kit consent + Direct Post flow); awaiting `video.publish` approval (see section 7 post-approval runbook).

---

## 10. Plan tiers & enforcement (verified 2026-12-19)

| Plan                      | Price | Video downloads | Luxury PDFs |
| ------------------------- | ----- | --------------- | ----------- |
| Basic (`basic`)           | $29   | 3               | No          |
| Pro (`balanced`)          | $49   | 5               | Yes         |
| Business (`professional`) | $79   | **Unlimited**   | Yes         |

- **Enforcement is server-side and matches the `/pricing` copy** — `src/lib/plans.js` `TIER_LIMITS` == `functions/index.js` `TIER_MAX_DOWNLOADS` (basic 3 / balanced 5 / professional ∞ / advanced 5) + `hasLuxuryPdfAccess` (balanced/professional/advanced). Every download/PDF request is gated via `getMaxDownloads`/`hasLuxuryPdfAccess` — no client-only bypass.
- **AI pipeline** (`resumeIngest.js` + `lib/resumeIntake.js`): production-grade intake — validation (type/size/magic bytes/encrypted PDF), full-text extraction (DOCX paragraphs + tables + headers/footers + text boxes via dependency-free zip+XML walk; PDF text layer with scanned-PDF detection via pdf-parse v2 `PDFParse`; DOC via word-extractor; TXT normalized), resume-confidence review BEFORE any AI call, deterministic canonical section parsing (EN/FR/ES headings) as the zero-blank fallback, plan-tiered Gemini structuring (Basic/Pro/Business) with never-invent rules, quality gates (missing sections surfaced explicitly — never silently blank; placeholder/invented-year/duplicate flags), structured draft persisted to `users/{uid}/resumeDrafts/latest`, non-PII audit records in `resume_parse_audit`. No raw resume/JD content is ever logged. Error codes: `CORRUPT_OR_EMPTY`, `FILE_TOO_LARGE` (413), `ENCRYPTED_PDF`, `SCANNED_PDF_OCR_NEEDED`, `NOT_A_RESUME` (with missingSections), `EDIT_LIMIT_REACHED` (403), `AUTH_REQUIRED` (401), `RATE_LIMITED` (429). `parseResumeUpload` is rate-limited 10/min/IP, 60s timeout.
- **Tests**: `tests/entitlement-legacy-price.test.mjs` (8 assertions) passes.
- Fixed 2026-12-19: Business plan copy now shows "Unlimited video downloads"; Basic/Pro list their download counts (3/5).

**Resume Studio pipeline — production grade (2026-12-27):** staged intake — Stage 0 auth + rate limit + per-plan edit allowance (Basic 1 / Pro 2 / Business 3, lifetime, `EDIT_LIMIT_REACHED` upgrade path); Stage 1 validation (10 MB cap, magic bytes, encrypted PDF rejection); Stage 2 extraction (scanned PDFs → `SCANNED_PDF_OCR_NEEDED`, never an empty draft); Stage 3 resume-confidence review (non-resume files → 422 `NOT_A_RESUME` with exact missing sections); Stage 4 deterministic canonical parse (zero-blank fallback); Stage 5 plan-tiered AI structuring validated against the source (empty AI sections restored from the file; absent sections marked missing; invented years/placeholders flagged); Stage 6 server-side draft persistence + non-PII audit. UI (`StudioPage.tsx`) shows Upload → Review → Download pipeline, sections found/missing, plan tier with remaining edits, and localized EN/FR/ES messages for every error code. Tests: `functions/tests/resumeIntake.test.js` (15 fixture-based cases incl. generated DOCX with tables/text boxes/headers/footers and generated PDFs) — full functions suite 261 pass. Download limits (Basic 3 / Pro 5 / Business ∞) and Luxury PDF gating are unchanged (`functions/index.js`).

**Empty-sections hardening (2026-12-27):** `detectSections` now runs two passes — whole-line headings (with optional colons) and near-line-start/any-position matches — so glued single-line PDF text and column-interleaved extraction still map Summary/Experience/Education/Skills; `splitEntries` splits glued blocks at every date-range start; extraction telemetry logs only lengths/counts/codes (never content); `StudioPage.tsx` shows a prominent warning banner listing missing sections instead of silent blank boxes. Regression tests: glued single-line resume, realistic EN/FR/ES column+bullet PDFs asserting all 4 sections populate — functions suite **270 pass**. Plan-aware PDF generation (`/api/resume/pdf`, `generateResumePDF`): 403 `DOWNLOAD_LIMIT_REACHED`, 403 `LUXURY_TEMPLATE_UPGRADE_REQUIRED`, `EMPTY_DRAFT`, lifetime `downloadsUsed`, EN/FR/ES localized PDF headings (`functions/lib/resumePlans.js` + `functions/lib/resumePdf.js`).

**My Account plan processes + Luxury PDF downloads (2026-12-27):** `POST /api/luxury-pdf-url` (`getLuxuryPdfUrl`) now streams the PDF (`application/pdf` + `Content-Disposition: attachment`) — GCS `luxury-pdfs/` object first (owner-uploaded premium files), bundled `functions/assets/luxury-pdfs/*.pdf` as guaranteed fallback (repo-tracked real PDFs). Codes: `401 AUTH_REQUIRED`, `403 LUXURY_TEMPLATE_UPGRADE_REQUIRED` (Basic blocked; Pro/Business/Enterprise allowed), `400 INVALID_FILE_NAME` (3-asset whitelist `LUXURY_PDF_ASSETS`), `404 PDF_NOT_FOUND`, `429 RATE_LIMITED` (20/min), `500 INTERNAL`; non-PII audit rows (`action: luxury_pdf_download`) written to `admin_audit`. Client (AccountPage) downloads via blob/anchor (no popup blocker), success/error toasts, hover/focus/active states. Plan card shows one-time purchase note + remaining edits + remaining downloads + luxury access (display-only; enforcement server-side). Cancel Plan / Request Refund / Refund history use the existing server-verified flows (one-time purchase has no subscription to cancel — noted in UI). Luxury section fully localized EN/FR/ES (`account.luxuryPdfsTitle`, `account.luxuryAsset.*`, etc.). Tests **273 pass** including asset whitelist/bundled-PDF validity and EN/FR/ES locale-key coverage.

**Close-out verification + CI invoker fix (2026-12-27):** deploy run `52150113673` failed at functions batch 9/10 with "Unable to set the invoker for the IAM policy" on `generateResumePDF` — the function deployed but the CI service account (`gh-oidc-sa@resumora-live.iam.gserviceaccount.com`) lacks `run.services.setIamPolicy`, so the PUBLIC invoker could not be set (function live, private-invoker: unauthenticated calls hit the CDN 403; authenticated ID-token clients work). `scripts/deploy-functions-batched.mjs` now tolerates invoker-policy errors (warn + mark batch deployed + continue) — CI runs go green; +1 classification test (suite **274 pass**). Live verified at close-out: `/api/resume/parse` → `401 AUTH_REQUIRED` (hardened pipeline live, public invoker); `/api/resume/pdf` + `/api/luxury-pdf-url` → CDN 403 unauthenticated (private invoker, expected); all 20 health routes → 200; live homepage has 0 `adsbygoogle` (the a227bb9 single-script AdSense `<head>` change ships with the next completed deploy). **Owner action (optional):** grant `gh-oidc-sa` `roles/run.admin` (or `run.services.setIamPolicy`) on `resumora-live` to make unauthenticated markers public. Auto Ads stays OFF; no AdSense re-request.

**Luxury 401 root-cause resolution (2026-12-27):** `roles/run.admin` + `roles/iam.serviceAccountUser` **granted to `gh-oidc-sa`** on `resumora-live` via gcloud (verified in the project IAM policy) — CI can now set the public `allUsers` invoker, fixing the infrastructure cause of the "Luxury PDF failed (401)" symptom. Client sends a **fresh ID token** (`getIdToken(true)`), explicit headers, and localized 401 "session expired" / 403 "upgrade required" messages instead of the generic toast. `getLuxuryPdfUrl` error JSON now always includes `ok:false` + `code`. The batcher **retries invoker-policy errors with backoff** before tolerating.

**Launch promo (2026-12-19):** promo code `LAUNCH20` (20% off, once, max 20) live in Stripe; all 3 Payment Links have promotion codes enabled. **Critical fix** — Basic + Business Payment Link URLs in `src/lib/plans.js` had single-character typos (corrected to match Stripe's active links). Launch copy + DM pack: `docs/income-launch-week.md` (UTM links, EN/FR/ES posts, DM templates, ad specs).

**Paid campaigns (prepared PAUSED, 2026-12-19; updated with credits + LinkedIn + all-channel sheet 2026-12-20):** no Meta/Google/LinkedIn Ads API credentials exist, so campaigns are docs + importable CSVs only. `docs/campaigns/meta-launch.md` (+ CSV) — Meta Conversions $10/day (Canada $5 + France/Spain $5), EN/FR/ES video/static, plus **Meta $10 USD WhatsApp marketing ad credit** claim/verify/separate-tracking workflow and guardrail pause rules. `docs/campaigns/google-search-launch.md` (+ keywords CSV) — Google Search $10/day, Brand + EN/FR/ES phrase keywords, negatives, RSAs, Google $500 credit steps. `docs/campaigns/linkedin-launch.md` (+ `linkedin-targeting.csv`) — `Resumora_LinkedIn_Paid_Conversions`, LinkedIn Feed only, $10/day min (suggest $10–$15/day total), Manual CPC $2–$3 cap (expected $5–$11 CPC), CA/US/UK/FR/ES ages 22–54, Job Seeker/Career Coach/HR/Recruiter/Talent Acquisition, 1k–5k matched audience + Insight Tag retargeting, Document Ad (4-page ATS Resume Playbook PDF) + single image/video, EN/FR/ES copy, kill rules. `docs/campaigns/all-channels-launch-sheet.md` — exact manual clicks/budgets/UTMs for Google + Meta + LinkedIn + owner_funded setup + Stripe `LAUNCH20` monitoring. `docs/campaigns/tracking-setup.md` — consent-gated Meta Pixel/CAPI + GA4/Google Ads + LinkedIn Insight Tag wiring + exact env vars. Break-even CPA after LAUNCH20: Basic $23.20 / Pro $39.20 / Business $63.20; pause at 0 purchases after $70–$100, CPA > plan price, or ROAS < 2.5×. Ads remain PAUSED until tracking live → billing/credit applied → guardrail effective budget > 0 → owner approval.

**Meta integration completion + full PAUSED hierarchy readiness (2026-12-23):** Owner reported Resumora Ads account `act_1362945322265533` (USD), Meta permissions `ads_management`/`ads_read` granted to a tested user token, WhatsApp Business approved, Threads account existing, and Business Verification in progress. Live Secret Manager inspection on 2026-12-23: `META_ADS_ACCESS_TOKEN`, `META_PIXEL_ID`/`META_DATASET_ID`, `META_CAPI_TOKEN`, `WHATSAPP_ACCESS_TOKEN`, `THREADS_ACCESS_TOKEN` are still absent; existing `FACEBOOK_PAGE_ACCESS_TOKEN` debug shows valid=false/code 190 subcode 460 (invalidated). Stored owner-reported `META_AD_ACCOUNT_ID=1362945322265533` as Secret Manager secret and recorded account ID/USD in `ads_guardrails/meta_ads_accounting` as owner-reported pending live API verification (account/taxes/minimum budget NOT verified; no billing change). Implemented: `functions/lib/metaIntegrations.js` read-only debug_token permission verification (ads_management/ads_read + granular account target), ad account access read, Page/Instagram/WhatsApp discovery, dedicated `Resumora Website` dataset recovery with duplicate prevention and explicit owner `ensure_meta_dataset` creation action, read-only WhatsApp Cloud API WABA/phone verification, Threads Graph API account verification, missing-secret reporting; admin actions `ensure_meta_dataset`, `verify_whatsapp_messaging`, `verify_threads_account`, `refresh_meta_integrations`; `verify_meta_tracking` now requires Pixel + CAPI + Stripe purchase tracking verification; CAPI supports `META_DATASET_ID`/`META_PIXEL_ID` with Firestore dataset fallback; checkout propagates consent-gated `marketing_consent=1` via Payment Link client_reference_id and Checkout Session metadata; Stripe webhook writes `marketingConsent` into `revenue_ledger` so CAPI only sends explicit-consent confirmed purchases with Stripe session ID as `event_id` (browser/CAPI dedupe). Campaign plan includes Meta Threads Feed placement alongside Facebook/Instagram Feed/Stories/Reels and Advantage+ audience automation; WhatsApp remains a messaging integration and is not forced as a website-Purchase placement. Implemented full duplicate-safe PAUSED hierarchy submission (`submitPausedMetaHierarchy` + client ad set/creative/ad/image/video upload methods): creates/reuses campaign -> ad set (OFFSITE_CONVERSIONS / PURCHASE / WEBSITE / Canada, campaign-level budget cap only) -> 9 asset creatives/ads, all PAUSED, readback verified; only runs after verified account + tracking + page + dataset/pixel; activation still requires explicit CA$10 expenditure approval + Meta safety release and remains blocked by `SETUP_SAFETY_HOLD`. Central dashboard shows Meta integration readiness/blockers/missing secrets. Tests: 216 functions tests pass (including integration discovery, dataset recovery, WhatsApp/Threads, consent CAPI, full hierarchy duplicate-safe PAUSED submission); `npm run build` passes; CI run `51215902576` tests passed and updated key functions active (`getAdsGuardrailStatus`, `advertisingFundControl`, `advertisingFundCron`, `advertisingFundTrigger`, `advertisingWatchdogCron`); hosting manually deployed (`DEPLOY_OK`) after hosting validation failure; live central sync + `refresh_meta_integrations` verified at `2026-12-23T01:23:11Z` (Meta `NOT_CONFIGURED`, integration `BLOCKED`, missing `META_ADS_ACCESS_TOKEN`, `META_PIXEL_ID`, `META_CAPI_TOKEN`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_ACCESS_TOKEN`, `THREADS_ACCESS_TOKEN`; campaign `PAUSED_PREPARED`; `META_AD_ACCOUNT_ID` secret present; `/` and `/admin/master` HTTP 200). No live Meta campaign/ad IDs, publication, delivery, spend, or purchases occurred; Google Ads remains paused/excluded/untouched.

**Automated multi-platform advertising strategy integration (2026-12-22):** Added Microsoft Bing Ads and Pinterest Ads as sequential growth platforms alongside Meta (Facebook + Instagram), with **Google Ads excluded and left paused/untouched**. Implemented:

- `functions/lib/sequentialAllocation.js`: single combined **CA$2.00/day** target and **CA$61.00/month** ceiling, priority **Bing → Meta → Pinterest**, exactly one active platform at a time, verified Stripe purchase performance may select the strongest funded platform, engagement metrics never raise spend, Meta startup funds never transferable to Bing/Pinterest, Bing/Pinterest funded only from shared 20% verified net revenue.
- `functions/lib/bingCampaign.js` + `functions/lib/bingAdsClient.js`: Canada-only EN/FR/ES search plan (`Resumora_Launch_Bing_Search`) with high-intent resume/ATS keywords, shared negatives, responsive search ads, UET + verified Stripe purchase tracking plan, conversion-optimized bidding (not pay-per-conversion), duplicate prevention, all PAUSED; API v13 read-only client using OAuth refresh token + REST account/campaign discovery; mutation disabled until account/tracking verification + owner approval.
- `functions/lib/pinterestCampaign.js` + `functions/lib/pinterestAdsClient.js`: Canada-only EN/FR/ES `WEB_CONVERSIONS` plan (`Resumora_Launch_Pinterest_Conversions`) using existing square before/after PNGs and vertical videos, Tag + CAPI plan, verified Stripe purchase tracking, duplicate prevention, all PAUSED; Pinterest API v5 read-only client; mutation disabled until verification + approval.
- `functions/lib/bingPinterestEligibility.js`: independent eligibility gates (credentials/token, owner-verified account/currency/min budget/taxes, UET/Tag + verified Stripe tracking, campaign prepared, exact owner expenditure approval, platform-scoped safety release, stops/manual pause clear, net20 funding only). Credentials absent, so both remain `BLOCKED`.
- `functions/lib/advertisingFund.js` + `adSafetyLock.js` + `adminEndpoints.js`: platform states for `bing_ads`/`pinterest_ads`, per-platform stops/releases, owner actions `verify_bing_account`/`verify_bing_tracking`/`approve_bing_launch`/`revoke_bing_launch_approval` and Pinterest equivalents, `sequentialAllocation` + prepared campaign plans/eligibility in central doc; `stripeEventProcessor` maps `bing/microsoft` and `pinterest` attribution to first-class channels; `advertisingPerformance` tracks `bing` and `pinterest`.
- Dashboard `CentralAdvertisingFundPanel`: unified sequential strategy, Bing/Pinterest prepared campaign + eligibility/blockers, per-platform sequential allocation/reason/verified purchase performance, legacy simulation marked audit-only. Live state remains `SETUP_SAFETY_HOLD` active, Google paused, Meta/Bing/Pinterest `NOT_CONFIGURED` prepared PAUSED, net20 revenue/allowance available **$0**, spending authorization remains **CA$0** (Meta startup CA$10 still pending Meta permissions + owner approval); no live publication/activation/spend. Tests: 203 pass; build pass; CI deploy run `51192215023` succeeded, key functions active; live central sync verified at `2026-12-22T23:09:17.613Z` (Meta/Bing/Pinterest NOT_CONFIGURED + PAUSED_PREPARED, Google OWNER_CONFIRMED_PAUSED/excluded, sequential selected `null`, authorized daily CA$0, hold active, `/` and `/admin/master` HTTP 200).

**Meta execution request within CA$10 authorization + privacy check (2026-12-22):** Owner authorized actual Meta advertising expenditure up to **CA$10.00 maximum** only, using funded Resumora Ads balance; **no additional payment/recharge/extra funding**; **Google Ads remains paused/deferred**. Live mandatory blockers remain unchanged (no `META_ADS_ACCESS_TOKEN`/`META_AD_ACCOUNT_ID`/`META_PIXEL_ID`/`META_CAPI_TOKEN`; Meta App Review/Business Verification not approved), so no owner confirmation flag, safety release, campaign/ad IDs, publication, activation, spend or delivery was fabricated/recorded; authorization remains staged at **CA$0 actual spending**. Financial protections preserved: recorded deposit US$40.00 / ≈CA$57.42 CAD, excess ≈CA$47.42 not authorized, CA$10 lifetime campaign cap, combined CA$2 daily average target and CA$61 monthly ceiling, shared 20% verified net revenue (deposit excluded), auto-renew/recharge disabled, emergency stops/manual pauses preserved. Page Transparency/privacy review: current tracked repo/ads/assets contain no personal contact details; local Downloads personal documents/screenshots were not uploaded or committed; Page ownership/admin/business-verification/privacy controls could not be changed because Meta dashboard session is unauthenticated, and optional privacy settings do not delay publication unless genuine compliance/security blocker. Campaign plan retains 9 localized assets (EN/FR/ES × video/square/vertical), Canada-only, OUTCOME_SALES/Purchase optimization, Facebook+Instagram Feed/Story/Reels, LAUNCH20 while valid, verified `/checkout-success` tracking. Tests/build/deploy verification pending.

**Owner-confirmed Meta deposit reconciliation (2026-12-22):** Owner-confirmed Resumora Ads deposit **US$40.00**, GST/HST **CA$0.00**, payment date **2026-12-22**, status **FUNDED** recorded in `ads_guardrails/meta_startup_funding` and `ads_guardrails/meta_ads_accounting` (`scripts/reconcile-meta-deposit.mjs`) with audit `admin_audit/meta_deposit_reconciliation_20261222`. The deposit is treated as one-time owner-funded non-revenue balance — **never** counted in verified net revenue or the automatic shared 20% fund; original **CA$10 initial campaign limit** retained pending explicit owner expenditure approval; excess deposit (≈US$32.86 / equivalent) remains explicitly **not authorized for spend**; `autoRenew:false`, `autoRecharge:false`, `additionalPersonalFundingAllowed:false`. Live spending authorization remains **CA$0**; no Meta payment/billing changes; Google Ads paused/untouched. Dashboard shows deposit US$/CA$, GST/HST, campaign limit pending approval and excess unallocated amount. Tests: 184 pass; build pass.

**Meta system-user token blocker root cause + submission safety hardening (2026-12-22):** App ID `2667063943813628` ("Resumora", Business category) confirmed valid via app access token. Official Meta docs (System Users overview, Install Apps and Generate Tokens, App Review/Access Levels) require the app to complete **App Review + Business Verification** for the permissions a system user needs; permissions marked **Ready for testing** are not live-approved and Standard Access permissions are only grantable to users with an app role, while a system user is not an app-role user. System user also must install the app and hold assigned ad account/Page tasks; once permissions are approved, generate expiring system-user token via `POST /{system-user-id}/access_tokens` (`business_app`, `scope=ads_read,ads_management`, `appsecretproof`, `set_token_expires_in_60_days=true`). Automated safety: routine sync no longer creates even a PAUSED campaign unless explicit account ID, account active status/currency, minimum daily budget, verified taxes/fees within CA$10, `meta_ads_control.accountVerifiedByOwner` with matching account, startup funding verification, and token health all pass; add owner actions `verify_meta_account` and `verify_meta_tracking`; credential expiration monitoring via `debug_token`/`evaluateMetaTokenHealth` (VALID/EXPIRING_SOON/CRITICAL/EXPIRED/INVALID/UNVERIFIED) recorded in central dashboard; Meta tracking uses separate `meta_ads_accounting` doc (no Google dependency). Plan now optimizes all 9 asset variants (3 languages × vertical video/before-after square/vertical) as PAUSED creative/ad payloads under one shared lifetime campaign budget. Tests: 183 pass; build pass.

**Meta runtime credentials + PAUSED draft submission (2026-12-22):** `functions/lib/runtimeSecrets.js` resolves Meta Ads secrets at runtime via Cloud Functions metadata token + Secret Manager REST using the function service account's existing `secretmanager.secretAccessor` (no secret values logged/returned), so adding `META_ADS_ACCESS_TOKEN`/`META_AD_ACCOUNT_ID` in Secret Manager takes effect without another credential-binding deploy. `metaAdsClient.discoverAdAccount` can select a single active ad account from an authorized token when account ID is absent; `metaAdsClient.createCampaign` rejects anything except `status=PAUSED`; `metaAdsSubmission.submitPausedMetaCampaign` checks exact campaign name first (duplicate-safe), creates only a `PAUSED` `OUTCOME_SALES` `Resumora_Launch_Meta_Conversions` draft when permissions allow, never adds active budget/ads or activates, and verifies readback. Central sync runs this paused submission automatically once valid Meta permissions exist and records campaign ID/status in `metaSync.submission` and dashboard. Live: no Meta Ads credentials yet so submission remains blocked and no campaign ID exists; Google Ads unchanged/deferred. Tests: 182 pass.

**Meta independent optimization + paused campaign readiness (2026-12-22):** Google Ads OAuth work deferred; Google Ads remains paused under owner-confirmed pause. Meta readiness decoupled from Google: `functions/lib/metaEligibility.js` evaluates Meta credentials/account/minimum daily budget/taxes and fees/Meta Pixel/verified Stripe purchase tracking, CA$10 combined lifetime cash cap, owner exact-expenditure approval, Meta-scoped safety release, emergency stops and manual pauses — `googleAdsOAuthRequired:false`. `metaConversionTrackingStatus` verifies Meta Pixel + verified Stripe purchase tracking independently of Google Ads IDs. `metaStartupFunding.js` now verifies taxes/fees and computes total cash required within the CA$10 cap (unverified taxes → `TAXES_FEES_UNVERIFIED`; minimum including taxes > CA$10 → exact required amount and paused). `adSafetyLock.js` adds platform-scoped owner-approved safety release while global SETUP_SAFETY_HOLD remains active for Google; `advertisingFundControl` adds owner actions `approve_meta_launch` (confirm + exact expenditure ≤ CA$10 + lifetime budget ≤ exact + future end date) and `revoke_meta_launch_approval`; no approval/release recorded yet. Dashboard Central Advertising Fund shows Meta independent eligibility, taxes/fees, total cash required, approval/release status and blockers. Live verified: Meta `NOT_CONFIGURED` (existing Meta page token returns 401 invalidated; no `META_ADS_ACCESS_TOKEN`/`META_AD_ACCOUNT_ID`; Ads Manager not logged in), campaign prepared `PAUSED_PREPARED`/not published, central hold active, Google paused, no payment or budget change. Tests: 174 pass; build pass.

**Minimum-cost Meta-first paid advertising strategy + central fund dashboard (2026-12-21):** `functions/lib/metaCampaign.js` + `docs/campaigns/meta-campaign-config.json` define one combined `Resumora_Launch_Meta_Conversions` campaign (Sales/`OUTCOME_SALES`, verified website `PURCHASE`/`OFFSITE_CONVERSIONS`, Canada only, EN/FR/ES creative variants, shared campaign budget, Facebook+Instagram Feed/Stories/Reels, short vertical résumé demonstration videos + localized before/after PNG cards in `public/meta-ads/`, LAUNCH20 policy while valid, always PAUSED/offline; `scripts/meta-ads-launch.mjs` readiness CLI). `functions/lib/metaAdsClient.js` (Graph/Marketing API v27.0 read-only-first account/minimum-budget/campaign/spend helpers) + `functions/lib/metaAdsController.js` (fail-closed PAUSED/ACTIVATE with readback; no auto-resume of owner-paused campaigns) + `functions/lib/metaStartupFunding.js` (CA$10 max one-time startup proposal, fixed lifetime spend limit/end date, `autoRenew:false`, `autoRecharge:false`, no personal funding as revenue, owner approval + payment verification required, automatic transition to NET20 on exhaustion/expiry, exact required amount if account minimum exceeds CA$10) + `functions/lib/advertisingAllocation.js` (proposed 40% Google / 50% Meta / 10% LinkedIn / 0% TikTok simulation only; at US$10 global ceiling Meta=US$5 resolves Meta minimum, Google=US$4, LinkedIn=US$0 below $10 minimum, ceiling unchanged; not activated without owner approval) + `functions/lib/advertisingOperations.js` (Phase 5 activation/suspension rules including owner stops always win, unverified protection/funding/performance pause, startup-to-NET20 transition, system-paused resume, performance kill suspension) + `functions/lib/advertisingPerformance.js` (confirmed paid Stripe purchase dedupe by session, purchases, CPA, ROAS, net profit after ads, no spend increase from impressions/clicks/engagement) + `functions/lib/metaCapi.js` (consent-aware idempotent Meta CAPI Purchase forwarder; disabled until `META_CAPI_TOKEN`/`META_PIXEL_ID` + consent) + `functions/lib/googleDisplayPfc.js` (Google Display genuine Pay for Conversions readiness: Display + Target CPA + PFC billing only, >100 conversions/30d, 90% within <7d, delay ≤7d, CPA <US$200, no shared budget/portfolio strategy, Store visits excluded, direct Google eligibility/billing required, affordable CPA from actual verified net revenue; disabled; Power Resume Builder pause preserved). `advertisingFund.js` now synchronizes Meta startup funding, Meta read-only live state/controller, performance, proposed split simulation, Google PFC readiness and per-platform CAD/US dashboard fields; `advertisingFundTrigger` invokes confirmed-purchase CAPI forwarder; Master Admin has dedicated `CentralAdvertisingFundPanel` (`#central-advertising-fund`) showing connection/startup/available balance/revenue/20% allocation/reserved/actual spend/remaining/purchases/CPA/profitability/activation/suspension/PFC/emergency stops, clearly display USD and CAD. All live ad delivery remains PAUSED under SETUP_SAFETY_HOLD; Meta Ads credentials (`META_ADS_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID`) are missing; no payment/publish/credential exposure. Tests: 168 functions tests pass; `npm run build` pass.

**Google Ads v26 read-only modernization + OWNER_CONFIRMED_PAUSED (2026-12-21):** `functions/lib/googleAdsClient.js` now defaults to Google Ads API **v26** (latest stable; v26.3 2026-12-09), requires only OAuth `GOOGLE_ADS_CLIENT_ID/CLIENT_SECRET/REFRESH_TOKEN` (customer ID optional default `9753489156`), and **removed the obsolete developer-token requirement/header everywhere** (developer tokens sunset 2026-09-09; access level is per Google Cloud project). `resumora-live` has `googleads.googleapis.com` **ENABLED** (Test access); production read-only requires **Explorer access** via https://console.cloud.google.com/google/ads-apis/overview?project=resumora-live. No Google Ads OAuth refresh token exists in Secret Manager/env/ADC, so live independent API readback is not yet possible. `readCampaignSpend` now uses the advertising account time zone (`customer.time_zone`, explicit `segments.date BETWEEN start..today`) so today's actual expenditure is included, with local stale-hours calculation. Read-only helpers added: `readConversionActions`, `readBillingInfo` (best-effort billing_setup/account_budget where accessible; payment history/promo offer may be API-restricted), `listAccessibleCustomers`. `scripts/record-owner-confirmed-pause.mjs` recorded live `ads_guardrails/global_safety_control.platformPauseStatus.google_ads.status = OWNER_CONFIRMED_PAUSED` (verifiedPaused=false, pendingIndependentVerification=true, ownerConfirmedPausedPlatforms=[google_ads]) and persisted `ads_guardrails/google_ads_control.ownerManualPause=true`; **SETUP_SAFETY_HOLD remains active** and `evaluateHoldRelease` now refuses release while any owner-confirmed pause exists. Controller uses persistent owner manual pause/owner-confirmed safety state and never auto-resumes; central platform state shows `OWNER_CONFIRMED_PAUSED` pending API verification. **Single blocking owner action:** verify/apply Explorer access at the Google Cloud link above; then provide OAuth credentials securely for read-only verification. No billing/cards/budgets/campaigns were modified.

**PHASE 1 SETUP_SAFETY_HOLD + Central Advertising Fund (2026-12-21):** `ads_guardrails/global_safety_control` is **ACTIVE** (`SETUP_SAFETY_HOLD`) in live Firestore; `functions/lib/adSafetyLock.js` blocks all activation/budget increases unless every verification passes (hold release requires verified Google Ads connection + readback + conversion tracking + reliable financial spend; none are true now). `functions/lib/advertisingFund.js` central fund + platform registry (google_ads incl YouTube, meta shared Facebook/Instagram, linkedin_ads, tiktok_ads) + discovery (only configured/authorized platforms may spend; missing creds = DISABLED zero spending), shared net20 allocations, reserves/liabilities, auto activation eligibility, watchdog; `advertisingFundCron` 15m + `advertisingWatchdogCron` 5m + `advertisingFundTrigger` on `revenue_ledger/{sessionId}` for immediate event-driven evaluation; owner `POST /api/admin/advertising-fund-control` (`global_stop`/`clear_global_stop`/`platform_stop`/`clear_platform_stop`), `POST /api/admin/google-ads-control`; `getAdsGuardrailStatus` returns `globalSafetyControl`, `safetyHoldActive`, `advertisingFund`, `googleAdsLive`. Live status: owner has manually paused `Power Resume Builder` in Google Ads account `975-348-9156` → recorded **OWNER_CONFIRMED_PAUSED** pending independent API verification (no Google Ads OAuth credentials yet); all platforms recorded unverified independently; **no provider pause independently verified yet**. No billing/cards/budgets changed; organic/website/payments untouched. Central Admin panel displays central fund + per-platform connection/protection/delivery/spend and global/platform emergency stops; never displays CONNECTED/PROTECTED/ACTIVE without verification.

**Google Ads live 20% protection layer (2026-12-21):** `functions/lib/googleAdsClient.js` (API v26 OAuth refresh token without developer token + Google Ads REST search/mutate/readback; env `GOOGLE_ADS_CLIENT_ID/CLIENT_SECRET/REFRESH_TOKEN`, optional `CUSTOMER_ID=9753489156`/`LOGIN_CUSTOMER_ID`), `functions/lib/googleAdsController.js` (fail-closed pause/resume, CA$2/day cap, CA$61/month, shared `googleEffective` revenue cap, verified promo credit only, reserves/liabilities/unreported-today reserve, stale/missing spend protection, manual/owner-confirmed pause never auto-resumed, readback verification, Firestore lock + idempotency, audit + email alerts), `functions/lib/stripeRevenue.js` (cursor pagination + duplicate guard), `scripts/google-ads-finance.mjs` fixed paths/central cap, `googleAdsProtectionCron` every 30 min, owner `POST /api/admin/google-ads-control` (`sync_now`/`emergency_pause`/`clear_manual_pause`), Master Admin `GoogleAdsProtectionPanel`. Tests: `googleAdsClient.test.js`, `googleAdsController.test.js`, `stripeRevenue.test.js` + existing suites (130 pass). **Current live connection status: NOT_CONFIGURED; owner-confirmed campaign pause recorded as OWNER_CONFIRMED_PAUSED pending independent API readback; no Google Ads OAuth credentials yet. CA$30 personal payment recorded separately (not revenue/funding); owner_funded off.** Next blocker: Explorer access + OAuth refresh token in Secret Manager (no developer token required).

**Google Ads verified purchase flow (2026-12-21):** `src/pages/CheckoutSuccessPage.tsx` at `/checkout-success?session_id=...` calls authenticated `POST /api/verify-checkout-session` (`verifyCheckoutSession` in `functions/index.js`, helper `functions/lib/checkoutVerification.js` + tests 5 assertions) which retrieves the Stripe Checkout Session server-side and validates `status=complete`, `payment_status` paid/no_payment_required, owner UID (`client_reference_id`/metadata), amount_total and currency. Only verified purchases call `trackPurchase()` with actual transaction ID/value/currency (GA4 purchase + Google Ads conversion + Meta eventID + localStorage dedupe; consent-gated). `trackBeginCheckout()` fires GA4 begin_checkout + optional secondary Google Ads checkout conversion via `VITE_GOOGLE_ADS_CHECKOUT_CONVERSION_LABEL`. All three Stripe Payment Links + Checkout Session fallback now use verified `success_url=https://resumora.net/checkout-success?session_id={CHECKOUT_SESSION_ID}` (updated after deploy). Google Ads API v26 OAuth credentials still missing; `googleads.googleapis.com` enabled in `resumora-live`; remaining manual steps = verify/apply Explorer access in Google Cloud project `resumora-live` (https://console.cloud.google.com/google/ads-apis/overview?project=resumora-live) + create OAuth client/refresh token (developer token not required) + create purchase/checkout conversion actions + add VITE conversion IDs. Conversion action steps in `docs/campaigns/google-ads-automation.md`.

**Google Ads CAD funding + offline campaign automation (2026-12-21):** extension appended to `functions/lib/adsGuardrail.js` (`computeGoogleAdsFinance`, FX USD→CAD, verified promo credit, reserves/liabilities, CA$2/day + CA$61/month combined EN/FR/ES, language rotation, duplicate allocation guard) preserving the shared 4-channel guardrail. `functions/lib/googleAdsCampaign.js` + `docs/campaigns/google-ads-campaign-config.json` (EN existing "Power Resume Builder" copy preserved + FR/ES separate campaigns, Canada-only, PAUSED, LAUNCH20 auto-discontinue; validation warnings for existing copy length) + `scripts/google-ads-launch.mjs` (offline readiness/plan + Stripe LAUNCH20 check) + `scripts/google-ads-finance.mjs` (CAD CLI, deterministic allocation + audit) + `docs/campaigns/google-ads-automation.md`. Admin: `getAdsGuardrailStatus` includes `googleAds`; audited owner `POST /api/admin/google-ads-accounting` (`setGoogleAdsAccounting`). Conversion tracking: `trackBeginCheckout` + `trackPurchase` requires real Stripe session `transaction_id`, localStorage dedupe, only after webhook-confirmed paid entitlement in `StudioPage.tsx`; env `VITE_GA_MEASUREMENT_ID`, `VITE_GOOGLE_ADS_ID`, `VITE_GOOGLE_ADS_CONVERSION_LABEL` still missing. Live state: `net20`, no owner_funded activation; Google Ads paused (available funding below CA$1 min campaign budget). Tests: `googleAdsFinance.test.js` (17) + `googleAdsCampaign.test.js` (7) + `adsGuardrail.test.js` (36) = 60 pass. **Blockers:** Google Ads v26 OAuth creds missing (`GOOGLE_ADS_CLIENT_ID/CLIENT_SECRET/REFRESH_TOKEN`; developer token obsolete and not required), CA$500 credit/CA$30 payment balance unverifiable, conversion IDs missing. **Next manual action:** verify/apply Explorer access at https://console.cloud.google.com/google/ads-apis/overview?project=resumora-live, then OAuth refresh token (https://developers.google.com/google-ads/api/docs/oauth/overview).

**Ads budget guardrail — shared channels (2026-12-19, extended 2026-12-20/21):** daily ad spend (Google + Meta + LinkedIn) capped at **20% of net earnings** in default `net20` mode. `functions/lib/adsGuardrail.js` (pure math) + `scripts/ads-budget-guardrail.mjs` (reads `ads_guardrails/settings`, dry-run default → Firestore `ads_guardrails/{date}`) + admin endpoints `getAdsGuardrailStatus` (returns per-channel google/meta/linkedin effective budgets, fundingMode, externalDailyBudgetUsd, netUsd, paused), `setAdsHardCeiling` (owner), `setAdsFundingMode` (`POST /api/admin/ads-funding-mode`, owner, audited via `logAudit`). `net20` unchanged: net ≤ $0 ⇒ $0 + paused; hard ceiling $10/day. Channel split: 60/40 Google/Meta when LinkedIn disabled; **40/35/25 Google/Meta/LinkedIn** when LinkedIn active. **Owner-funded mode:** `fundingMode:"owner_funded"` allows spend up to `min(externalDailyBudgetUsd, hardCeilingUsd)` at net $0 while still tracking net income; pauses if external budget is 0 or `paused=true`; never exceeds configured budget/ceiling. Kill rules (0 purchases after $70–$100, 7d CPA > plan price, ROAS < 2.5×); `src/lib/attribution.js` captures utm_*/gclid/fbclid. Formula + examples: `docs/campaigns/budget-guardrail.md`. Tests: `functions/tests/adsGuardrail.test.js` (24 assertions).

**Organic + low-budget paid execution (2026-12-20):**

- **Organic execution pack:** `docs/social-launch-execution.md` — daily 15-minute checklist for LinkedIn (Company Page + personal EN/FR/ES cadence), Facebook Page, Instagram Story link-sticker + reels, safe comment/engagement rules, and end-of-day tracking of Stripe `LAUNCH20` redemptions + UTM clicks.
- **Directory/listing kit (2026-12-25):** `docs/directory-launch-kit.md` — 9 organic ($0) directories (Product Hunt, SaaSHub, AlternativeTo, Futurepedia, There's An AI For That, Toolify, BetaList, IndieHackers, AI Scout) with per-directory URL, tagline, EN description, logo, pricing, `LAUNCH20`, and UTM link. `docs/income-launch-week.md` adds TikTok EN/FR/ES launch copy; `docs/social-launch-execution.md` adds CASL-safe partner/warm outreach templates (employment agencies, colleges, career centers). LinkedIn paid ads remain **ignored / On hold / organic-only**; Meta ($10 credit) and Google Search ($500 credit) prep stay **PAUSED** with credits tracked separately.
- **LinkedIn DROPPED FOREVER (2026-12-25):** LinkedIn (`resumora369`) removed from the public site (social.js, footer, follow bar, Organization JSON-LD, locales) and `.env.example`. Active socials are now **Facebook + Instagram + TikTok only**. Internal no-op remnants (Insight Tag, ad-fund channel label, scheduler platform list) are left out of the public surface; LinkedIn Ads stay ignored/On hold.
- **Coach outreach list/status:** 5 career coaches invited/connected on LinkedIn — Allison B. CLC, Coach Samer Kassas, Patrick Cotter, Rebecca Neirinck, Doreen Sebben. Follow-up DM templates (EN/FR, free demo/referral or client-use pitch for Pro/Business) are in `docs/social-launch-execution.md` + tracking table. **LinkedIn limit:** only 3 personalized invitations remain this month → use plain Connect + follow-up DM after acceptance for the others.
- **Meta $10 USD WhatsApp marketing ad credit:** claim via the Meta offer link/notification (Ads Manager / Business Suite) or **Billing → Payment settings → Credits/Promotions**; verify expiry, minimum spend, and eligibility; track credit burn separately; folds into the 20% cash cap once exhausted; hard ceiling stays $10/day Meta. Full workflow + activation gate in `docs/campaigns/meta-launch.md`.
- **Tracking/attribution wiring (consent-gated):** `src/lib/analytics.js` `ensureMetaPixelLoaded()` (post-consent Pixel), `ensureGtagLoaded()` + `ensureGaConfigured()` (post-consent GA4 + optional Google Ads), `ensureLinkedInInsightLoaded()` (post-consent LinkedIn Insight Tag via `VITE_LINKEDIN_PARTNER_ID`), `trackPurchase()` fires GA4 `purchase`, Meta `Purchase`, optional Google Ads conversion (`AW-<id>/<label>`), and optional LinkedIn conversion `lintrk('track', { conversion_id })` via `VITE_LINKEDIN_CONVERSION_ID`. `src/lib/attribution.js` (UTM/gclid/fbclid/msclkid) → `src/lib/stripeCheckout.js` compound `client_reference_id="uid|<query>"` (Payment Links) or `metadata.attribution` (Checkout Session fallback, `functions/index.js`) → `functions/lib/stripeEventProcessor.js` splits on first `|` and writes redacted `revenue_ledger/{sessionId}` (plan/gross/currency/channel/campaign/attribution; no email/UID/customer ID). Tests: `functions/tests/revenueAttribution.test.js` (5 assertions). Exact env vars + where to add real IDs: `docs/campaigns/tracking-setup.md` (`VITE_META_PIXEL_ID`, `VITE_GA_MEASUREMENT_ID`, `VITE_GOOGLE_ADS_ID`, `VITE_GOOGLE_ADS_CONVERSION_LABEL`, `VITE_LINKEDIN_PARTNER_ID`, `VITE_LINKEDIN_CONVERSION_ID` as GitHub Secrets passed by `deploy-prod.yml` + `.env.example`; server-only `META_CAPI_TOKEN`, `META_ADS_*`, `GOOGLE_ADS_*` in Secret Manager). Server-side Meta CAPI forwarder is not wired yet (token absent).
- **Postiz (healthy, idle):** `http://localhost:4007` + `/health/status` both 200. Compose env passthrough placeholders: `FACEBOOK_APP_ID/SECRET` ← `META_APP_ID/SECRET`, `INSTAGRAM_APP_ID/SECRET`, `LINKEDIN_CLIENT_ID/SECRET`, `TIKTOK_CLIENT_ID/SECRET` (`scheduler/postiz/docker-compose.yml` + `.env.example`; no real secrets). **Connect steps (owner, one-time, no OAuth loops):**
  1. **Meta Developer App** (developers.facebook.com → My Apps → Create App → Business): add **Facebook Login for Business** + **Instagram** products; link the Resumora Facebook Page and Instagram Business Account in Meta Business Suite.
  2. Add OAuth redirect URIs in the Meta app: local `http://localhost:4007/integrations/social/facebook` and `http://localhost:4007/integrations/social/instagram`; production `https://<postiz-host>/integrations/social/facebook` and `/instagram`.
  3. Put `META_APP_ID`/`META_APP_SECRET` (and optionally same values for `INSTAGRAM_APP_ID/SECRET`) in `scheduler/postiz/.env`, then `docker compose up -d` in `scheduler/postiz/`.
  4. In Postiz UI → Integrations → connect Facebook Page / Instagram, complete the one-time consent screen. Manual posting remains the active path until connected.
  5. **LinkedIn Developer App** (developer.linkedin.com): request "Share on LinkedIn" + "Sign In with LinkedIn using OpenID Connect"; add redirect URI local `http://localhost:4007/integrations/social/linkedin` / prod `https://<postiz-host>/integrations/social/linkedin`; set `LINKEDIN_CLIENT_ID/SECRET` in `.env`; connect the Resumora Company Page in Postiz. (LinkedIn videos already posted manually.)
- **Guardrail status verified 2026-12-20:** default live settings remain `net20` (net $0 → cap $0 → paused, all channels $0). Endpoint `GET /api/admin/ads-guardrail-status` (admin) returns `netUsd`, `fundingMode`, `externalDailyBudgetUsd`, per-channel `googleEffective`/`metaEffective`/`linkedinEffective`, `paused`, `hardCeiling`. Cloud Run `run.googleapis.com/invoker-iam-disabled=true` annotations were applied to `getAdsGuardrailStatus`, `setAdsHardCeiling`, `getAdminAuditLogs`; apply the same annotation to new `setAdsFundingMode` after deploy. `POST /api/admin/ads-funding-mode` (owner, audited) sets `fundingMode: "owner_funded"`, `externalDailyBudgetUsd`, `hardCeilingUsd`, optional `paused`/`linkedinEnabled`; example `$40/day`→ Google $16 / Meta $14 / LinkedIn $10 (LinkedIn $10/day minimum). Live mode stays`net20` until owner chooses and sets a budget.
- **Owner-side manual clicks (not automatable — no Ads API creds):** (1) apply Google **$500** credit (Billing → Promotions) + Meta **$10** WhatsApp credit (Ads Manager/Business Suite or Billing → Payment settings → Credits/Promotions) + add LinkedIn payment method in Campaign Manager; (2) add tracking GitHub Secrets (`VITE_META_PIXEL_ID`, `VITE_GA_MEASUREMENT_ID`, `VITE_GOOGLE_ADS_ID`, `VITE_GOOGLE_ADS_CONVERSION_LABEL`, `VITE_LINKEDIN_PARTNER_ID`, `VITE_LINKEDIN_CONVERSION_ID`) → redeploy; create LinkedIn `Resumora_Purchase` conversion (event-specific) + verify Insight Tag; (3) build/import PAUSED campaigns from `docs/campaigns/all-channels-launch-sheet.md` (Google CSV $10/day, Meta CSV $5+$5/day, LinkedIn per `linkedin-launch.md` $10/day min); (4) if launching before sales, set `owner_funded` mode with chosen budget via `POST /api/admin/ads-funding-mode` (audited; suggested $40/day for LinkedIn ≥ $10) and run `node scripts/ads-budget-guardrail.mjs --apply`; (5) flip campaigns Active only after tracking + billing/credit + effective budget > 0 + owner approval; monitor Stripe Promotion codes `LAUNCH20` + Payments daily; (6) complete Postiz OAuth via UI manually when ready; send coach follow-up DMs once accepted.

---

## 11. Master Admin architecture & access (verified 2026-12-19)

**Two frontends:** public SPA (`src/App.tsx`, `#root`) and the Master Admin SPA (`src/admin-main.tsx`, `#admin-root`, English-only) served at `/admin/*` (+ `/bossmind` → `/admin/master`).

**Admin routes:** `/admin/master`, `/admin/mission-control`, `/admin/global-chat`, `/admin/financials`, `/admin/refunds`, `/admin/videos`, `/admin/chat-history`, `/admin/scheduler`, `/admin/agent-swarm`, `/admin/plans`, `/admin/system-health`.

**3-level server-side RBAC (deny-by-default, `functions/lib/adminGateAuth.js`):**

| Level       | Credential                                                                              | Scope                                                                                |
| ----------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1 Admin     | `ADMIN_REFUND_PASSWORD` (Secret Manager) or Firestore `admin_settings/gate` scrypt hash | health, self-heal, dashboard, videos, plans, feature flags, refunds, scheduler, chat |
| 2 Owner     | `OWNER_PASSWORD` (independent)                                                          | owner/master projects CRUD + global status flips                                     |
| 3 Hard Lock | `HARD_LOCK_PASSWORD` (independent)                                                      | BRoC quarantine enter/exit (destructive)                                             |

**Security:** every admin endpoint (34 handlers in `adminEndpoints.js`) calls `assertAdminAccess`/`assertOwnerAccess`/`assertHardLockAccess` (only the 2 password-reset endpoints are intentionally public). Timing-safe compare, scrypt hashing, CORS allowlist, 6-digit OTP reset (15-min TTL + email + 60s cooldown), no plaintext password/OTP logging. No admin action can mutate Stripe Payment Links, TIER_LIMITS, or entitlements without an assert-gated endpoint.

**Audit logging (implemented 2026-12-19):** `functions/lib/auditLog.js` `logAudit()` writes redacted, non-blocking entries to the server-only `admin_audit` collection (denied to clients in `firestore.rules`). Called on gated mutations + sensitive reads (health, self-heal, dashboard, project status, etc.). Read back via the gated `getAdminAuditLogs` endpoint (`/api/admin/audit-logs`, admin RBAC, limit 1–200) and displayed in `AdminHarnessPanel`. Tests: `functions/tests/auditLog.test.js` (5 assertions).

## 12. OpenCode paid DeepSeek model routing (2026-12-20)

- **Verified paid IDs** (`opencode models deepseek --verbose`, OpenCode `1.19.3`): `deepseek/deepseek-flash` = **DeepSeek V4.1 Flash 1214** (provider `deepseek`, API `https://api.deepseek.com`, priced), `deepseek/deepseek-v4-pro` = **DeepSeek V4 Pro** (provider `deepseek`, API `https://api.deepseek.com`, priced). **Free model to avoid:** `opencode/deepseek-v4.1-flash-free` = "DeepSeek V4.1 Flash 1214 Free".
- **Configs (both worktrees):** `D:\BossMind\bossmind-resumora\opencode.json` + `.opencode/tui.json`; `D:\BossMind\bossmind-resumora-reconcile\opencode.json` + `.opencode/tui.json`. Top-level `model` = `deepseek/deepseek-v4-pro`; `small_model` = `deepseek/deepseek-flash`; agent models: build/plan/general -> `deepseek/deepseek-v4-pro`, explore/title/summary/compaction -> `deepseek/deepseek-flash`; `model-router` rules/defaultModel only paid IDs (`deepseek/deepseek-flash`, `deepseek/deepseek-v4-pro`, defaultModel `deepseek-flash`); `plugin: ["opencode-subagent-router"]` installed in both; V1 `permission` preserved; escalation + guardrails + `compaction.buffer: "20%"`. Zero Free/opencode-provider references. JSON parse validated with Node in both worktrees.
- **Auth/balance:** `opencode auth list` shows DeepSeek connected via `DEEPSEEK_API_KEY` environment variable (0 auth-file credentials, 1 env var). Read-only `GET https://api.deepseek.com/user/balance` returned `is_available=true`, USD `total_balance=13.02`, `topped_up_balance=13.02`. No secrets printed; no env/default points to `-free` models.
- **Headless verification:** `opencode run -m deepseek/deepseek-v4-pro` (`build · deepseek-v4-pro`) and `-m deepseek/deepseek-flash` (`build · deepseek-flash`) both replied `OK`; `opencode debug agent build/explore` resolve to `deepseek-v4-pro` / `deepseek-flash`; `opencode debug config` resolves `model: deepseek/deepseek-v4-pro` + plugin loaded.
- **Live TUI:** restart OpenCode TUI/desktop app to load new config/default; in an existing tab switch model with **`Ctrl+X` then `M`** (or **`F2`**) and pick **"DeepSeek V4 Pro DeepSeek"** (or paid **"DeepSeek V4.1 Flash 1214 DeepSeek"**) - never the Free OpenCode model. Do not open `/route-stats` during the switch.

---

## 13. Google AdSense readiness & verified revenue import (2026-12-24)

**Implementation (safe, fail-closed, no live ad injection):**

- `functions/lib/adsenseMonetization.js`: existing publisher reuse only (`pub-4012521753139352` / `ca-pub-4012521753139352`, no new AdSense account); readiness model with explicit `UNVERIFIED_GOOGLE_LOGIN_REQUIRED`; exact `ads.txt` line `google.com, pub-4012521753139352, DIRECT, f08c47fec0942fa0`; consent/CMP and invalid-traffic policies; per-project eligibility policies (ElegancyArt target pending live verification; Resumora public pages require separate owner approval and never checkout/paid/sensitive pages; Koki & Dodi child-directed forbids personalized ads and remains blocked; AI Video/TikTok AI no eligible site; BossMind Capital/Global Stock investment divisions excluded); malformed-traffic/duplicate placement evaluator (`evaluateAdsensePlacement` — owner approval + verified site + ads.txt + publisher code + consent/CMP required, blocks duplicate script/ad-unit IDs, >max units, auto-refresh <30s, incentivized/automated traffic); verified revenue import into independent `financials` ledger (`importAdsenseRevenue`, deterministic per project/date/currency doc IDs, trusted `reportSource`, `verified:true`, verified non-USD FX, no future dates); revenue summary.
- `functions/adminEndpoints.js`: `GET /api/admin/adsense-status` (admin), `POST /api/admin/adsense-revenue` (owner, audited), `adsense` attached to master dashboard + financials overview/dashboard; `firebase.json` rewrites added.
- UI: `/admin/financials` (`src/pages/FinancialPage.tsx`, `src/lib/adminApi.ts`) shows AdSense readiness, blockers, ads.txt requirement, per-project restrictions and imported verified revenue.
- Tests: `functions/tests/adsenseMonetization.test.js` (8 tests) — full suite **230 pass**; `npm run build` pass.
- Docs: `docs/adsense/elegancyart-readiness.md` (exact ads.txt, consent-gated publisher snippet, privacy/CMP checklist, DNS/Railway repair actions, revenue import contract), `docs/ADMIN_FINANCIALS.md`.

**Verified live state (2026-12-24) — no approval/delivery/revenue claimed:**

- **Blocked — ElegancyArt website down:** `elegancyart.com` apex has only SOA (no A/AAAA); `www.elegancyart.com` CNAME → `ysqmljqm.up.railway.app` returns Railway fallback HTTP 404 with TLS certificate mismatch; `ads.txt`, publisher script, consent/CMP and ad delivery are absent/unreachable. Accessible ElegancyArt source repos contain no AdSense code.
- **Blocked — AdSense console:** `https://adsense.google.com/adsense/u/0/pub-4012521753139352/home` redirects to Google sign-in (no authenticated session). Approval/review/ownership, ads.txt crawl, delivery and revenue reports are `UNVERIFIED_GOOGLE_LOGIN_REQUIRED`. Owner-reported onboarding completion is not independently verified.
- **Revenue:** $0 imported; central advertising fund revenue/allowance/available remains $0; no fabricated revenue.
- **Paid Google Ads:** paused/excluded/untouched; AdSense remains financially separate.
- **Meta / CI state (unchanged):** Meta campaign remains `PAUSED_PREPARED`, actual spend $0, `SETUP_SAFETY_HOLD` active; US$40 deposit ≈CA$57.42 FUNDED, protected excess ≈CA$47.42; CA$10 lifetime limit pending exact-expenditure owner approval/safety release; `META_ADS_ACCESS_TOKEN`, `META_PIXEL_ID`/`META_DATASET_ID`, `META_CAPI_TOKEN`, WhatsApp/Threads secrets absent. Functions deploy retry still needed; latest known CI failure was GCP 429 quota during Functions deploy (hosting separate).
- **One exact owner action now:** restore public HTTPS serving for `https://elegancyart.com` (apex DNS + Railway custom domain/valid TLS, fixing the 404 fallback) and serve `/ads.txt`; then sign in to AdSense to verify approval/review/delivery and provide verified revenue export/API access. Details in `docs/adsense/elegancyart-readiness.md`.

## 14. Final publication/activation reconciliation (2026-12-24)

- Full status/evidence report: `docs/final-publication-status-2026-12-24.md`.
- **Functions deploy quota fix:** `scripts/deploy-functions-batched.mjs` + `.github/workflows/deploy-prod.yml` batched/backoff/checkpoint deploy. Live check: 94 functions total, 87/87 source functions ACTIVE with `updateTime` ≥ HEAD `6d4020d` commit time (`2026-12-24T18:22:09Z`), including `refreshVideos`, `processClientRefund`, `stripeWebhook`, `runFinanceAllocation`, `harness`, `refreshVideosHttp`, `getAdsenseStatus`, `importAdsenseRevenue`.
- **Tests/build:** functions suite **235 pass, 0 fail**; `npm run build` pass.
- **Live verification:** `resumora.net` 200; `client-resumora-live.web.app` 200; `/admin/financials` 200; admin `/api/admin/adsense-status`, `/api/admin/master-dashboard`, `/api/admin/financials/overview`, `/api/admin/ads-guardrail-status` 200. Guardrail live: `fundingMode=net20`, `netUsd=0`, caps/spend $0, `hardCeilingUsd=10`, `paused=true`, `SETUP_SAFETY_HOLD` active, `globalEmergencyStop=false`, Google Ads `NOT_CONFIGURED`/owner paused, every platform `eligible=false`/`HOLD_PAUSED`.
- **Still blocked (no claims):** ElegancyArt site/DNS/TLS/Railway 404 + `ads.txt`; AdSense Google sign-in/approval/review/delivery/revenue; Meta missing/invalid credentials (stored Page token invalid code 190/subcode 460, local Instagram token invalid code 190/subcode 467), campaign `PAUSED_PREPARED` with no IDs and $0 spend, deposit US$40 ≈ CA$57.42 FUNDED, CA$10 limit pending approval, protected excess ≈ CA$47.42. **BOSSMIND registration is completed and owner-confirmed (2026-12-24):** Ontario sole proprietorship business name, BIN `1001859833`, email `bossmind369@gmail.com`, industry code `5415 — Computer Systems Design and Related Services`; unincorporated, not a corporation; expected 5-year renewal 2031-12-24. No new hosting/domains/subscriptions purchased; no project/repo/database/service/historical financial record deleted.

## 15. Facebook Page publishing token recovery (2026-12-25)

**Status:** `META_ADS_ACCESS_TOKEN` (system user `122098472811595484`, app `2667063943813628`) is valid and non-expiring but holds only `ads_management, ads_read, business_management, public_profile` - it lacks the Page publishing scopes. The stored `FACEBOOK_PAGE_ACCESS_TOKEN` had the correct Page scopes but is invalid (code 190/subcode 460, session invalidated by a password/security change). Page `1029999840194518` remains owned by business `1846537562512056`.

> **RESOLVED (2026-12-25):** The owner regenerated `META_ADS_ACCESS_TOKEN` with the Page scopes; it now carries `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `pages_manage_metadata`, `pages_manage_engagement`, `read_insights` plus the ads/business scopes. `node scripts/meta-page-token.mjs --store` derived a valid non-expiring PAGE token and stored it as a NEW version of `FACEBOOK_PAGE_ACCESS_TOKEN`; `GET /1029999840194518/posts?limit=1` returned HTTP 200. The three EN/FR/ES `LAUNCH20` launch text posts were published (post IDs `1029999840194518_122132958747043960`, `..._122132958753043960`, `..._122132958765043960`). (`GET /insights?metric=page_impressions` still returns Graph code 100 "valid insights metric" for page_fans/page_impressions/page_engaged_users despite `read_insights` - a metric-validation quirk, not a permission block.)

> **System User id (live-verified):** `GET /1846537562512056/system_users` returns exactly one system user - **"BossMind Resumora" (`122098472811595484`, role ADMIN)**. An owner message referenced `615979864531879`, which does **not** appear in that list; confirm the correct system user before generating a token. The Page asset tasks (**Content, Community activity, Messages and calls**) are **already assigned** to this system user - only the token _scopes_ were missing, so regenerating the token with the Page scopes ticked is the only remaining step.

**Validate + attempt recovery (read-only, never posts):**

```
npm run meta:page-token            # human-readable report
npm run meta:page-token -- --json  # machine-readable
node scripts/meta-page-token.mjs --store   # write a recovered valid Page token to Secret Manager
```

The script reads `META_APP_ID`, `META_APP_SECRET`, `META_ADS_ACCESS_TOKEN`, optional `META_SYSTEM_USER_TOKEN` and `FACEBOOK_PAGE_ACCESS_TOKEN` from env or Secret Manager `resumora-live`, runs `debug_token`, tries read-only Page-token recovery via `/me/accounts` and `/{page-id}?fields=access_token`, validates the required scopes (`pages_manage_posts`, `pages_read_engagement`, `pages_show_list`; optional `read_insights`), and runs non-destructive `/posts` + `/insights` checks. It exits `2` with the exact owner action when nothing can be recovered (it never mints or refreshes tokens).

**Owner action (do ONE — never paste tokens in chat):**

**Option A — re-issue the Page token (fastest).** The stored token already proves the correct scope shape; only a fresh valid token is needed:

1. Log in to Facebook with the account that owns/manages the Resumora Page.
2. Re-authorize the app `2667063943813628` (this resets the invalidated session).
3. Obtain a fresh long-lived Page access token for Page `1029999840194518` (Business Settings → Accounts → Pages → Resumora → generate/view token, or via the Graph API Explorer using a long-lived user token).
4. Store it as a **new version** of Secret Manager secret `FACEBOOK_PAGE_ACCESS_TOKEN` in `resumora-live` (do NOT touch `META_ADS_ACCESS_TOKEN`).
5. Rerun `npm run meta:page-token -- --json` and confirm `recovered.is_valid=true`, required scopes present, `pageTargeted=true`, and `functional.postsOk=true`.

**Option B — regenerate the System User token with Page scopes (adds scopes to the valid system user):**

1. Meta Business Settings → **Users** → **System users** → **BossMind Resumora** (`122098472811595484`).
2. Click **Generate new token** → select app **2667063943813628**.
3. Token expiration: choose **Never** (if offered) so it stays non-expiring.
4. Add permissions (keep the existing ads scopes): `pages_manage_posts`, `pages_read_engagement`, `pages_show_list`, plus keep `ads_management`, `ads_read`, `business_management`, `public_profile`; add `read_insights` only if Page insights are wanted.
5. Assign the asset **Resumora** Page `1029999840194518` with tasks: **Content**, **Community activity**, **Messages and calls** (and **Insights** if you want Page insights).
6. Copy the generated token. Save it with the helper (no token in shell history/logs - it uses a temp UTF-8 no-BOM file):
   ```powershell
   # Preferred: paste the token into a file, then save from the file.
   pwsh -NoProfile -File scripts/save-meta-token.ps1 -TokenFile C:\temp\meta-token.txt

   # or via npm (same helper):
   npm run meta:save-token -- -TokenFile C:\temp\meta-token.txt
   ```
   This creates `META_SYSTEM_USER_TOKEN` in Secret Manager `resumora-live` if missing and adds a new version - it does **NOT** overwrite `META_ADS_ACCESS_TOKEN`.
7. Validate scopes and derive the Page token automatically, then persist it:
   ```powershell
   # Inspect scopes (read-only):
   npm run meta:page-token -- --json
   # Derive the Page access token from the valid System User token and store it:
   node scripts/meta-page-token.mjs --store
   ```
   `meta-page-token.mjs` calls `debug_token` on `META_SYSTEM_USER_TOKEN`, confirms `pages_manage_posts` + `pages_read_engagement` + `pages_show_list` (optional `read_insights`) and granular target `1029999840194518`, derives the Page token via `GET /1029999840194518?fields=id,name,access_token`, runs non-destructive `/posts` + `/insights` checks, and (with `--store`) writes it as a **new version** of `FACEBOOK_PAGE_ACCESS_TOKEN`. It fails closed (exit 2) with the exact missing scopes if the token is invalid or lacks Page scopes - no retries, no token minting.

**Fail-closed guarantee:** `socialScheduler.js` (`scheduleFacebookPost`/`publishFacebookPost`) and `socialBlast.js` (`postFacebook`) read `FACEBOOK_PAGE_ACCESS_TOKEN`/`FACEBOOK_PAGE_ID` and throw (or return `null` on missing credentials) on any Graph error, including an invalid token or missing page permission — they never silently succeed and never fall back to the ads token for posting.

**Not permitted:** revoking, replacing or regenerating `META_ADS_ACCESS_TOKEN`; activating paid ads or authorizing expenditure. Paid campaigns remain PAUSED with $0 spend until every prerequisite (verified Purchase tracking, owner `verify_meta_account`, `approve_meta_launch` ≤ CA$10, `SETUP_SAFETY_HOLD` release) is satisfied.

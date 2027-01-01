# BOSSMIND PROGRESS LOG

Newest entries at the top. AI reads only the last 5 on session start.

## 2027-01-01 - Client dashboard fix: footer removal, overview-only widgets, Career Coach validation

- Signed-in client dashboard (`/account`, `/fr/account`, `/es/account`) no longer renders the public `SiteFooter` (path guard in `Layout.tsx`); public pages keep their footer.
- Dashboard overview (heading + status strip + 2x2 widget grid) now renders only on the overview; `?view=resume|job|career|account|billing` show only their dedicated module — no more stacked Career Coach summary widget + full panel, and no duplicated lower panels.
- Removed the redundant `Billing & Receipts` button from the Account & Billing widget (sidebar is the single canonical entry).
- Career Coach: target-role validation before POST (localized EN/FR/ES inline prompt + focus + `aria-invalid`) replaces the leaked `Job analysis failed. Please try again.`; loading/success/error reactive states; activity persisted to `localStorage` and reflected in the widget progress without reload; target role pre-fills from saved activity/job analysis.
- Verification: `npm run build` pass; emulator Playwright `tests/e2e-dashboard.spec.ts` 1 passed; live `/account`, `/fr/account`, `/es/account` HTTP 200; bundle `main-BkSDDQqP.js` contains the new validation/error strings.
- Deployed via commit `fbf84cb` (Deploy to Production run `53163126181` success, 1h12m38s). No Stripe/webhooks/legal/AdSense/rules/secret changes.

## 2026-12-06 - "Tailor Your Résumé" Reel Published (EN) + Player Live + Search Workflow

- Published the English "Tailor Your Résumé" Reel ONCE to Resumora Page 1029999840194518 (trilingual caption → https://resumora.net/reel/tailor-resume). Reel ID 1098157976587427 → https://www.facebook.com/reel/1098157976587427. Verified public (privacy EVERYONE, status ready, 51.7s) + audio present.
- Ledger updated (artifacts/reels/reel-ledger.json): topic `tailor-resume`, mediaHash f50b5a2ce7a56048. Dedupe will skip a retry.
- Live language-enabled Reel player: https://resumora.net/reel/tailor-resume (EN/FR/ES buttons switch narration + captions; Playfair Display + Inter; transcript hidden). Voice direction (warm, expressive, en-US-Neural2-F / fr-FR-Neural2-F / es-ES-Neural2-A) approved as default for future Reels/TikToks.
- Privacy: personal footer links (TikTok/LinkedIn/X/YouTube) removed → brand-only (FB + IG). Personal Page contact email → support@resumora.net still BLOCKED (pages_manage_metadata #283).
- Organic Search: scripts/search-report.mjs (Search Console CSV first) + weekly automation scheduled (aut_249504f19001payLPWCbgxmODZ). First real report needs a Search Console Performance CSV export.

## 2026-12-04 - Photo Runner: unique caption code prevents false-match recovery

- Captions now carry a unique, stable recovery code `rc{cycle}{lang}` (e.g. "…resumora.net rc2en") so recovery can verify a post belongs to THIS upload attempt; an unrelated post reusing only the base ad text can no longer false-match.
- captionMatches now does an exact (full-caption) match. test-recovery.mjs gains T6 (original missing + unrelated same-base-caption post → stays uncertain + zero uploads). All 25 checks pass.

## 2026-12-04 - Photo Runner: interrupted-upload recovery (intent + Facebook-search reconcile)

- Runner now records the upload intent (cycle/lang/pageId/intentId/intentAt) atomically BEFORE sending, so a crash after Facebook accepts the upload is recoverable even without the post ID.
- On restart, intent/uncertain entries are reconciled by searching Facebook (caption + 30-min window); 1 match → published (recover), 0 → uncertain (delayed read-back), 2+ → uncertain (ambiguous), search error → uncertain. Never auto-reposts an uncertain attempt.
- Facebook API + clock + generator made injectable (runCampaign deps) for mock testing.
- test-recovery.mjs (14 checks) + test-runner.mjs (10 checks) all pass; no public posts created.

## 2026-12-04 - Photo Campaign Runner HARDENED (2-week schedule + atomic receipts + verify)

- Replaced weekly-Monday/13-day-guard with genuine 2-week schedule anchored to Dec 4: task = every 2 weeks Friday 09:00 (WeeksInterval=2, DaysOfWeek=Friday, StartBoundary 2026-12-18). Next runs Dec 18, Jan 1, Jan 15.
- Runner hardened: anchor-based due-cycle math; atomic per-language ledger writes; overlap lock; resume incomplete cycles (reuse image, skip published); reconcile uncertain via read-back; verify (HTTP + account + caption + permalink) before marking published; absolute paths (C:\Python313\python.exe, C:\Program Files\nodejs\node.exe).
- Unit tests (scripts/photo-campaign/test-runner.mjs) all pass; scheduler-context dry run clean (exit 0). HF_HOME user-persistent.

## 2026-12-04 - Photo Campaign: Generator Installed + First Campaign Published + Scheduler ACTIVE

- Generator: diffusers 0.43 + transformers 5.26 + accelerate on existing CPU torch 2.15 (no C++ toolchain, so Python route instead of stable-diffusion.cpp). Model SD 1.4 (CompVis/stable-diffusion-v1-4, CreativeML Open RAIL-M commercial). Verified: test + campaign image generated on CPU (~15 min/512px).
- First campaign: campaign-001.png (professional workplace scene + Resumora logo overlay) published to Facebook EN/FR/ES:
  - EN https://www.facebook.com/122131213857043960/posts/122131222485043960
  - FR https://www.facebook.com/122131213857043960/posts/122131222563043960
  - ES https://www.facebook.com/122131213857043960/posts/122131222689043960
- Runner: scripts/photo-campaign/{runner.mjs, gen-photo.py, run.bat}; ledger artifacts/photo-campaign/photo-ledger.json + cycle.txt; 13-day cadence guard.
- Scheduler: Windows Task Scheduler task "ResumoraPhotoCampaign" (weekly Monday 09:00 Eastern/Toronto, Run As user), runner enforces 14-day posting cadence. Next run 12/7, next post ~12/21.
- Cover source saved to artifacts/photo-campaign/source-cover.jpg (not republished). Instagram/other platforms still blocked (passkey MFA / no tokens).

## 2026-12-04 - Business Suite Verified (FB + IG); Create Post Blocked by Passkey

- Business Suite (business.facebook.com) confirms "Resumora" account with BOTH Facebook Page (3 followers) and Instagram (21 followers). Instagram is NOT blocked — corrected.
- "Create post" (organic) triggers Meta "Authenticity Verification" (passkey) modal → requires owner fingerprint/face scan/screen lock. Cannot proceed without owner action.
- Facebook generic-ad text posts already published last turn (EN/FR/ES live: /posts/122131213845043960, /posts/122131213863043960, /posts/122131213881043960).
- TikTok: @resumora page open in browser but a login (phone-or-email) tab is active → session needs re-auth; client key/secret present but access token missing (client_key error not yet root-caused).

## 2026-12-04 - Generic Ad Text Posts Published (Facebook); Videos Deferred

- Published generic Resumora ad (text, EN/FR/ES) to Facebook Page 1029999840194518 as organic posts:
  - EN: https://www.facebook.com/122131213857043960/posts/122131213845043960
  - FR: https://www.facebook.com/122131213857043960/posts/122131213863043960
  - ES: https://www.facebook.com/122131213857043960/posts/122131213881043960
- Videos deferred per instruction. Other platforms (Instagram/LinkedIn/X/TikTok/YouTube) blocked on OAuth consent (no tokens).

## 2026-12-04 - Social Media Connections: Facebook Verified + Published; Others Blocked

- Facebook: verified identity (Ahmed Ibrahim Abd EL Latif, uid 1193931343302964), page "Resumora" (1029999840194518), page token valid type=PAGE non-expiring with scopes pages_show_list/pages_read_engagement/pages_manage_posts.
- Facebook: wired FACEBOOK_PAGE_ACCESS_TOKEN into scheduler (defineSecret) + Cloud Run services (schedulepost/cancelscheduledpost/publishduescheduledposts/weeklysocialblast) via gcloud (Firebase CLI auth expired).
- Facebook: PUBLISHED 3 luxury promo videos (EN/FR/ES) as Reels — EN 1686748206446804, FR 2889279481453624, ES 1935340144514763 (15s each, live). Ledger: artifacts/tiktok-ads/publish-ledger.json.
- Blocked (need owner action): Instagram (no IG Business token), TikTok (client key/secret present but OAuth access token missing; target @resumora.com), YouTube (no Google OAuth), LinkedIn (no token), X (no API creds).
- Note: Firebase CLI auth expired mid-session; re-auth needed (firebase login --reauth) for future firebase deploy. Social tokens (Instagram/LinkedIn/X/YouTube/TikTok-access) still missing from .env.

## 2026-11-27 - Monetization Live + AI/Agent Optimization + CI/Vertex Unblocked

- Monetization: Stripe checkout live (sign-in gated), social links wired, tier differentiation (Basic 3 dl / Pro 5 dl + PDFs / Business unlimited + PDFs)
- _\*14 VITE_* GitHub CI secrets set_* via gh CLI (unblocks CI build: publishable key, Firebase, social) — previously the CI was missing them
- **Vertex AI: aiplatform.googleapis.com enabled** (project now has 81 enabled services)
- AI/agent optimization (commit 3c67c0b): Gemini 2.5-flash upgrade, harness reply-field fix, self-heal loop fix, legacy HeyGen/Veed removed (-637 lines)
- Score band labels aligned (commit 9584c14)
- Remaining (owner actions): approve CI "production" gate + enable Vertex billing OR paid Gemini key (free-tier key is 429-quota-blocked)

## 2026-11-22 - Enterprise Pricing Card i18n Fixed & Deployed

- Added `comingSoon` copy (EN/FR/ES) to the Enterprise ($110) plan in `src/lib/plans.js`
- `PricingPage` now disables the Enterprise plan CTA and breakdown checkout, and blocks checkout start
- Added `home.entFeature1..6`, `home.comingSoonBtn`, `pricing.kicker`, `pricing.sub`, `pricing.advisory` to en/fr/es
- `npm run build` passed
- Deployed hosting via `node scripts/deploy-hosting-api.mjs` (Firebase CLI token expired; gcloud token used)
- First deploy used a stale local snapshot; corrected by rebuilding from `origin/main` (which had 22 newer commits)
- Final release: 1795364338371000 — live at https://client-resumora-live.web.app

## 2026-09-12 - Harness Deployed, Awaiting First Test

- Phases A, B, C, D, and E are all complete and committed.
- Phase D commit: bd8c623.
- Phase E commit: 3b7d797.
- Harness is live on Firestore + Cloud Function.
- Status: deployed; next action: run the first harness test.

## 2026-09-12 - Phase A Complete (Shared Harness Foundation)

- Created src/lib/harness/harnessTypes.ts
- Created src/lib/harness/harnessToolRegistry.ts
- Created src/lib/harness/harnessClient.ts
- Committed and pushed to main
- Next: Phase B (Admin Harness UI)

## 2026-09-12 — Harness Installed

- Installed `.cursor/rules/*.mdc` (auto-loaded by Cursor every session)
- Created `HARNESS_STATE.json` and this progress log
- Next: build dual-harness (admin + client AI chat)

## 2026-09-12 — Health Score Diagnostic Deployed

- Created 4 files (healthScoreDiagnostic.ts, HealthScoreDiagnostic.tsx, AdminSystemHealth.tsx, admin-master.css)
- Merged PR #55, deployed manually via `firebase deploy --only hosting`
- Live: https://client-resumora-live.web.app
- Known bug: dashboard shows mismatched scores (100 / 80 / 40)

## 2026-09-11 — CI/CD Blocked

- Google Cloud policy blocks service account JSON key creation
- Workaround: manual local deploy
- Future fix: Workload Identity Federation (WIF)

## 2026-09-12 Phase B

- AdminHarnessPanel + Toolbar + MasterAdmin mount + CSS
- Commit: 1e7d15f feat(harness): admin harness panel + toolbar
- Build: passed
- Status: Phase B complete; awaiting Phase C

## 2026-09-12 - Phase B Complete (Admin Harness UI)

- AdminHarnessPanel.tsx + AdminHarnessToolbar.tsx created
- MasterAdminPage.tsx mounted panel
- admin-master.css appended
- Commit: 1e7d15f
- Next: Phase C (Client Harness UI)

## 2026-09-12 15:20 - Activation trigger for all workflows

## 2026-09-12 - Harness End-to-End Live

- harness Cloud Function deployed and public at https://harness-lip26fm722a-uc.a.run.app
- /api/harness rewrite working through client-resumora-live.web.app
- Test returns: {"toolResults":[],"needs_human":false} - HTTP 200
- REMAINING BUG: reply field is missing from Gemini response. The function returns toolResults and needs_human but no "reply" text. Next session must fix the Gemini prompt/parse in adminHarness.js and clientHarness.js so the "reply" key is populated.

## 2026-09-13 - Google Cloud Video Pipeline Deployed

- gs://resumora-videos bucket created with lifecycle rules (input deleted at 30d, output Nearline at 90d)
- Transcoder API + Cloud Functions + Pub/Sub APIs enabled
- HLS template interview-hls-template created (1080p/720p/480p, 6s segments)
- autoTranscodeVideo Cloud Function deployed and live
- Next: Phase 6 (update player code with hls.js adaptive streaming)
- Media CDN skipped (requires Google approval) - using Firebase Hosting CDN instead

## 2026-09-13 - HLS Player Wired

- hls.js installed in project dependencies
- src/components/VideoPlayer/HlsPlayer.tsx created (reusable adaptive player)
- VideosPage.tsx upgraded with HLS-attach effect triggered by .m3u8 sources
- Commit: 09f04e0
- Next: upload test video to trigger autoTranscodeVideo

## 2026-09-13 - Video Pipeline Complete

- Cloud Storage bucket resumora-videos live with lifecycle rules
- HLS template interview-hls-template deployed (1080p/720p/480p, 6s segments)
- Manual transcode script scripts/transcode-video.ps1 created (uses --template-id flag)
- HLS player wired into VideosPage.tsx with adaptive quality switching
- Test video transcoded successfully - master.m3u8 + 3 quality levels produced
- Eventarc trigger approach abandoned after multiple silent failures
- Commits: 09f04e0, 6cd7d0f, 8f6cf5a, 6cc1f48
- Next: produce actual 8-minute interview videos, run transcode script per video

## 2026-09-13 - HLS Demo Live

- Live URL: https://client-resumora-live.web.app/video-demo
- Manifest verified: 200 OK with all 3 quality levels
- Served via Firebase Hosting CDN (bypasses Cloud Storage IAM policy)
- Pipeline fully operational end-to-end

## 2026-09-13 - Free Training Series Published

- Live URL: https://client-resumora-live.web.app/interview-series
- 4 interview training modules with audio in EN, FR, ES
- 12 TTS narrations generated via Google Cloud Text-to-Speech
- 4 scripts committed in docs/interview-series/
- Avatar video production deferred until demand is proven
- Total spent: ~ (vs for D-ID, avoided)

## 2026-12-24 - BOSSMIND Registration Confirmed & Registry Updated

- Owner-confirmed completed Ontario sole proprietorship registration: BOSSMIND, BIN 1001859833, registered 2026-12-24, email bossmind369@gmail.com, industry code 5415 - Computer Systems Design and Related Services; unincorporated, not a corporation.
- Updated functions/lib/bossmindUmbrella.js (BUSINESS, REGISTRATION_ASSESSMENT, OWNERSHIP_DISCLOSURES, prohibited incorporation claims), docs/business/ownership-disclosures.json, docs/business/bossmind-umbrella.md, docs/final-publication-status-2026-12-24.md, docs/RUNBOOK.md, operations/ledger.json (bossmindRegistrationConfirmed20261224).
- Commercial disclosures READY_FOR_OWNER_REVIEW_REGISTERED with BIN invoice wording; BossMind Capital remains PENDING_SECURITIES_LEGAL_REVIEW; customer-facing pages not overwritten.
- Tests: bossmindUmbrella 6/6; full functions suite 235 pass, 0 fail; npm run build pass.
- Deployed getMasterDashboard (ACTIVE, updateTime 2026-12-24T23:31:43Z); live /api/admin/master-dashboard verified registered=true, REGISTERED_OWNER_CONFIRMED, BIN 1001859833. Guardrails/AdSense/Meta unchanged; no spend/activation.

## 2026-12-25 - Meta Token Validation Blocked (Exposed/Expired Token)

- Verified `META_ADS_ACCESS_TOKEN` secret version 1 enabled in `resumora-live`; project-level `roles/secretmanager.secretAccessor` grants runtime SA `994522492058-compute@developer.gserviceaccount.com` access; live refresh resolved `META_ADS_ACCESS_TOKEN`.
- Token validation failed: `debug_token` reports `is_valid=false`, type `USER`, scopes include `ads_read`/`ads_management` but no ad-account granular targets; `expires_at=2026-11-28T08:00:00Z` already past; Graph API returns code 190 subcode 467 (session invalid/user logged out). Token was previously exposed; secure replacement required before production activation.
- Existing `FACEBOOK_PAGE_ACCESS_TOKEN` invalid (code 190 subcode 460); `INSTAGRAM_CREDENTIALS` empty; `FACEBOOK_PAGE_ID` mismatch between live env (1029999840194518) and Secret Manager (612581318818344); Pixel/dataset/CAPI/WhatsApp/Threads secrets absent and all verification blocked by invalid token.
- Fresh read-only checks: ElegancyArt apex SOA-only/TLS fail, www CNAME Railway TLS fail, `elegancyart-ai.pages.dev` 404; AdSense remains `UNVERIFIED_GOOGLE_LOGIN_REQUIRED`, liveAdsEnabled=false, imported revenue $0.
- Live guardrails unchanged: net20, revenue/caps/spend $0, hardCeilingUsd=10, paused, SETUP_SAFETY_HOLD active, Google Ads paused, Meta PAUSED_PREPARED/livePublish=false, Meta activation eligible=false/HOLD_PAUSED, startup funding ownerApproved=false/authorized CA$0, deposit US$40 separate.
- Tests: full functions suite 235 pass; build pass. No code changes; no deploy; ledger entry `metaTokenValidationBlocked20261225` added.

## 2026-12-25 - Meta System-User Recovery Live + Publication Reconciliation

- Preserved owner-confirmed `META_ADS_ACCESS_TOKEN` version 2 (non-expiring `SYSTEM_USER`, scopes `ads_management, ads_read, business_management, public_profile`; v1 disabled) and configured `META_PIXEL_ID`/`META_DATASET_ID=1226961459895853`, `META_BUSINESS_ID=1846537562512056`, `META_CAPI_TOKEN`, `FACEBOOK_PAGE_ID=1029999840194518` in Secret Manager without printing values.
- Code: `ec56276` (SYSTEM_USER sufficiency + business `owned_pages` discovery) and `bd9f21f` (configured Pixel in platform state + clear stale submission error); functions suite 238 pass, build pass; CI runs 51706023968 and 51709491261 completed success.
- Deployment caveat fixed: `googleAdsProtectionCron` had been deployed by the older CI run with pre-`bd9f21f` code after the newer commit time and was skipped; manually redeployed from HEAD via gcloud (`ACTIVE`, updateTime `2026-12-25T06:17:09Z`), scheduler run succeeded at `06:17:32Z`, central fund updated `06:17:38Z`.
- Live `POST /api/admin/advertising-fund-control action=refresh_meta_integrations` HTTP 200: `tokenPermissions.valid=true`, `SYSTEM_USER`, `sufficientForOwnAccount=true`, `pagesSource=business_owned_pages`, `pages=[Resumora/1029999840194518]`, `capi.configured=true`, dataset recovered (not duplicated), blockers only `whatsapp_messaging_credentials_missing`, `threads_credentials_missing`, `instagram_business_account_not_linked`.
- Live guardrails unchanged: net20, revenue/caps/spend $0, hard ceiling US$10, paused, `SETUP_SAFETY_HOLD` active, Google Ads owner-confirmed paused/NOT_CONFIGURED, Meta submission `PAUSED`/`error:null`/`blocked:meta_account_not_verified_by_owner`, `metaPixelConfigured=true`, token `VALID`, Meta eligibility still BLOCKED (unverified Stripe purchase/conversion tracking, no exact expenditure approval, no safety release, no funding/minimum budget). `verify_meta_tracking` not called.
- Browser Pixel verified after consent: no `facebook` request before Accept; after Accept `window.fbq`, `fbevents.js`, Pixel `1226961459895853` config and `PageView` to `https://www.facebook.com/tr/?id=1226961459895853&ev=PageView`; no purchase event fabricated; Graph `last_fired_time` `2026-12-25T05:44:01+0000`.
- Publication reconciliation: no `scheduledPosts`/`socialPosts`/`publications`/`social_posts` docs, empty `tiktokOAuth`, Postiz Integration/Post count 0; existing Facebook evidence only (5 reels, photo campaigns 001/002 EN/FR/ES, Dec 4 ledger video/text EN/FR/ES, Dec 6 marketing blast, Dec 7/14/21 weekly blasts); all other channels have no publication evidence and remain blocked on missing/invalid credentials. Public FB HTTP 200 may be login wall; no duplicate posting.
- AdSense/ElegancyArt unchanged: `UNVERIFIED_GOOGLE_LOGIN_REQUIRED`, site apex SOA-only, www Railway TLS fail, `elegancyart-ai.pages.dev` 404, ads.txt unreachable, ads/revenue not active.
- Updated `docs/campaigns/tracking-setup.md`, `operations/ledger.json` (`metaSystemUserRecoveryAndPublicationAudit20261225`), `HARNESS_STATE.json`; no Stripe/Firestore rules/environment secrets beyond required Meta ops touched.

## 2026-12-25 - Post-Deploy Tracking, CAPI and Channel Verification

- Live Stripe read-only check at 06:33Z: key mode live; 20 latest Checkout Sessions (2026-12-03..2026-12-13) all `expired`/`unpaid`; 7 succeeded PaymentIntents (latest `2026-12-03T19:22:59Z`) all predate Pixel creation `2026-12-25T01:53:23Z`; 1 canceled. No genuine paid order exists after tracking setup.
- Firestore read-only: `revenue_ledger` 0 docs, `meta_capi_events` 0 docs; `scheduledPosts`/`socialPosts` 0; `tiktokOAuth`/`oauth_token_log` 0. `verify_meta_tracking` not called (requires real paid Purchase evidence plus `confirm:true` and all four flags true); no purchase/test event fabricated.
- Graph read-only: ad account `act_1362945322265533` has 0 campaigns/0 adsets/0 ads/0 custom conversions; Pixel `1226961459895853` last fired `2026-12-25T05:44:01+0000` and stats show 7 Purchase events at `01:00Z` (`manual_not_detected` test/manual traffic) plus 2 PageView events at `02:00Z`/`05:00Z`; business `owned_pages`=[Resumora `1029999840194518`], `owned_instagram_accounts`=0, WhatsApp/Threads edges 403, verification_status `pending_submission`.
- Live guardrails GET 06:30Z: `net20`, revenue/purchases/caps/spend $0, hard ceiling US$10, paused, `SETUP_SAFETY_HOLD`, Google Ads `NOT_CONFIGURED`/`ownerConfirmedPaused=true`; Meta submission `PAUSED` blocked `meta_account_not_verified_by_owner` (error null, submitted false, activeAllowed false), token `VALID`, pixel configured; eligibility `BLOCKED` with proposed exact expenditure CA$8.64/end `2026-12-31T06:30:02Z` proposal only; startup funding `AWAITING_OWNER_APPROVAL` authorized CA$0; deposit US$40 (CA$57.46) separate, excess US$33.04 not authorized.
- Channel credentials re-verified without printing values: Secret Manager + local `.env` Facebook Page token and local Instagram token invalid (`is_valid:false`, code 190 logged out); system-user token lacks Page/IG publish scopes; `INSTAGRAM_CREDENTIALS` is `{}`; no `LINKEDIN_*`, `THREADS_*`, dedicated `WHATSAPP_*` (state flag is ads-token fallback), `YOUTUBE_*` or `TIKTOK_ACCESS_TOKEN`; `TIKTOK_VIDEO_URL` secret present; TikTok user OAuth still needed after app review. Existing history includes Facebook posts/reels and 3 manually uploaded Instagram Reels (ledger/RUNBOOK/reels.js); no new publication attempted.
- AdSense/ElegancyArt read-only at 06:33Z: existing publisher `pub-4012521753139352`; `UNVERIFIED_GOOGLE_LOGIN_REQUIRED`, `liveAdsEnabled=false`, `autoAdsEnabled=false`, site `NOT_SERVING_PUBLIC_HTTPS`, ads.txt missing/unreachable, consent/ad delivery/revenue unverified; `elegancyart.com` apex no A/AAAA/CNAME (SOA/NS/TXT only), `www` CNAME Railway TLS `ERR_TLS_CERT_ALTNAME_INVALID`, `elegancyart-ai.pages.dev` 404; `resumora.net/ads.txt` returns SPA HTML 200, `public/ads.txt` absent.
- Ledger entry `postDeployTrackingAndChannelVerification20261225` added; `docs/campaigns/tracking-setup.md`, `HARNESS_STATE.json` updated. No code changes, no deploy, no spend, no new accounts/domains, no Stripe/rules/secret changes; unrelated working-tree files preserved.

## 2026-12-25 - Facebook Page Permission Revalidation (Owner Updated Page Assets)

- Owner updated the Resumora Facebook Page asset permissions (Content, Community activity, Messages and calls). Revalidated the existing tokens read-only against Page `1029999840194518` via Graph API v27.0; no token revoked/replaced/regenerated and no spend activated.
- `META_ADS_ACCESS_TOKEN` v2 debug: `is_valid=true`, `SYSTEM_USER`, non-expiring (`expires_at=0`), user `122098472811595484`, app `2667063943813628`, scopes `ads_management, ads_read, business_management, public_profile` only. **Still lacks** `pages_manage_posts` and `pages_read_engagement` (also lacks `pages_show_list`, `pages_read_user_content`, `read_insights`).
- Page access: `GET /1029999840194518` FAIL code 100 (requires `pages_read_engagement`/Page Public Content Access); `/published_posts` FAIL code 210 (page access token required); so no Page token can be recovered from the system-user token and page-level perms/tasks could not be enumerated. `GET /1846537562512056/owned_pages` OK → [Resumora `1029999840194518`] (business assignment intact).
- Stored `FACEBOOK_PAGE_ACCESS_TOKEN` secret: type `PAGE`, scopes `pages_show_list, ads_management, ads_read, pages_read_engagement, pages_manage_posts, public_profile` with granular targets all `1029999840194518` — the correct publishing scope shape — but `is_valid=false`, code 190 subcode 460 (session invalidated by password change). Cannot be refreshed programmatically; owner must re-issue via fresh Facebook login/authorization. `INSTAGRAM_CREDENTIALS` remains `{}`.
- Ads access preserved: `act_1362945322265533` readable (Resumora Ads, USD, account_status 1, min_daily_budget 100 minor, amount_spent 5365 minor historical, balance 0); `/campaigns` HTTP 200 with 0 campaigns. Page-level insights blocked (no `read_insights`/`pages_read_engagement`).
- Conclusion: assigning Page tasks alone does not add scopes to an existing token. Required owner action (one of): (1) re-issue a fresh valid Page access token for `1029999840194518` (the stored token already shows the correct scope set); or (2) regenerate the system-user token in Business Manager with `pages_manage_posts` + `pages_read_engagement` + `pages_show_list` added (optionally `read_insights`) while preserving the existing ads/business scopes. Paid advertising remains PAUSED with no expenditure authorized.
- Ledger entry `metaPagePermissionRevalidation20261225` added; no code/deploy/spend/secret changes; unrelated working-tree files preserved.

## 2026-12-25 - Guardrail ceiling semantics corrected (CA$10 not US$10 for Meta)

- Disambiguated `hardCeilingUsd=10` so it can never be read as authorization to spend US$10 on Meta. `HARD_CEILING_USD` is the shared **USD DAILY** ceiling across the combined Google+Meta+LinkedIn+TikTok net20 allocation; Meta's share is a fraction of it, never the whole amount.
- Added `HARD_CEILING_CURRENCY='USD'`, `HARD_CEILING_SCOPE='shared_daily_all_channels'`, `META_LIFETIME_CEILING_CAD=10`, `COMBINED_DAILY_BUDGET_TARGET_CAD=2`, `COMBINED_MONTHLY_CEILING_CAD=61`; `computeGuardrail` now returns the disambiguating fields; the central-fund guard doc and `setAdsHardCeiling` response surface them too.
- Meta lifetime ceiling remains a fixed **CA$10** cap (inclusive of taxes/fees) enforced independently in `metaStartupFunding.js`/`metaEligibility.js`; no spend behavior changed.
- Added 2 regression tests (shared USD daily ceiling never equals Meta spend; Meta lifetime is a fixed CA$10 distinct from the shared USD ceiling). Full functions suite **240 pass, 0 fail**.
- Commits `825164b` (code+test) and ledger entry `guardrailCeilingSemanticsFix20261225`; pushed to `main`. No token/spend/secret/Stripe/rules change; unrelated working-tree files preserved. Live disambiguation fields appear after the next quota-aware deploy of the affected Cloud Functions.

## 2026-12-25 - Facebook Page token recovery script + runbook

- Added `scripts/meta-page-token.mjs` (npm `meta:page-token`): read-only Meta Page token validation/recovery. Reads `META_APP_ID`/`META_APP_SECRET`/`META_ADS_ACCESS_TOKEN`/`META_SYSTEM_USER_TOKEN`/`FACEBOOK_PAGE_ACCESS_TOKEN` from env or Secret Manager `resumora-live`, runs `debug_token`, tries read-only recovery via `/me/accounts` and `/{page-id}?fields=access_token`, validates `pages_manage_posts`+`pages_read_engagement`+`pages_show_list` (optional `read_insights`) and granular target, runs non-destructive `/posts`+`/insights` checks, and exits 2 with the exact owner action when nothing can be recovered. `--store` persists a recovered valid token as a new `FACEBOOK_PAGE_ACCESS_TOKEN` version. Never posts/mints/refreshes tokens; never prints token values.
- Live run (read-only): `META_ADS_ACCESS_TOKEN` valid SYSTEM_USER non-expiring with `ads_management,ads_read,business_management,public_profile` only; `pages_manage_posts`/`pages_read_engagement`/`pages_show_list` false; `page_in_granular_scopes=false`; recovery `directPageReadOk=false`, `recoveredTokens=0`. **Automatic Page-token recovery is not possible** with existing credentials — owner action required.
- Added `docs/RUNBOOK.md` section 15 with exact owner click-by-click steps: Option A re-issue the Page token (store as new `FACEBOOK_PAGE_ACCESS_TOKEN` version), or Option B regenerate the System User token (`122098472811595484`, app `2667063943813628`) with `pages_manage_posts`+`pages_read_engagement`+`pages_show_list` (+`read_insights`) preserving ads scopes, assign Page `1029999840194518` tasks Content/Community activity/Messages and calls, store as `META_SYSTEM_USER_TOKEN` (never overwrite `META_ADS_ACCESS_TOKEN`); then rerun `npm run meta:page-token -- --json`.
- `.env.example` now lists the Meta/Facebook publishing placeholders (no values). Posting functions (`socialScheduler.js`, `socialBlast.js`) already fail closed on invalid token/missing permission and never fall back to the ads token.
- Verification: functions suite 240 pass; `npm run build` pass; live HTTP 200 on `/`, `/pricing`, `/login`, `/reels`, `/fr/reels`, `/es/reels`, `/admin/master`, `/admin/system-health`. No functions/src code changed → no CI deploy. No token revoke/replace/regenerate; paid ads remain PAUSED with $0 spend.
- Ledger entry `metaPageTokenRecoveryScript20261225` added; committed and pushed.

## 2026-12-25 - Meta Page token save + derive flow completed

- Added `scripts/save-meta-token.ps1` (npm `meta:save-token`): saves `META_SYSTEM_USER_TOKEN` from `-TokenFile` or env via a temp UTF-8 no-BOM file, creates the secret if missing, and never puts the token in shell history/command line/`--data-file=-` pipe; optional `-Validate` re-runs the validator.
- Extended `scripts/meta-page-token.mjs` (npm `meta:page-token`) to also validate `META_SYSTEM_USER_TOKEN` (is_present/is_valid/scopes/granular) and, when valid with `pages_manage_posts`+`pages_read_engagement`+`pages_show_list`, derive the Page token via `GET /1029999840194518?fields=id,name,access_token`, run non-destructive `/posts`+`/insights`, and with `--store` write `FACEBOOK_PAGE_ACCESS_TOKEN` as a new version. Fails closed (exit 2) with exact missing scopes; no retries/minting.
- Runtime fail-closed confirmed: `socialScheduler.js`, `socialBlast.js`, `marketingBlast.js` all read `FACEBOOK_PAGE_ACCESS_TOKEN`/`FACEBOOK_PAGE_ID` and throw on any Graph error; no posting path falls back to `META_ADS_ACCESS_TOKEN`.
- System User id discrepancy flagged: live `GET /1846537562512056/system_users` returns only `BossMind Resumora` `122098472811595484` (ADMIN); the owner message's `615979864531879` does not appear — runbook points to the live-verified id and asks the owner to confirm. Page asset tasks already assigned; only token scopes were missing.
- Live run: ads token still lacks page scopes; `META_SYSTEM_USER_TOKEN` not yet present in Secret Manager; recovery `recoveredTokens=0`. Automatic recovery remains blocked on the owner generating the token.
- Verification: functions suite 240 pass; `npm run build` pass; live HTTP 200 on `/`, `/pricing`, `/login`, `/reels`, `/fr/reels`, `/es/reels`, `/admin/master`, `/admin/system-health`. No functions/src change → no CI deploy. Guardrails unchanged (shared USD daily ceiling; Meta lifetime CA$10; ads PAUSED, $0 spend).
- Ledger entry `metaPageTokenSaveFlow20261225` added; committed and pushed.

## 2026-12-25 - Meta System User token apply attempt blocked (token not present)

- Owner reported a fresh System User token (with pages_show_list/pages_manage_posts/pages_read_engagement/pages_manage_metadata/pages_manage_engagement/read_insights + ads/business scopes) saved at `C:\temp\meta-token.txt` or the clipboard. Attempted the apply flow and **stopped**: `C:\temp\meta-token.txt` is missing, and the Windows clipboard holds 3549 chars starting with `App` (not `EAA`), so no valid token value is available.
- `pwsh -NoProfile -File scripts/save-meta-token.ps1 -TokenFile C:\temp\meta-token.txt` failed closed: `Token file not found: C:\temp\meta-token.txt` (exit 1). Nothing was written to Secret Manager; `node scripts/meta-page-token.mjs --store` was not run.
- Added a safety guard to `scripts/save-meta-token.ps1`: it now rejects any value not starting with `EAA` (in addition to length ≥ 20), preventing a wrong clipboard/file value from being stored as `META_SYSTEM_USER_TOKEN`.
- `META_ADS_ACCESS_TOKEN` untouched; paid ads remain PAUSED with $0 spend. Owner action: place the EAA token in `C:\temp\meta-token.txt` (or copy only the token to clipboard), then rerun the two commands.
- Ledger entry `metaTokenApplyBlocked20261225` added; committed and pushed.

## 2026-12-25 - Facebook Page publishing unblocked + launch posts published

- `META_ADS_ACCESS_TOKEN` now carries the Page scopes (owner regenerated): `read_insights, pages_show_list, ads_management, ads_read, business_management, pages_read_engagement, pages_manage_metadata, pages_manage_posts, pages_manage_engagement, public_profile`. Read-only verification confirmed `pages_manage_posts`, `pages_read_engagement`, `pages_show_list` all true.
- Derived a valid non-expiring PAGE token via `GET /1029999840194518?fields=id,name,access_token` and stored it as a **new version of `FACEBOOK_PAGE_ACCESS_TOKEN`** (`node scripts/meta-page-token.mjs --store`). Functional `GET /1029999840194518/posts?limit=1` → HTTP 200. `GET /insights?metric=page_impressions` → Graph code 100 "valid insights metric" for page_fans/page_impressions/page_engaged_users (metric-validation quirk, not a permission block). `META_ADS_ACCESS_TOKEN` untouched.
- Fixed `scripts/meta-page-token.mjs`: a PAGE-type token recovered via `/{page}?fields=access_token` is now treated as page-scoped (granular target_ids are a USER-token concept).
- Published the 3 missing EN/FR/ES `LAUNCH20` launch text posts (published_posts had 0 LAUNCH20 posts): `1029999840194518_122132958747043960` (EN), `..._122132958753043960` (FR), `..._122132958765043960` (ES).
- Channel status: Facebook LIVE + token recovered + posts published; Instagram LIVE (3 reels + profile 200) but no IG API token; LinkedIn LIVE (documented) no API token (curl 999 = bot protection); TikTok pending/rejected no token (null in reels.js, VITE_SOCIAL_TIKTOK unset); Threads/YouTube/WhatsApp no credentials; Postiz healthy/idle (postiz + postgres + redis Up 7 days, /health/status 307→/auth, no channels).
- Guardrails live: `paused=true`, `fundingMode=net20`, `netUsd=0`, `hardCeilingUsd=10` `hardCeilingCurrency=USD` `hardCeilingScope=shared_daily_all_channels`, `metaLifetimeCeilingCad=10`; paid ads PAUSED, $0 spend.
- Functions suite 240 pass; live HTTP 200 on `/`, `/pricing`, `/login`, `/reels`, `/fr/reels`, `/es/reels`, `/privacy`, `/terms`, `/cookie-policy`, `/refund-policy`, `/admin/master`, `/admin/system-health`. No functions/src/frontend change → no deploy.
- Ledger entry `finalSocialActivationPass20261225` added; committed and pushed.

## 2026-12-25 - TikTok handle corrected to @resumora.com (profile link active)

- Corrected the TikTok handle globally to `https://www.tiktok.com/@resumora.com` (the real, live profile) and activated the TikTok logo/link in the homepage `SocialFollowBar`, footer, and Organization JSON-LD `sameAs`. Previously the TikTok handle was `@latif1674` (`.env.example`) / `@resumora_global` (mis-referenced), which were wrong/non-existent.
- Changed: `src/lib/social.js` + `src/components/SiteFooter.tsx` TikTok fallback, `index.html` JSON-LD `sameAs` (added TikTok), `.env.example` `VITE_SOCIAL_TIKTOK`, `scripts/publish-social.mjs` + `scripts/publish-representer.mjs` permalink templates (`@resumora` -> `@resumora.com`), `docs/RUNBOOK.md` §7 TikTok note + manual upload checklist, `docs/tiktok-app-review-submission.md`.
- **Instagram `@resumora_global` correctly left unchanged** everywhere (that is the live, correct Instagram handle, not TikTok). `src/lib/reels.js` keeps `tiktok: null` (no public TikTok video URLs yet).
- Verification: `npm run build` pass (17.8s); functions suite 240 pass; live HTTP 200 on 12 paths. Full `npm run typecheck` has pre-existing unrelated errors (ResetPasswordPage/StudioPage) — CI uses `typecheck:v6`. Frontend change → CI deploy-prod path on push (manual deploy fallback documented).
- Ledger entry `tiktokHandleFix20261225` added; committed and pushed.

## 2026-12-25 - TikTok video verification blocked (1 video, no URLs extractable)

- Verified live profile `https://www.tiktok.com/@resumora.com` (uniqueId `resumora.com`, nickname "Resumora Gets you Hired"). Live stats: **`videoCount=1`** (not 3), 2 followers, 3 following, 3 likes.
- The server-rendered HTML has `itemList: []` and no `aweme_id`/`/video/` IDs, so no video URLs can be extracted without TikTok's signed client-side web API (anti-bot). Stopped without bypassing/looping.
- Owner's statement that all 3 EN/FR/ES videos are already uploaded does **not** match the live profile (1 video). **No TikTok URLs were fabricated and `src/lib/reels.js` was NOT modified.**
- Exact owner action: confirm/upload the 3 videos, then for each video open it → Share → Copy link and provide the canonical `https://www.tiktok.com/@resumora.com/video/<id>` URLs so I can wire `reels.js` and deploy.
- No code change this pass (no verified URLs); no deploy. Paid ads remain PAUSED, $0 spend.
- Ledger entry `tiktokVideoVerifyBlocked20261225` added; committed and pushed.

## 2026-12-25 - TikTok profile fallback wired + earning activation confirmed

- Wired a safe TikTok fallback: `src/lib/reels.js` now sets `tiktok: TIKTOK_PROFILE_URL` (`https://www.tiktok.com/@resumora.com`) for the `tailor-resume` EN/FR/ES versions (FB + IG URLs unchanged). The "Watch on TikTok" buttons on `/reels`, `/fr/reels`, `/es/reels` now render and link to the live profile instead of dead-ending. Per-video URLs remain optional to replace.
- Confirmed earning/ads state: Stripe LIVE links ($29/$49/$79/$110) + LAUNCH20 (not re-audited); browser tracking IDs (VITE_GA/GOOGLE_ADS/META_PIXEL/LINKEDIN) are NOT supplied; no ad billing/credits; guardrail live `net20`/`paused=true`/`netUsd=0`/`hardCeilingUsd=10` (USD shared daily)/`metaLifetimeCeilingCad=10`. No spend (no owner funding approval + no ad credentials).
- Verification: `npm run build` pass (11.1s); live HTTP 200 on 12 paths. Frontend change (reels.js) → CI deploy path.
- Ledger entry `tiktokReelsWiringAndEarningActivation20261225` added; committed and pushed.

## 2026-12-25 - Organic kit + Meta/Google tiny-budget prep (PAUSED)

- Created `docs/directory-launch-kit.md` (9 directories: Product Hunt, SaaSHub, AlternativeTo, Futurepedia, There's An AI For That, Toolify, BetaList, IndieHackers, AI Scout) with URL/tagline/EN description/logo/pricing/LAUNCH20/per-directory UTM; no auto-posting.
- Added TikTok EN/FR/ES launch copy to `docs/income-launch-week.md`; added CASL-safe partner/warm outreach templates (employment agency, college/career center, EN/FR/ES with identification + opt-out) to `docs/social-launch-execution.md`.
- Confirmed Meta (`meta-launch.md`/csv) and Google Search (`google-search-launch.md`/keywords csv) campaign prep complete and PAUSED; credits tracked separately ($10 Meta / $500 Google). LinkedIn paid ignored / organic-only (account On hold, no payment).
- Guardrail live `net20`/paused/$0; `node scripts/ads-budget-guardrail.mjs` dry-run prints net20/paused/googleEffective=0/metaEffective=0/hardCeilingUsd=10 + credit offers (google $500 inactive, meta $10 inactive). Owner-funded mode remains available (not enabled).
- Tracking: `trackPurchase`/attribution/`client_reference_id` wired; missing browser IDs = `VITE_GA_MEASUREMENT_ID`, `VITE_GOOGLE_ADS_ID`, `VITE_GOOGLE_ADS_CONVERSION_LABEL`, `VITE_LINKEDIN_PARTNER_ID`, `VITE_LINKEDIN_CONVERSION_ID`.
- No code change (docs only) → no build/deploy. Paid ads PAUSED, $0 spend.
- Ledger entry `organicAndTinyBudgetPrep20261225` added; committed and pushed.

## 2026-12-25 - Meta paid activation blocked (no prepaid balance)

- Read `act_1362945322265533` live via Marketing API v27.0: `balance=0`, `is_prepay_account=false`, `spend_cap=0`, `amount_spent=5365` minor ($53.65 lifetime), `min_daily_budget=100` ($1/day), funding source = *_VISA *4327*_ only (no *5031 prepaid source), Pixel `1226961459895853` last_fired 2026-12-25T16:02Z, 0 campaigns.
- Owner's premise ($40 prepaid via Visa 5031) does **not** match the live account. Activating any campaign would charge **VISA 4327** (automatic payments), which the owner forbade. Setting `spend_cap=4000` would NOT prevent that (it only caps lifetime after the card is charged).
- **Stopped before any mutation/spend**: no spend_cap set, no campaign/ad set/ad created, $0 spend.
- Exact owner action: verify funding in Ads Manager → Billing, confirm the $40 prepaid balance (or explicitly authorize charging Visa 4327), then re-run.
- Ledger entry `metaPaidActivationBlockedNoPrepaidBalance20261225` added; committed and pushed.

## 2026-12-25 - Meta spend-cap set blocked (ad-account update permission)

- Owner authorized charging Visa 4327 up to $40 total / $10 per day. First action `POST /v27.0/act_1362945322265533 {spend_cap:4000}` failed: HTTP 400 code 100 subcode 1487828 "You do not have permissions to update the ad account."
- The system-user token has `ads_management/ads_read` but its role cannot update account-level `spend_cap`. Per the hard gate, stopped before creating/activating any ad. $0 spend, nothing mutated.
- Owner action: set the Account spending limit to $40 manually in Ads Manager, or grant the system user Admin role on `act_1362945322265533`, then re-run.
- Ledger entry `metaSpendCapPermissionBlocked20261225` added; committed and pushed.

## 2026-12-25 - Meta funds freeze verified (already frozen)

- Live read-only inventory of `act_1362945322265533`: `spend_cap=4000` ($40.00 USD) **already set**, `amount_spent=0` (lifetime counter reset — not $53.65 as assumed), `balance=0`, **0 campaigns / 0 ad sets / 0 ads**, `disable_reason=0`.
- No API cap write needed (already at $40); did **not** raise to $54 (would loosen the freeze; the $53.65 premise is stale). No active campaigns to pause; $0 new spend; no funds added; no refund.
- Internal guardrail confirmed `net20` / `paused=true` / $0 effective budgets (not owner_funded).
- Optional: remove Visa *4327 manually via Ads Manager → Billing & payments → Payment methods (not done via API).
- Ledger entry `metaFundsFreezeVerified20261225` added; committed and pushed.

## 2026-12-25 - Meta launch blocked on DSA (EU targeting)

- FINAL OVERRIDE launch authorized; `spend_cap=4000` already set (verified), USD, Pixel live, 3 videos live at `/reels/tailor-{en,fr,es}.mp4`.
- Campaign creation works via API, but the ad set fails on **code 100 subcode 3858081 "No advertiser indicated" (`dsa_beneficiary`)** — required for France/Spain (EU) targeting under the Digital Services Act. Fixed 3 other parameter errors (budget-sharing field, deprecated `video_feeds`, deprecated/combined interests → broad targeting).
- All orphan PAUSED campaigns deleted; account back to **0 campaigns**, **$0 spend**, `spend_cap=4000` intact.
- Owner action (one of): set "Beneficiary and payer" in Ads Manager → Ad account settings; or provide the exact beneficiary/payor entity names (I set `dsa_beneficiary`/`dsa_payor`); or approve Canada-only targeting (no DSA requirement).
- Ledger entry `metaLaunchDsaBlocked20261225` added; committed and pushed.

## 2026-12-25 - LinkedIn dropped forever

- Removed LinkedIn (`resumora369`) from the public social surface: `src/lib/social.js` (icon + profile), `src/components/SiteFooter.tsx`, `index.html` JSON-LD `sameAs`, and `footer.social.linkedin` from `locales/{en,fr,es}.json`. Removed `VITE_SOCIAL_LINKEDIN` + `VITE_LINKEDIN_PARTNER_ID`/`CONVERSION_ID` from `.env.example`.
- Active socials now: **Facebook + Instagram + TikTok only** (`facebook.com/resumora`, `instagram.com/resumora_global`, `tiktok.com/@resumora.com`).
- Marked LinkedIn DROPPED FOREVER in `docs/campaigns/linkedin-launch.md`, `docs/social-launch-execution.md`, `docs/income-launch-week.md`, `docs/RUNBOOK.md`. Internal no-op remnants (Insight Tag, ad-fund channel label, scheduler platform list) left out of scope.
- `npm run build` pass (17.9s). Frontend change → CI deploy path.
- Ledger entry `linkedinDroppedForever20261225` added; committed and pushed.

## 2026-12-25 - Meta Canada-only launch blocked (app in development mode)

- Canada-only launch attempted (bypass EU DSA). `spend_cap=4000` verified, USD. Campaign + ad set created OK, but the ad CREATIVE fails: **code 100 subcode 1885183** "app in development mode" — Meta app `2667063943813628` must be Live (App Review + Business Verification) to create ads.
- Fixed 4 parameter errors en route (budget-sharing field, `video_feeds` deprecated, `advantage_audience` flag, video thumbnail `image_url`). Orphan PAUSED campaign/ad set deleted; 0 campaigns, $0 spend.
- Owner action: set app `2667063943813628` to Live (App Review for `ads_management`/`ads_read`), or create the campaign manually in Ads Manager (Canada-only, $10/day).
- Ledger entry `metaCanadaLaunchBlockedDevMode20261225` added; committed and pushed.

## 2026-12-26 - Homepage SocialFollowBar icons-only

- `SocialFollowBar.tsx` now renders only 3 centered circular brand-logo icon buttons (Facebook/Instagram/TikTok) with no "Follow Resumora" heading and no visible "Resumora on ..." text labels. Each link keeps an accessible `aria-label` + `title` (localized via `footer.social.*`).
- `SocialFollowBar.css` switched to 48px circular icon buttons, removed heading/label styles and the 480px label-hide media query; kept hover/focus/active/reduced-motion.
- Removed the unused `footer.followUs` key from `locales/{en,fr,es}.json`. LinkedIn stays dropped.
- `npm run build` pass (13.6s). Frontend change → CI deploy path.
- Ledger entry `socialFollowBarIconsOnly20261226` added; committed and pushed.

## 2026-12-26 - Social activation confirmed (live)

- Live `https://resumora.net/` HTTP 200; Organization JSON-LD `sameAs` = Facebook + Instagram + TikTok only (0 `linkedin.com`, 0 `resumora369`). Live `main.js` + Layout + app-shell chunks contain 0 `linkedin.com` / 0 `resumora369` URLs.
- SocialFollowBar is icons-only (FB/IG/TikTok circular buttons, no heading, no text labels); footer + reels + JSON-LD LinkedIn-free. All routes HTTP 200 (/, /fr, /es, /pricing, /login, /reels, /fr/reels, /es/reels, legal, admin).
- No fix needed → no deploy. Inert internal "linkedin" strings (Insight Tag no-op, "LinkedIn tips" video-topic locale, scheduler platform) remain but do not render/link on the homepage.
- Ledger entry `socialActivationConfirmed20261226` added; committed and pushed.

## 2026-12-26 - Header brand "RESUMORA" (dropped ".NET")

- Changed the visible brand from "RESUMORA.NET" to "RESUMORA": `common.brand` → "RESUMORA" and `common.brandHome` → "RESUMORA - Home/Accueil/Inicio" in locales en/fr/es; hardcoded `aria-label="RESUMORA.NET"` → "RESUMORA" in `AdminSystemHealth.tsx` and `InterviewSeriesPage.tsx`.
- Domain URLs (`https://resumora.net`), canonical/OG, emails, legal, Stripe, social links, reels untouched.
- `npm run build` pass (11.9s). Frontend change → CI deploy path.
- Ledger entry `brandDisplayResumora20261226` added; committed and pushed.

## 2026-12-27 - Brand + follow-bar deployed live (CI was stale)

- Verified the live site was serving a STALE bundle (`main-BpSB_BLM.js` still had `RESUMORA.NET`). Both fixes (brand `RESUMORA` in `51d7373`, icons-only follow bar in `562572e`) were already in the code but not deployed.
- Ran manual deploy `node scripts/deploy-hosting-api.mjs` → release `1798331072524000`; live bundle is now `main-ByZvR5gK.js`.
- Live bundle verified: `RESUMORA.NET=0`, `RESUMORA=1`, `followUs=0`, `Follow Resumora=0`, `linkedin.com=0`, `resumora369=0`. All routes HTTP 200.
- Accessibility: icon links use localized `footer.social.*` ("Resumora on Facebook" / "sur Facebook" / "en Facebook") as `aria-label`+`title` — no "Follow Resumora" phrase; `footer.followUs` removed from locales.
- Ledger entry `brandDeployAndVerify20261227` added; committed and pushed.

## 2026-12-27 - AdSense policy fix (content + ad-code)

- Added 5 original long-form articles to the blog (resume tailoring, ATS checklist 2026, FR/ES markets, career gap, cover letter) with FR/ES titles + EN fallback, footer Blog link, `nav.blog` locale keys, and sitemap entries.
- Confirmed no AdSense ad code exists (live bundle `adsbygoogle=0`, `pagead=0`); Auto Ads is account-level (owner must disable). Created `public/ads.txt` with the documented publisher line `google.com, pub-4012521753139352, DIRECT, f08c47fec0942fa0`.
- Manual deploy (release `1798331768606000`, bundle `main-DmS3slpD.js`). Blog routes + ads.txt + all routes HTTP 200.
- Google crawl wait 1-2 weeks before requesting AdSense review. Ledger entry `adsensePolicyFixContent20261227` added; committed and pushed.

## 2026-12-27 - AdSense privacy disclosure added

- Added Privacy Policy section 6 "Third-Party Advertising (Google AdSense)" covering AdSense, third-party cookies/web beacons, personalized vs non-personalized ads, opt-out links (Google Ads Settings, aboutads.info, youronlinechoices.eu), and consent — worded conditionally ("served only when enabled", "does not currently display third-party advertising").
- Renumbered sections 6-13 → 7-14. Manual deploy (release `1798332114778000`, bundle `main-hQdYFDUi.js`). `/privacy`, `/fr/privacy`, `/es/privacy` HTTP 200.
- Ledger entry `adsensePrivacyDisclosure20261227` added; committed and pushed.

## 2026-12-27 - AdSense final compliance pass

- Added About, FAQ, and Contact pages (real product/support content) with routes `/about` `/faq` `/contact` (+fr/es), footer links, `nav.*` locale keys, and sitemap entries.
- Confirmed 0 ad code (`adsbygoogle=0`, `pagead2=0`), no Auto Ads script, brand `RESUMORA` (no `.NET`), no LinkedIn, ads.txt correct.
- Sitemap now includes `/`, `/pricing`, `/reels`, `/blog` + all 8 articles, `/about`, `/faq`, `/contact`, and legal pages. robots.txt allows Googlebot.
- Manual deploy (release `1798333474027000`, bundle `main-CXn0Wdup.js`). All routes + about/faq/contact + blog + ads.txt/robots.txt/sitemap.xml HTTP 200.
- Owner action: tick "I confirm I have fixed the issues" → "Request review" in AdSense Policy Center, then wait.
- Ledger entry `adsenseFinalCompliance20261227` added; committed and pushed.

## 2026-12-27 - Plan edit allowances + remove Create Resume link

- Added per-plan free edit allowances: Basic 1 / Pro 2 / Business 3. Server-enforced in `parseResumeUpload` (`functions/resumeIngest.js`): Bearer-token auth, plan lookup, `users/{uid}.editsUsed` lifetime counter, HTTP 403 `EDIT_LIMIT_REACHED` with upgrade path. Client `StudioPage` sends the Firebase ID token.
- Plan copy updated in `plans.js` features + locale blurbs (EN/FR/ES: 1 free edit / 2 free edits / 3 free edits). Removed the homepage "Create Resume" link under Select a Plan.
- Added `functions/lib/editAllowance.js` + 6 tests; functions suite 246 pass. Frontend deployed (release `1798379303419000`). Functions (`parseResumeUpload`) committed but NOT deployed (Firebase CLI expired — `firebase login --reauth` required).
- Ledger entry `planEditAllowances20261227` added; committed and pushed.

## 2026-12-27 - Social media activity status written (all platforms)

- Wrote `docs/social-media-activity-status-2026-12-27.md`: full public activity status for all socials (Facebook + Instagram + TikTok; LinkedIn dropped forever).
- Verified live (public, unauthenticated): resumora.net HTTP 200 with JSON-LD sameAs (IG/FB/TikTok, 0 LinkedIn); IG @resumora_global 36 posts / 22 followers; TikTok @resumora.com 1 video / 2 followers / 3 hearts ("Resumora Gets You Hired"); FB page public at people/Resumora/61581318818344 with 2 followers / 6 talking.
- Finding: site links to vanity facebook.com/resumora which is login-walled publicly; canonical public URL is people/Resumora/61581318818344. Owner action: claim vanity or update social.js:22 / SiteFooter.tsx:29 / JSON-LD + redeploy.
- FB post-level public visibility not re-verified: FACEBOOK_PAGE_ACCESS_TOKEN absent in environment (Graph API unavailable).
- Paid ads remain PAUSED, $0 spend.
- Ledger entry `socialMediaActivityStatus20261227` added.

## 2026-12-27 - Income activation: CI deploy unblocked + growth strategy

- Found prod CI deploys failing: `functions/index.js` + `functions/resumeIngest.js` both called bare `initializeApp()` → "default Firebase app already exists" → deploy-prod died at functions batch 1/44 (non-retryable) on runs 52117786289 and 52035494647. Functions on live were therefore stale (no edit enforcement).
- Fixed both files with `if (!getApps().length) initializeApp();`. Functions suite: 246 pass, 0 fail. Pushed `40d4b81` → auto-triggered deploy-prod run `52132717211` (hosting + functions). Canceled broken manual run `52132376817`.
- Wrote `docs/growth-activation-strategy-2026-12-27.md`: Phase 0 (pipeline unblock, done) / Phase 1 trust+conversion / Phase 2 organic engine (PSEO EN/FR/ES, schema, social engine, lead magnet) / Phase 3 capped paid acceleration (post-approval, US/CA/UK/AU, $5/day × 7 days, CAC ≤ $40) / Phase 4 retention+referrals. KPIs: 1–3 subs by day 14, $100 MRR by day 60.
- Owner approval checklist: FB link fix, GA4 ID, AdSense review, Meta App Review, capped ads test, email provider key, resolve uncommitted index.html Auto Ads script.
- Ledger entries `functionsInitFix20261227` + `growthActivationStrategy20261227` added.

## 2026-12-27 - Facebook link fixed to public page URL (owner-approved)

- All public FB links now point to `facebook.com/people/Resumora/61581318818344/` (canonical, works without login) instead of the login-walled vanity `facebook.com/resumora`.
- Changed: `index.html` JSON-LD sameAs, `src/lib/social.js`, `src/components/SiteFooter.tsx`, `.env.example VITE_SOCIAL_FACEBOOK`. Commit `bb6d241` pushed → deploy-prod auto-triggered (queued behind functions-fix run `52132717211`).
- The concurrent uncommitted AdSense Auto Ads script in `index.html` was preserved to `C:\Users\user\AppData\Local\Temp\opencode\actor-index-autoads-preserved.txt` and NOT shipped — live site stays at 0 ad code pending owner review.
- Ledger entry `facebookLinkFix20261227` added.

## 2026-12-27 - Paid ads activation attempt under 20% strategy (result: PAUSED, $0)

- Owner requested paid ads activation under the `net20` policy. Real outcome: ads remain **PAUSED, $0** — by design and by blockers: (1) net income $0 → 20% budget = $0 (guardrail `percent20`); (2) pre-sales path requires the audited `owner_funded` owner setting; (3) Meta app `2667063943813628` in Development mode blocks creatives (code 100/1885183) + EU DSA blocks FR/ES (code 100/3858081); (4) no Meta/Google ad tokens in this environment; (5) guardrail script failed remotely without Stripe/Firestore creds — its own output says "Keep ads paused".
- Zero spend occurred. Deploys: run `52132717211` (functions fix) in progress; run `52133376776` (FB link fix) queued behind it.
- Social visibility re-confirmed publicly: IG 36 posts/22 followers, TikTok "Resumora Gets You Hired" 1 video, FB page 2 followers/6 talking; website JSON-LD = IG/FB/TikTok only.
- Ledger entry `paidAdsActivationAttempt20261227` added.

## 2026-12-27 - PIVOT: paid-ads pursuit paused; earn-now playbook applied

- Owner paused the paid-ads/20% activation pursuit. `net20` stays as the permanent guardrail; ads remain PAUSED, $0.
- Rewrote `docs/growth-activation-strategy-2026-12-27.md` with the zero-budget earn-now playbook: P0 money-path proof (owner test purchase), P1 direct selling (network outreach 20/day, job-seeker communities, university career centers, Product Hunt launch), P2 conversion hardening (next session — 10-file cap reached), P3 compounding (SEO/referral/reviews). KPIs: 1–3 subs in 7 days, 5–10 subs / $50–150 MRR in 30 days.
- Deploy progress: run `52132717211` — Test ✓, frontend built ✓, **hosting deployed ✓**, functions batch in progress (first pass beyond the old double-init failure). Run `52133376776` (FB link fix) queued behind it.
- Ledger entry `earnNowPivot20261227` added.

## 2026-12-27 - Social/outreach message pack drafted (EN/FR/ES); auto-send blocked on tokens

- Drafted §5 in `docs/growth-activation-strategy-2026-12-27.md`: FB posts, IG story/captions, TikTok captions/hooks, WhatsApp warm-outreach templates (friend/career-changer/coach), community post — all EN/FR/ES, honest claims, documented UTM links.
- Auto-sending is NOT possible yet: `FACEBOOK_PAGE_ACCESS_TOKEN`, `FACEBOOK_PAGE_ID`, `TIKTOK_ACCESS_TOKEN` absent in env; WhatsApp has no integration (manual or owner adds Business API). Nothing was sent and nothing is claimed as sent.
- Once tokens exist: `scripts/publish-social.mjs` can auto-rotate FB/TikTok/IG posts EN→FR→ES daily.
- Ledger entry `socialMessagePack20261227` added.

## 2026-12-27 - Auto-publish attempt: FB already complete; IG/TikTok blocked

- Tokens found on disk: root `.env` already has `FACEBOOK_PAGE_ACCESS_TOKEN`, `FACEBOOK_PAGE_ID`, `INSTAGRAM_ACCESS_TOKEN` (values never printed) — no setup needed.
- Ran `scripts/publish-social.mjs`: Facebook already fully published (video EN/FR/ES + text EN/FR/ES, ledger-confirmed — duplicates skipped). Instagram blocked: `publishInstagram()` is an unimplemented stub + needs IG business account linked to the page + long-lived token (implementation = next phase, 10-file cap). TikTok blocked: no `TIKTOK_ACCESS_TOKEN` (owner OAuth at `/auth/tiktok/start`) + app review still pending. WhatsApp: manual only.
- Nothing duplicate-sent; nothing fabricated; secrets never printed.
- Ledger entry `autoPublishAttempt20261227` added.

## 2026-12-27 - Production deploys LANDED (functions + FB link live)

- Runs `52132717211` (functions init fix) and `52133376776` (FB link fix) both deployed hosting + all functions successfully; marked "failure" only because the final bot step (Commit operations ledger) lost a git push race with assistant commits.
- Verified live: resumora.net HTTP 200 with the NEW FB public URL in served HTML; `POST /api/resume/parse` returns 401 (auth required) = `parseResumeUpload` live with edit enforcement (1/2/3 free edits now server-enforced).
- Reconciled the bot's lost ledger record with entry `ciDeployLanded20261227`.

# ElegancyArt / BOSSMIND — Google AdSense readiness & owner deployment artifacts

Last verified: **2026-12-24** (repository inspection + live DNS/HTTP + AdSense console check).

## 1. Verified status (no unsupported claims)

| Item                                         | Status                                                                                                                                                                   | Evidence                                                                                                                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Publisher ID                                 | `pub-4012521753139352` (`ca-pub-4012521753139352`)                                                                                                                       | Reuse existing account only — **do not create another AdSense account**.                                                                                                                          |
| Financial classification                     | Revenue-generating service, **separate from paid Google Ads**                                                                                                            | Google Ads campaigns remain paused/excluded/untouched.                                                                                                                                            |
| AdSense approval / review / ownership        | **`UNVERIFIED_GOOGLE_LOGIN_REQUIRED`**                                                                                                                                   | `https://adsense.google.com/adsense/u/0/pub-4012521753139352/home` redirects to Google sign-in; no authenticated session.                                                                         |
| Owner-reported onboarding                    | Payment profile, advertising settings, website connection, initial onboarding reported complete                                                                          | **Not independently verified**; cannot be claimed as live approval.                                                                                                                               |
| Public website (`elegancyart.com`)           | **DOWN** — apex returns SOA only (no A/AAAA); `www` CNAME → `ysqmljqm.up.railway.app` returns Railway fallback **HTTP 404** with **TLS certificate principal mismatch**. | DNS + HTTPS checks at apex and `www`.                                                                                                                                                             |
| `https://elegancyart.com/ads.txt`            | **MISSING / UNREACHABLE**                                                                                                                                                | Site root not serving; no `ads.txt` in any accessible ElegancyArt source repo.                                                                                                                    |
| Publisher code / `adsbygoogle`               | **NOT FOUND** in accessible sources                                                                                                                                      | Inspected `D:\BossMind\bossmind-elegancyart`, `D:\BossMind\elegancyart`, `github.com/ahmadlatifdev/elegancyart-ai`, `bossmind-elegancyart`, `bossmind-elegancyart-app`; no publisher meta/script. |
| Privacy / cookie / advertising consent (CMP) | **NOT VERIFIED**                                                                                                                                                         | Existing `privacy.html` mentions cookies generally, not Google/third-party advertising cookies or consent choices.                                                                                |
| Ad delivery                                  | **NOT OBSERVED**                                                                                                                                                         | Website unreachable; live ads disabled in code.                                                                                                                                                   |
| Revenue                                      | **$0.00 imported / NOT VERIFIED**                                                                                                                                        | No verified AdSense report imported; central advertising fund revenue/allowance remains $0.                                                                                                       |

## 2. Required `ads.txt` (exact content)

Serve at **`https://elegancyart.com/ads.txt`** (apex root, HTTP 200, `text/plain`) and keep the same file at `https://www.elegancyart.com/ads.txt`:

```text
google.com, pub-4012521753139352, DIRECT, f08c47fec0942fa0
```

If the site is hosted on a subdirectory or another host, the file must still be reachable at the exact property root `/ads.txt`.

## 3. Publisher code (consent-gated — do not add until site is approved and CMP is live)

Load the AdSense library **only after advertising consent** (and never inject on checkout, payment, paid-customer, account, admin, login/signup, settings or other sensitive pages). Exact library URL:

```html
<!-- Load only after advertising consent is granted; never inject twice. -->
<script
  async
  crossorigin="anonymous"
  src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4012521753139352"
></script>
```

Ad unit example (public content page only, max 3 units/page, no auto-refresh below 30s, no duplicate IDs):

```html
<ins
  class="adsbygoogle"
  style="display:block"
  data-ad-client="ca-pub-4012521753139352"
  data-ad-slot="<APPROVED_SLOT_ID>"
  data-ad-format="auto"
  data-full-width-responsive="true"
></ins>
<script>
  (adsbygoogle = window.adsbygoogle || []).push({});
</script>
```

Optional ownership meta tag (not a substitute for `ads.txt`):

```html
<meta name="google-adsense-account" content="ca-pub-4012521753139352" />
```

**Never** insert ads into Resumora checkout/paid customer/sensitive pages. Koki & Dodi is child-directed and **must not receive personalized ads**; it remains ad-free/blocked pending child privacy controls (COPPA/GDPR-K/Quebec Law 25).

## 4. Privacy / cookie / consent deployment checklist

- [ ] Publish updated privacy & cookie policy that explicitly discloses **Google and third-party vendors**, advertising cookies, `DoubleClick`/`__gads`/`__gpi`-type identifiers, and how users can manage/opt out.
- [ ] Deploy a **Google-certified CMP** (or Google Consent Mode v2) before serving ads to EEA/UK/Switzerland visitors, with granular advertising consent.
- [ ] Honor **PIPEDA** and **Quebec Law 25** transparency/consent expectations for Canadian visitors (opt-in where required, clear withdrawal).
- [ ] Load AdSense script only after consent (`shouldLoadScript` in `functions/lib/adsenseMonetization.js`).
- [ ] When consent allows advertising but not personalization, serve **non-personalized ads**.
- [ ] Never fire ads on checkout, checkout-success, payment, billing, account, admin, login, signup, settings, studio/workspace/dashboard pages.
- [ ] For child-directed content set `tagForChildDirectedTreatment`/`tagForUnderAgeOfConsent` and disable personalized ads (Koki & Dodi remains blocked).
- [ ] No automated/bot traffic, incentivized clicks, self-clicks, hidden/stacked/misleading ads, duplicate AdSense script injection or rapid auto-refresh (min 30s).

## 5. Exact ElegancyArt hosting / DNS / Railway repair actions

Observed live on 2026-12-24:

- `elegancyart.com` apex: **SOA only**, no A/AAAA/ALIAS → site cannot be reached.
- `www.elegancyart.com`: CNAME `ysqmljqm.up.railway.app` (A `153.52.255.124`), HTTPS returns **404 Railway fallback** and TLS certificate does not match `www.elegancyart.com`.
- Google Domains nameservers: `ns-cloud-e1.googledomains.com` (zone not accessible from this workspace).

Required owner actions (credentials not present in this workspace; do not create duplicate accounts/sites):

1. **Railway service (project `ysqmljqm`):** confirm the ElegancyArt service is deployed and listening on the expected port; fix the 404 fallback (deploy the actual site root or correct root directory/start command). In Railway → Settings → Domains, add `elegancyart.com` and `www.elegancyart.com` and wait for Railway to issue a valid certificate for both hostnames. Verify: `curl -I https://www.elegancyart.com/` returns HTTP 200 with a valid certificate for `www.elegancyart.com`.
2. **DNS zone for `elegancyart.com`:** at the DNS provider holding `ns-cloud-e1.googledomains.com`, add apex record `elegancyart.com` pointing to the Railway target (A/AAAA/ALIAS as Railway instructs; or move nameservers to Cloudflare/Cloud DNS with CNAME flattening). Keep `www` CNAME → `ysqmljqm.up.railway.app`. Verify: `curl -I https://elegancyart.com/` returns HTTP 200 with valid TLS (no 404 fallback, no certificate mismatch).
3. **Deploy `/ads.txt`** with the exact line in section 2 to the site root (e.g., `https://elegancyart.com/ads.txt` must return HTTP 200 and the exact line).
4. **Deploy publisher code + CMP/privacy updates** from sections 3–4, only on approved public content pages.
5. **Sign in to AdSense** at `https://adsense.google.com/adsense/u/0/pub-4012521753139352/home` (or AdSense → Sites) and verify:
   - site ownership/connection status for `elegancyart.com`,
   - ads.txt status (`Authorized` / crawled),
   - approval/review status,
   - any policy violations or required fixes,
   - live ad delivery and Payments/revenue reports.
6. **Import verified revenue:** either authorize AdSense Management API OAuth (reporting-only) or download a verified AdSense revenue export and POST it to `POST /api/admin/adsense-revenue` with `verified:true` and `reportSource:"owner_verified_export"` (owner password header `x-admin-password`). Never fabricate revenue; deterministic doc IDs prevent double-counting on re-import.

## 6. Per-project AdSense policy (BOSSMIND umbrella)

| Project            | Eligible                       | Owner approved                          | Personalized ads     | Notes                                                                                                                                                     |
| ------------------ | ------------------------------ | --------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `elegancyart`      | Yes, pending live verification | Yes (owner directed AdSense completion) | Allowed with consent | Target property; public content/blog/catalog only; checkout/payment/admin etc. prohibited.                                                                |
| `resumora`         | Conditional                    | **No**                                  | Allowed with consent | Public marketing/blog only; **never** checkout/paid customer/studio/app/dashboard/sensitive pages; separate owner approval required before any insertion. |
| `koki-dodi`        | **No**                         | No                                      | **Never**            | Child-directed; `CHILD_DIRECTED_NO_PERSONALIZED_ADS`; ad-free pending child privacy controls.                                                             |
| `ai-video`         | No                             | No                                      | Never                | No verified public AdSense website.                                                                                                                       |
| `tiktok-ai`        | No                             | No                                      | Never                | Not an AdSense website property.                                                                                                                          |
| `bossmind-capital` | No                             | No                                      | Never                | Investment division excluded; ledger isolated.                                                                                                            |
| `global-stock`     | No                             | No                                      | Never                | Investment research excluded; ledger isolated.                                                                                                            |

## 7. Malformed/fraud & duplicate guardrails

Enforced by `functions/lib/adsenseMonetization.js`:

- `evaluateAdsensePlacement()` fails closed unless owner approval + verified site + ads.txt + publisher code + verified CMP/consent are all present.
- Blocks duplicate AdSense script, duplicate ad unit IDs, > max units per page (3 ElegancyArt / 2 Resumora), auto-refresh < 30s, incentivized clicks and automated traffic.
- Blocks paid-customer/sensitive pages and prohibited path patterns.
- Child-directed requests force non-personalized and child treatment tags; Koki & Dodi remains ineligible.
- Revenue import requires `verified:true`, trusted `reportSource`, publisher `pub-4012521753139352`, allowed domain, non-negative amounts, no future dates and explicit FX metadata for non-USD.

## 8. Admin endpoints added

- `GET /api/admin/adsense-status` (admin) — readiness/blockers, per-project policies, expected `ads.txt`, consent/invalid-traffic policies and verified ledger revenue summary.
- `POST /api/admin/adsense-revenue` (owner, audited) — verified revenue import into `financials` for `elegancyart` only (`adsense-<project>-<YYYY-MM-DD>-<ccy>` deterministic doc IDs).
- `GET /api/admin/master-dashboard` now includes `dashboard.adsense` status.
- `GET /api/admin/financials/overview` and `/api/admin/financials` now include `adsense` dashboard data; `/admin/financials` shows the AdSense readiness panel.

## 9. Restoration access re-verification (2026-12-24)

- `elegancyart.com` apex: STILL SOA only (no A/AAAA); `www.elegancyart.com` CNAME `ysqmljqm.up.railway.app` still returns Railway `x-railway-fallback: true` HTTP 404 and HTTPS certificate principal mismatch (`SEC_E_WRONG_PRINCIPAL`).
- Railway CLI access: `Unauthorized` (workspace `RAILWAY_API_TOKEN` invalid and stored CLI user token unauthorized); no linked ElegancyArt project. No Railway deployment could be repaired from this workspace.
- Cloudflare access: local `wrangler` OAuth token expired and cannot refresh non-interactively. GitHub `elegancyart-ai` repo has Cloudflare Actions secrets (names `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`), but that repo is a minimal placeholder dashboard whose Pages URL root returns 404; it is not the verified production storefront and deploying it would not update `elegancyart.com` DNS (nameservers remain Google Domains `ns-cloud-e1..e4.googledomains.com`; no Cloud DNS zone exists in accessible GCP projects). Per "restore existing site without replacing app", no placeholder was deployed and no new hosting/domain/subscription was purchased.
- GCP projects accessible: `resumora-live` (only `resumora-net-zone`), `gen-lang-client-0904539838`, `key-journal-378204` (no `elegancyart.com` zone). `railway whoami`/`wrangler whoami` checks printed no credentials.
- AdSense live status remains `UNVERIFIED_GOOGLE_LOGIN_REQUIRED`, `websiteConnectionStatus=NOT_SERVING_PUBLIC_HTTPS`, `adsTxtStatus=MISSING_OR_UNREACHABLE`, `liveAdsEnabled=false`, imported revenue `$0`.
- Owner blocker unchanged: need DNS provider login (Google Domains/Squarespace) + Railway service/domain access, or an owner-authorized deployment target, to restore the actual ElegancyArt site and serve `/ads.txt` before Google AdSense review/activation.

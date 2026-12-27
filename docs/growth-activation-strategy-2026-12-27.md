# Resumora.net — Income Activation Strategy (Modern Growth Playbook)

**Created:** 2026-12-27
**North star:** First paid subscriber, then $100 MRR within 60 days.
**Guardrails (non-negotiable):** No paid spend without owner approval. Paid ads stay PAUSED until approved. EU DSA applies to EU targeting. Stripe LIVE code/prices, firestore.rules, legal pages, and secrets are never touched by the assistant. LinkedIn dropped forever.

## Phase 0 — Unblock the pipeline (today, DONE)

1. ✅ **Fixed CI deploy blocker:** `functions/index.js` + `functions/resumeIngest.js` both called bare `initializeApp()` → second load threw "default Firebase app already exists" → `deploy-prod` failed at functions batch 1/44 (non-retryable). Now guarded with `getApps().length`; functions suite **246 pass**.
2. ✅ **Pushed fix** (`40d4b81`) → auto-triggered `deploy-prod` run `52132717211` (hosting + functions via Workload Identity Federation).
3. ✅ **Confirmed deploy safety:** CI builds from the committed repo (the uncommitted local Auto Ads script is NOT shipped; live site stays at 0 ad code).

## Phase 1 — Trust & conversion (hours, needs owner approvals)

| #   | Action                                                                                                                      | Owner                          | Why                                                                   |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------- |
| 1   | Fix Facebook link: `social.js:22`, `SiteFooter.tsx:29`, JSON-LD → `facebook.com/people/Resumora/61581318818344/` + redeploy | Approve (assistant does it)    | Vanity `facebook.com/resumora` is login-walled publicly — leaks trust |
| 2   | End-to-end Stripe checkout test (test mode)                                                                                 | Owner approves test            | Never verified a real purchase path                                   |
| 3   | Add GA4: set `VITE_GA_MEASUREMENT_ID` GitHub secret (already wired in CI)                                                   | Owner provides ID              | Zero visibility into traffic/conversion today                         |
| 4   | Trust signals on pricing: refund policy snippet + "Secure Stripe checkout" (copy only, no Stripe code)                      | Assistant (no approval needed) | Removes last-friction objections                                      |

## Phase 2 — Organic acquisition engine (days 1–14, zero spend)

The modern zero-budget growth stack for a resume SaaS in 2026:

1. **Programmatic SEO (highest ROI):** publish EN/FR/ES job-title landing pages ("ATS Resume for [Role]") targeting long-tail transactional keywords; interlink to `/pricing`. Start with 10 roles × 3 languages.
2. **Schema.org:** `SoftwareApplication` + `offers` + `aggregateRating` JSON-LD for Google rich results (after owner resolves the uncommitted `index.html` Auto Ads script — deploying must not ship ad code).
3. **Social engine (daily, organic):** rotate EN/FR/ES `LAUNCH20` copy on FB + IG; TikTok: 3 short verticals/week from existing `public/social-ready/*.mp4` clips; engage 3–5 job-seeker posts/day.
4. **Lead magnet:** free ATS-score checker → email capture → 3-email nurture → pricing (needs an email provider key from owner; code lives in `functions/`).
5. **Community channels:** helpful (non-salesy) answers on Reddit r/resumes, Quora, Hacker News — no link spam.
6. **Directory listings:** add resumora.net to resume-builder/ATS-tool directories for backlinks + direct traffic.

## Phase 3 — Paid acceleration (post-owner-approval only)

1. **Meta:** App `2667063943813628` must leave Development mode (App Review) → then capped test: **$5/day, 7 days**, US/CA/UK/AU only (EU DSA blocks FR/ES targeting), kill rule: pause if CAC > $40.
2. **Google Search Ads:** only after AdSense review is requested and page-level ads are stable; start $5/day on "resume builder" intent keywords.
3. **Retargeting:** Pixel `1226961459895853` warm-audience campaign after first 1k visits.

## Phase 4 — Retention & compounding (weeks 3+)

1. Post-purchase email: welcome → ATS tips → referral offer.
2. Referral: "give 20%, get 20%" (code-level only; no Stripe config changes).
3. Reviews: Trustpilot/G2 seeding from real customers only (never fabricate).

## KPIs (honest targets)

| Metric               | Now | 14 days | 60 days           |
| -------------------- | --- | ------- | ----------------- |
| Organic sessions/day | ~0  | 20–50   | 150+              |
| Paid subscribers     | 0   | 1–3     | 10–15 ($100+ MRR) |
| CAC (paid only)      | —   | —       | ≤ $40             |

**Realistic timeline:** first sale in 1–3 weeks via organic/pricing-SEO **if** Phase 1 + 2 execute this week. Paid ads compress this to days — but require the Meta App Review + owner spend approval.

## Owner approval checklist (blocking items)

- [ ] Fix Facebook link + redeploy (assistant executes on approval)
- [ ] Provide `VITE_GA_MEASUREMENT_ID` (GA4)
- [ ] AdSense: disable Auto Ads → wait → "Request review"
- [ ] Meta App Review → make app Live
- [ ] Approve $5/day × 7-day capped paid test (after Meta Live)
- [ ] Email provider API key (lead-magnet funnel)
- [ ] Resolve uncommitted `index.html` Auto Ads script (keep live site ad-free)

# Resumora.net — Income Activation Strategy (Modern Growth Playbook)

**Created:** 2026-12-27 · **Revised:** 2026-12-27 (owner pivot — see §1)
**North star:** First paid subscriber in ≤ 7 days, then $100 MRR within 60 days.
**Guardrails (non-negotiable):** No paid spend without owner approval. Paid ads stay PAUSED until approved. EU DSA applies to EU targeting. Stripe LIVE code/prices, firestore.rules, legal pages, and secrets are never touched by the assistant. LinkedIn dropped forever.

## §1 — PIVOT (2026-12-27): paid-ads activation PAUSED

Per owner decision, the paid-ads activation pursuit is **PAUSED**. The `net20` guardrail stays ON as the permanent profit guardrail (it is correct and will govern scaling once revenue exists), but the pre-sales `owner_funded` + Meta App Review path is deferred. New priority: **earn income NOW with zero ad spend.**

## §2 — "EARN NOW" playbook (best recommended for zero-budget SaaS)

Ranked by time-to-first-dollar:

### P0 — Make the money path bulletproof (hours)

1. ✅ CI deploys unblocked (`40d4b81`) — functions + hosting deploying (runs `52132717211` → `52133376776`).
2. ⚠️ **Owner: one real checkout test purchase** (own card, ~$29 Basic) — the only proof the money path works. Refundable, so net cost $0.
3. ⚠️ Owner: confirm plan-edit enforcement live after deploy (1/2/3 free edits).

### P1 — Direct selling (days 1–3, owner executes with drafted assets)

The fastest income for a resume tool is warm direct outreach, not ads:

1. **Personal network blast:** 20 contacts/day — friends, ex-colleagues, career changers. Personal note + `LAUNCH20` link. Expect 3–5% conversion → 1 sale in week one.
2. **Job-seeker communities (daily, helpful-first):** Reddit r/resumes, Facebook job groups, Telegram/WhatsApp job groups. Give free resume advice; drop the `pricing?utm_source=community` link only when asked or in your own post.
3. **University career centers:** 10 email template (draft for owner) — offer free demo + discount code for students.
4. **Product Hunt launch:** prep tagline, first comment, 3 screenshots (owner publishes with their account). Classic 24–48h traffic spike for SaaS tools.

### P2 — Conversion hardening (next session — site code, 10-file cap reached today)

1. Pricing trust copy: refund note, "Secure Stripe checkout", ATS-optimization guarantee language (copy only).
2. Sticky pricing CTA + FAQ objection answers above the fold.
3. GA4 (`VITE_GA_MEASUREMENT_ID` — owner provides) to measure everything.
4. Testimonial slots (fill after first 3 real customers — never fabricated).

### P3 — Compounding (weeks 2–4)

1. Programmatic SEO (EN/FR/ES job-title pages) — slow burn, wins months 2–6.
2. Referral: "give 20%, get 20%" (code-level only).
3. Reviews: Trustpilot/G2 from real customers only.
4. Revisit paid ads via `owner_funded` only after checkout + tracking are proven (see §1).

## §3 — KPIs (honest targets)

| Metric           | Now     | 7 days                     | 30 days            |
| ---------------- | ------- | -------------------------- | ------------------ |
| Paid subscribers | 0       | 1–3 (direct outreach)      | 5–10 ($50–150 MRR) |
| Checkout test    | pending | ✅ done                    | —                  |
| Traffic          | ~0      | 20–50/day (community + PH) | 100+/day           |

**Realistic:** first sale within 7 days via warm outreach if the owner sends the daily batches. SEO compounds afterward. Ads re-enter only after the money path is proven.

## §4 — Owner checklist (priority order)

- [ ] 1. Test purchase on the live checkout (own card, refundable)
- [ ] 2. Send 20 personal outreach messages/day (drafts ready on request)
- [ ] 3. Publish Product Hunt launch (assets ready on request)
- [ ] 4. Post daily in 2–3 job-seeker communities (helpful-first)
- [ ] 5. Provide `VITE_GA_MEASUREMENT_ID`
- [ ] 6. Approve Phase-2 site copy changes (next session)
- [ ] 7. AdSense: disable Auto Ads → wait → Request review (background revenue)

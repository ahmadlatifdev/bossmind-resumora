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

## §5 — Ready-to-send message pack (EN/FR/ES)

All copy is honest (real features only: ATS-safe tailoring, EN/FR/ES, secure Stripe checkout, LAUNCH20 = 20% off first 20). Use the documented UTM links; TikTok/WhatsApp use the DM link (utm_source=dm).

### 5.1 Facebook post (page + personal)

**EN:** Stop sending the same resume everywhere. Resumora tailors it to each job posting — honestly, ATS-safe, in English/French/Spanish. Launch week: 20% off the first 20 users with code `LAUNCH20`. → https://resumora.net/pricing?utm_source=facebook&utm_medium=social&utm_campaign=launch_first20

**FR:** Arrêtez d'envoyer le même CV partout. Resumora l'adapte à chaque offre — sans rien inventer, compatible ATS, en français/anglais/espagnol. Lancement : -20 % pour les 20 premiers, code `LAUNCH20`. → https://resumora.net/pricing?utm_source=facebook&utm_medium=social&utm_campaign=launch_first20

**ES:** Deja de enviar el mismo currículum a todos lados. Resumora lo adapta a cada oferta — sin inventar nada, apto para ATS, en español/inglés/francés. Lanzamiento: 20 % de descuento para los primeros 20, código `LAUNCH20`. → https://resumora.net/pricing?utm_source=facebook&utm_medium=social&utm_campaign=launch_first20

### 5.2 Instagram story / caption

**EN:** Your resume ≠ the job posting. Tailor it in 3 steps — EN/FR/ES, ATS-safe. 20% off first 20 · code `LAUNCH20`. (link sticker → https://resumora.net/pricing?utm_source=instagram&utm_medium=social&utm_campaign=launch_first20)

**FR:** Votre CV ≠ l'offre d'emploi. Adaptez-le en 3 étapes — FR/EN/ES, compatible ATS. -20 % pour les 20 premiers · code `LAUNCH20`.

**ES:** Tu CV ≠ la oferta de empleo. Adáptalo en 3 pasos — ES/EN/FR, apto para ATS. 20 % de descuento para los primeros 20 · código `LAUNCH20`.

### 5.3 TikTok caption + hook

**EN:** POV: you send the same resume to 50 jobs and get zero replies. Fix: paste resume + job description → Resumora tailors every bullet honestly, ATS-safe, EN/FR/ES. 20% off first 20 — code `LAUNCH20`. → https://resumora.net/pricing?utm_source=dm&utm_medium=direct&utm_campaign=launch_first20

**FR:** Tu envoies le même CV à 50 offres et zéro réponse ? Colle ton CV + l'offre → Resumora adapte chaque ligne, sans rien inventer, ATS-safe. -20 % code `LAUNCH20`. → https://resumora.net/pricing?utm_source=dm&utm_medium=direct&utm_campaign=launch_first20

**ES:** ¿Envías el mismo CV a 50 ofertas y cero respuestas? Pega tu CV + la oferta → Resumora adapta cada línea, sin inventar nada, apto ATS. 20 % de descuento, código `LAUNCH20`. → https://resumora.net/pricing?utm_source=dm&utm_medium=direct&utm_campaign=launch_first20

### 5.4 WhatsApp warm outreach (friends / career changers / coaches — warm contacts only, never bulk cold)

**Friend (EN):** Hey! I launched a resume tool — Resumora tailors your resume to each job posting (ATS-safe, EN/FR/ES). First 20 users get 20% off with `LAUNCH20`. Want me to run your resume through it? https://resumora.net/pricing?utm_source=dm&utm_medium=direct&utm_campaign=launch_first20

**Career changer (FR):** Salut ! J'ai lancé Resumora — il adapte ton CV à chaque offre (compatible ATS, FR/EN/ES). -20 % pour les 20 premiers avec `LAUNCH20`. Je te fais un essai ? https://resumora.net/pricing?utm_source=dm&utm_medium=direct&utm_campaign=launch_first20

**Coach/recruiter (ES):** Hola, lancé Resumora — adapta CVs a cada oferta de forma honesta y apta para ATS (ES/EN/FR). Tus clientes pueden probarlo con 20 % de descuento, código `LAUNCH20`. ¿Te comparto el enlace? https://resumora.net/pricing?utm_source=dm&utm_medium=direct&utm_campaign=launch_first20

### 5.5 Community posts (Reddit r/resumes, FB groups — helpful-first, link only when asked)

**EN:** I keep seeing the same resume mistake: people copy the job posting's wording into their resume, and recruiters spot it instantly. What worked for me: rewrite each bullet around your own measurable result, then match 2–3 skills from the posting. I built a small tool that does this automatically in EN/FR/ES — happy to share if anyone wants it.

### 5.6 Automatic sending — exact blockers & unblock steps

| Channel       | Auto-publish ready?                             | What's missing                                                                                              |
| ------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Facebook Page | ✅ script exists (`scripts/publish-social.mjs`) | `FACEBOOK_PAGE_ACCESS_TOKEN` + `FACEBOOK_PAGE_ID` in env (absent now)                                       |
| Instagram     | ⚠️ script path exists                           | FB Page token + IG business account linked to the page + long-lived IG token                                |
| TikTok        | ⚠️ script path exists                           | `TIKTOK_ACCESS_TOKEN` — owner must finish OAuth at `/auth/tiktok/start` (app review resubmitted 2026-12-19) |
| WhatsApp      | ❌ no integration in repo                       | Manual send, or owner sets up WhatsApp Business API (new credentials)                                       |

**Auto-send plan:** once the owner provides the tokens above, the drafts in §5 can be published automatically through `scripts/publish-social.mjs` (FB/TikTok/IG) on a daily rotation — EN → FR → ES. WhatsApp stays manual (warm contacts only; bulk cold WhatsApp risks account bans).

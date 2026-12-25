# Fastest path to first income (this week) - Launch Playbook

> **LinkedIn DROPPED FOREVER (2026-12-25).** Skip the LinkedIn posts and LinkedIn DM templates
> below. Active socials = Facebook + Instagram + TikTok.

Goal: land the first Stripe payment within 24-72h using organic posting + direct outreach.

## Offer

**20% off for the first 20 customers** — promo code `LAUNCH20` (already created in Stripe, 20% off, one-time, max 20 redemptions). All three Payment Links have "allow promotion codes" enabled, so `LAUNCH20` is accepted at checkout.

## Primary UTM links

- LinkedIn: `https://resumora.net/pricing?utm_source=linkedin&utm_medium=social&utm_campaign=launch_first20`
- Facebook: `https://resumora.net/pricing?utm_source=facebook&utm_medium=social&utm_campaign=launch_first20`
- Instagram: `https://resumora.net/pricing?utm_source=instagram&utm_medium=social&utm_campaign=launch_first20`
- Generic/DM: `https://resumora.net/pricing?utm_source=dm&utm_medium=direct&utm_campaign=launch_first20`

## Ready-to-post launch copy

### Personal LinkedIn post (EN)

> Your resume should never look like a copy of the job posting — recruiters notice in seconds.
> I built Resumora to fix that: paste your resume + a job description, and it tailors your bullets honestly (no fabricated claims), ATS-safe, in English, French, and Spanish.
> Launch week: **20% off for the first 20 users** with code `LAUNCH20`.
> → https://resumora.net/pricing?utm_source=linkedin&utm_medium=social&utm_campaign=launch_first20

### LinkedIn Company Page post (EN)

> Job search is hard enough — your resume shouldn't read like a copy-paste of the posting.
> Resumora tailors your resume to each job in EN/FR/ES, ATS-safe, with secure Stripe checkout.
> Launch offer: **20% off the first 20** — code `LAUNCH20`.
> Start here → https://resumora.net/pricing?utm_source=linkedin&utm_medium=social&utm_campaign=launch_first20

### Facebook post (EN)

> 📄 Stop sending the same resume everywhere. Resumora tailors it to each job posting — honestly, ATS-safe, in English/French/Spanish.
> 🎉 Launch: **20% off the first 20 users** with code `LAUNCH20`.
> 👉 https://resumora.net/pricing?utm_source=facebook&utm_medium=social&utm_campaign=launch_first20

### Instagram Story (text + link sticker)

> Your resume ≠ the job posting. Tailor it in 3 steps — EN/FR/ES.
> 20% off first 20 · code LAUNCH20
> (link sticker → https://resumora.net/pricing?utm_source=instagram&utm_medium=social&utm_campaign=launch_first20)

### French (LinkedIn / FB)

> Votre CV ne devrait pas ressembler à une copie de l'offre d'emploi. Resumora l'adapte à chaque poste — sans rien inventer, compatible ATS, en français/anglais/espagnol.
> Lancement : **-20 % pour les 20 premiers** avec le code `LAUNCH20`.
> → https://resumora.net/pricing?utm_source=linkedin&utm_medium=social&utm_campaign=launch_first20

### Spanish (LinkedIn / FB)

> Tu currículum no debería parecer una copia de la oferta. Resumora lo adapta a cada puesto — sin inventar nada, apto para ATS, en español/inglés/francés.
> Lanzamiento: **-20 % para los primeros 20** con el código `LAUNCH20`.
> → https://resumora.net/pricing?utm_source=linkedin&utm_medium=social&utm_campaign=launch_first20

### TikTok post (EN/FR/ES)

> **(EN)** Your resume shouldn't read like the job posting. Tailor it in 3 steps - honest AI, ATS-safe, EN/FR/ES. 20% off the first 20 with code LAUNCH20.
> **(FR)** Votre CV ne devrait pas ressembler à l'offre. Adaptez-le en 3 étapes - IA honnête, compatible ATS, FR/EN/ES. -20 % pour les 20 premiers avec le code LAUNCH20.
> **(ES)** Tu CV no debería parecer la oferta. Adáptalo en 3 pasos - IA honesta, apto para ATS, ES/EN/FR. -20 % para los primeros 20 con el código LAUNCH20.
> Link: https://resumora.net/pricing?utm_source=tiktok&utm_medium=social&utm_campaign=launch_first20

## Direct-message templates (send 10-20/day)

### Job seekers

- EN: "Hi {name} - saw you're in {field}. Quick one: if your resume still reads like the job posting, recruiters notice. I built Resumora to tailor it in 3 steps (EN/FR/ES, ATS-safe). This week it's 20% off with code LAUNCH20 → {pricing UTM link}. Want me to walk you through it?"
- FR: "Bonjour {name} — votre CV ressemble-t-il à l'offre ? Resumora l'adapte en 3 étapes (FR/EN/ES, compatible ATS). -20 % cette semaine, code LAUNCH20 → {lien}."
- ES: "Hola {name} — ¿tu CV se parece a la oferta? Resumora lo adapta en 3 pasos (ES/EN/FR, apto ATS). -20 % esta semana, código LAUNCH20 → {enlace}."

### Career coaches

- EN: "Hi {name} — I know you help clients polish their resumes. Resumora automates the tailoring step (JD keyword alignment, no fabricated claims, EN/FR/ES) so you can take more clients. 20% off this week — code LAUNCH20 → {link}."

### HR / recruiters

- EN: "Hi {name} — as a recruiter you see copy-paste resumes daily. Resumora helps candidates tailor honestly to each posting (ATS-safe, multilingual). We're running a launch offer — 20% off first 20 with LAUNCH20 → {link}."

## Optional paid ads ($10–$20/day)

### LinkedIn Ads (Campaign Manager)

- Objective: Website visits / Engagement → destination `{pricing UTM link}`.
- Audience: CA/US/UK/FR/ES · job seekers, career coaches, HR/recruiters · 25–55.
- Budget: $10–$20/day, 7 days.
- Creative: single image (resumora-logo / og-image) or video (`public/social-ready/tailor-en.mp4`), headline "Tailor your resume — not copy it", CTA "Learn more".
- Ad copy EN/FR/ES: reuse the post copy above with the `LAUNCH20` offer.

### Meta Ads (Facebook/Instagram)

- Objective: Traffic → destination `{pricing UTM link}`.
- Audience: same regions/targeting.
- Budget: $10–$20/day.
- Creative: `tailor-en/fr/es.mp4` (9:16) with the launch offer overlay; link to `{pricing UTM link}`.
- Note: **requires ad account + billing — do not auto-launch; document only.**

## Tracking

- GA4 gtag is **disabled until cookie consent** (see `src/components/CookieConsent.tsx`); it does not block auth/Stripe.
- UTM params flow through `?utm_source=...&utm_medium=...&utm_campaign=...` on `/pricing`; `stripeCheckout.js` preserves `client_reference_id` + `prefilled_email` regardless of UTMs.
- Source of truth for conversions: **Stripe Dashboard** — filter Checkout Sessions / Payments by `payment_link` (or by `client_reference_id`) and cross-reference the UTM campaign in your analytics; or view Payment Link conversion count in Dashboard → Payment Links.

## Stripe status (verified 2026-12-19)

- 3 active Payment Links (Basic $29, Pro $49, Business $79); Basic + Business URLs corrected (typos `1`→`i`, `1`→`l`).
- Promo code `LAUNCH20` (20% off, once, max 20) + all 3 links have promotion codes enabled.
- Script: `node scripts/stripe-launch-promo.mjs` (dry-run) / `--apply`.

## First-payment timeline assumptions

- Day 1–2: post + send DMs → first 5–10 clicks.
- Day 2–3: first `LAUNCH20` redemptions → first payment settles (Stripe payout ~2 business days).
- Review: track `LAUNCH20` redemptions in Stripe Dashboard → Promotion codes.

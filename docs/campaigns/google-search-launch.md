# Google Search Launch Campaign — Preparation Sheet

Status: **PAUSED / ready to create.** No Google Ads API credentials exist, so this is a
click-by-click Google Ads guide + a Google Ads Editor import CSV. Activate only after
adding billing + conversion tracking.

## Guardrails

- Total budget: **$10/day**. Brand + high-intent exact/phrase Search only (NOT Performance Max first).
- Manual CPC or Maximize Clicks with a **max CPC cap $1.50**.
- Geo/language: Canada + UK + France/Spain as the ad-group split dictates.
- Pause rule: pause any ad group with **0 conversions after $70–$100** or **CPA > plan price**.

## Destination (with UTM)

`https://resumora.net/pricing?utm_source=google&utm_medium=cpc&utm_campaign=launch_first20`

## Campaign structure

- Campaign: **`Resumora_Launch_Google_Search`** — Search, budget $10/day.
- **Ad group 1 — Brand**: keywords `[resumora]`, `[resumora.net]`, `"resumora"`.
- **Ad group 2 — EN**: `"ai resume tailor"`, `"tailor resume to job description"`, `"ats resume checker"`, `"resume tailoring tool"` (phrase/exact).
- **Ad group 3 — FR**: `"adapter cv offre emploi"`, `"cv ats ia"`.
- **Ad group 4 — ES**: `"adaptar curriculum oferta empleo"`, `"cv ats ia"`.

## Negative keywords (campaign level)

`free, template, templates, examples, example, jobs, salary, download, crack, internship, government, reddit, pdf`

## Responsive Search Ads (RSA)

### EN — headlines (pick 15)

1. Tailor Your Resume to Any Job
2. ATS-Safe Resume Tailoring
3. Fix Copy-Paste Resumes
4. Resume Tailoring Tool
5. Match the Job Description
6. EN · FR · ES Resumes
7. 20% Off First 20 — LAUNCH20
8. Tailor, Don't Copy
9. Beat the ATS Filter
10. Resume Studio + Tailoring
11. Pro Plan — Best Value
12. Business Plan — Unlimited
13. Secure Stripe Checkout
14. No Subscription — One-Time
15. Try Resumora Today

### EN — descriptions (4)

1. Tailor your resume to the job in 3 steps — ATS-safe, EN/FR/ES. 20% off first 20 with code LAUNCH20.
2. Stop copy-pasting the job posting. Resumora aligns your bullets honestly and ATS-safe.
3. Pro plan = everything in Basic plus Luxury PDFs. One-time payment, no subscription.
4. Secure checkout via Stripe. Launch offer: 20% off the first 20 customers.

### FR — headlines

1. Adaptez votre CV à chaque offre
2. CV compatible ATS
3. Ne copiez plus l'offre d'emploi
4. Outil d'adaptation de CV
5. -20 % pour les 20 premiers
6. CV en FR · EN · ES
7. Adaptez, ne copiez pas
8. Passez le filtre ATS

### FR — descriptions (4)

1. Adaptez votre CV à l'offre en 3 étapes — compatible ATS. -20 % avec le code LAUNCH20.
2. Ne copiez plus l'offre d'emploi. Resumora aligne vos points honnêtement.
3. Plan Pro : tout le plan Basic + PDF premium. Paiement unique, sans abonnement.
4. Paiement sécurisé Stripe. Offre de lancement : -20 % pour les 20 premiers.

### ES — headlines

1. Adapta tu CV a cada oferta
2. CV apto para ATS
3. Deja de copiar la oferta
4. Herramienta de adaptación de CV
5. -20 % para los primeros 20
6. CV en ES · EN · FR
7. Adapta, no copies
8. Supera el filtro ATS

### ES — descriptions (4)

1. Adapta tu CV a la oferta en 3 pasos — apto para ATS. -20 % con el código LAUNCH20.
2. Deja de copiar la oferta de empleo. Resumora alinea tus logros con honestidad.
3. Plan Pro: todo el plan Basic + PDF premium. Pago único, sin suscripción.
4. Pago seguro con Stripe. Oferta de lanzamiento: -20 % para los primeros 20.

## Sitelinks

- Pricing → `https://resumora.net/pricing?utm_source=google&utm_medium=cpc&utm_campaign=launch_first20`
- Reels → `https://resumora.net/reels`
- Privacy → `https://resumora.net/privacy`
- Terms → `https://resumora.net/terms`

## Click-by-click setup (Google Ads)

1. **Conversion tracking**: Tools → Conversions → Website purchase (Google Ads tag + event snippet, consent-gated). Import conversions from GA4 only if a GA4 property is linked.
2. **Billing**: Tools → Billing → add card.
3. **Campaign**: + New campaign → Search → Website visits → Manual CPC (or Maximize Clicks with $1.50 CPC cap) → budget $10/day.
4. **Keywords + RSAs**: add the ad groups/keywords/RSAs above; paste negative keywords at campaign level.
5. **Publish as PAUSED**; activate only after conversion tracking + billing confirmed.

## Editor import CSV

`docs/campaigns/google-search-keywords.csv` (import via Google Ads Editor → Make multiple changes → paste).

## Break-even CPA (after LAUNCH20 20% off)

- Pro: $49 → **$39.20** gross → break-even CPA ≈ **$39**.
- Business: $79 → **$63.20** gross → break-even CPA ≈ **$63**.
- Pause any ad group with 0 conversions after $70–$100 or CPA > plan price.

## Cheapest start order

1. **Google Brand** ($10/day, or split $5 brand + $5 EN) — highest intent, lowest CPA.
2. **Meta Canada only** ($5/day) — if budget must be minimized.
3. Add generic Search (EN/FR/ES) + Meta EU market only after Brand proves conversion.

# Google Search launch · paused

Use the [unified 20% budget](budget-guardrail.md). Count each sale once across Google
Search, Facebook, Instagram, WhatsApp Business, LinkedIn, TikTok and any approved additions.
Use the lowest daily, trailing seven-day and month-to-date net-income limits. Include
gross credit-funded spending and all open commitments. Keep at least 80% of net earnings
in `net20`. A nonpositive window gives $0. Only the owner can approve pre-sales minimums
within explicit daily and lifetime limits. Positive net ends the exception.

Check [Advertising budget](https://resumora.net/admin/master#advertising) and
`GET /api/admin/ads-guardrail-status`. Stop manually on a hold, missing data or a report
60 minutes old. Follow [all release conditions](all-channels-launch-sheet.md). Require
specific owner approval and enforceable spending caps before activation.

## Search allocation

Use **40%** of the allowed total in the standard split. Limit combined Brand and EN/FR/ES
exact or phrase Search groups to `googleEffective`. Use Canada, UK, France and Spain
as appropriate for each group. Use a $1.50 maximum CPC. Check the campaign budget
after any CSV import.

Google Ads → Billing → Promotions shows the credit terms. Confirm eligibility, activation,
balance and expiry of the **$500 USD** offer. Track actual use separately. Full coverage
costs $0 cash and counts in full toward the cap. Pause before depletion or expiry for review.
Keep the campaign paused if automatic cash spending cannot be prevented.

Stop at **$70 with zero purchases**, **ROAS below 2.5×**, or **seven-day CPA above the
LAUNCH20 price** for the relevant plan. Basic is **$23.20**, Pro **$39.20** and Business
**$63.20**. Pause the affected group in the provider console. Hold its channel until review.

## Destination (with UTM)

`https://resumora.net/pricing?utm_source=google&utm_medium=cpc&utm_campaign=launch_first20`

## Campaign structure

- Campaign: **`Resumora_Launch_Google_Search`** — Search, limited to `googleEffective`.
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
3. **Campaign**: + New campaign → Search → Website visits → Manual CPC (or Maximize Clicks with $1.50 CPC cap) → use the approved remaining `googleEffective` limit.
4. **Keywords + RSAs**: add the ad groups/keywords/RSAs above; paste negative keywords at campaign level.
5. **Keep as a paused draft.** Check conversions, billing, available credit, the guardrail and owner approval.

## Editor import CSV

`docs/campaigns/google-search-keywords.csv` (import via Google Ads Editor → Make multiple changes → paste).

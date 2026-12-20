# LinkedIn Ads Launch Campaign — Preparation Sheet

Status: **PAUSED / ready to build.** No LinkedIn Ads API credentials exist; this is a
click-by-click LinkedIn Campaign Manager guide + copy/targeting blocks. **Do NOT activate**
until Insight Tag + conversion are verified, billing is added, the 3-channel guardrail reports
an effective LinkedIn budget > $0, and the owner explicitly approves.

## Guardrails

- **Minimum budget:** LinkedIn requires **$10/day per ad set**. Suggested start: **$10–$15/day
  total** (Canada EN/FR single ad set, or Canada + France/Spain split). Never exceed the
  guardrail `linkedinEffective` budget returned by `GET /api/admin/ads-guardrail-status` or
  `node scripts/ads-budget-guardrail.mjs`.
- **3-channel 20% guardrail (default `net20`):** total spend across Google/Meta/LinkedIn ≤ 20%
  of net income; `net <= 0` ⇒ $0 + PAUSED. **Owner-funded mode (`owner_funded`)** can fund ads
  at net $0 up to `externalDailyBudgetUsd` + `hardCeilingUsd`, split 40/35/25
  Google/Meta/LinkedIn. Because LinkedIn needs ≥ $10/day per ad set, `owner_funded` needs
  `externalDailyBudgetUsd >= 40` for LinkedIn to receive ≥ $10 effective (e.g. $40 → Google $16 /
  Meta $14 / LinkedIn $10) — see `docs/campaigns/budget-guardrail.md`.
- **Expected high CPC:** LinkedIn CPCs are typically **$5–$11 USD**; bid carefully and watch
  CPA from day one.
- **Pause/kill rules (any one):** **0 purchases after $70–$100** spend, **7-day CPA > plan
  price**, or **ROAS < 2.5×**. Also pause/rotate any creative with sustained CPC > $11 and no
  conversions.
- Costs/budgets are in USD; monitor Stripe net after fees (`LAUNCH20` 20% off).

## Destination (with UTM)

`https://resumora.net/pricing?utm_source=linkedin&utm_medium=paid&utm_campaign=launch_first20`

Attribution is preserved through checkout (`client_reference_id="uid|<query>"` / metadata) into
the redacted Firestore `revenue_ledger` (channel = `linkedin`).

## Campaign structure

- **Campaign:** `Resumora_LinkedIn_Paid_Conversions`
- **Objective:** **Website Visits** (optimize later to Conversions after 15–25 conversions) or
  **Lead Gen** for the Document Ad lead magnet with manual follow-up.
- **Placements:** **LinkedIn Feed only** initially (turn off Audience Network / other placements).
- **Audience expansion:** OFF initially (keep tight 1,000–5,000 matched audience).
- **Budget:** $10/day minimum per ad set; start with **$10–$15/day total**.
- **Bidding:** **Manual CPC starting $2–$3 USD** bid cap (or Maximum Delivery if Manual CPC
  under-delivers). Expect $5–$11 CPC; do not auto-scale.
- **Schedule:** run continuously while guardrail allows; review daily for first 7 days.

### Ad sets (pick one start, add second only after first proves CPA)

| Ad set                   | Location       | Language | Audience                                               | Budget      |
| ------------------------ | -------------- | -------- | ------------------------------------------------------ | ----------- |
| `LinkedIn_CA_EN_FR`      | Canada         | EN + FR  | 22–54, job seeker / career coach / HR / recruiter / TA | $10–$15/day |
| `LinkedIn_FR_ES` (later) | France + Spain | FR + ES  | Same interest/title filters, local language            | $10/day min |

### Targeting

- **Locations:** Canada, United States, United Kingdom, France, Spain (start Canada; expand
  only after first purchase).
- **Age:** 22–54.
- **Job titles / functions:** `Job Seeker`, `Career Coach`, `HR`, `Recruiter`, `Talent
Acquisition` — use LinkedIn's Job Titles + Job Functions/Industries; keep audience narrow
  **~1,000–5,000** matched/target for repeat exposure.
- **Interests/skills (optional narrow):** Resume writing, Job search, Career development,
  Interview prep, LinkedIn Learning career content.
- **Exclude:** existing customers (upload the Stripe/Resumora customer email list as a matched
  audience and exclude it), current employees/self, irrelevant students if conversion poor.
- **Retargeting (after Insight Tag live):** build a **Matched Audience → Website visitors**
  (Insight Tag, 30–90 days, exclude purchasers) — retarget `/pricing` + `/resume-studio`
  visitors with the direct offer. Retargeting is usually the lowest-CPA LinkedIn audience.

## Ad formats

1. **Document Ad — 4-page ATS Resume Playbook (lead magnet)**
   - Upload a 4-page PDF titled **“The ATS Resume Playbook”** (no fabricated claims).
   - Page outline (create/export before upload):
     1. Cover: “The ATS Resume Playbook — Tailor honestly, pass the filter” + Resumora.net.
     2. What ATS screening actually checks: keywords, role alignment, readable structure.
     3. The 3-step honest tailoring method: read the job post → map evidence → rewrite bullets
        without inventing experience.
     4. Checklist + CTA: `LAUNCH20` 20% off first 20 → resumora.net/pricing (UTM link above).
   - Document Ad CTA: “Download” (Collect leads via Lead Gen Form if using Lead Gen objective,
     or drive to `/pricing` with the UTM link).
2. **Single Image** — `public/og-image.png` or `public/resumora-logo.png` with headline overlay
   (“Tailor your resume — not copy it”).
3. **Video** — `public/social-ready/tailor-en.mp4` (EN), `tailor-fr.mp4` (FR), `tailor-es.mp4`
   (ES), square/vertical crop, subtitles recommended (sound-off feed).

## Ad copy (EN / FR / ES) — accurate claims only

Plans after LAUNCH20 (20% off first 20, one-time payment, no subscription): **Basic $23.20 USD
($29)**, **Pro $39.20 USD ($49) — Best Value**, **Business $63.20 USD ($79)**.

### EN

- **Intro text:** "Your resume shouldn't read like a copy of the job posting. Resumora tailors
  it to each job in 3 steps — honest AI tailoring (no fabricated experience), ATS-safe, in
  English, French, and Spanish. Launch offer: **20% off the first 20** with code `LAUNCH20`."
- **Headline:** "Tailor your resume to the job — honestly, ATS-safe"
- **CTA:** "Start your tailored resume" (or "Download" for the Document Ad)
- **Plan line:** "Basic $23.20 · **Pro $39.20 (Best Value)** · Business $63.20 — USD, one-time
  payment. Secure Stripe checkout."

### FR

- **Intro text:** "Votre CV ne devrait pas ressembler à une copie de l'offre d'emploi. Resumora
  l'adapte à chaque poste en 3 étapes — IA honnête (aucune expérience inventée), compatible ATS,
  en français, anglais et espagnol. Offre de lancement : **-20 % pour les 20 premiers** avec le
  code `LAUNCH20`."
- **Headline:** "Adaptez votre CV à l'offre, honnêtement, compatible ATS"
- **CTA:** "Commencer mon CV adapté"
- **Plan line:** "Basic 23,20 $ · **Pro 39,20 $ (meilleur rapport qualité/prix)** · Business
  63,20 $ — USD, paiement unique. Paiement sécurisé Stripe."

### ES

- **Intro text:** "Tu currículum no debería parecer una copia de la oferta. Resumora lo adapta
  a cada puesto en 3 pasos — IA honesta (sin inventar experiencia), apto para ATS, en español,
  inglés y francés. Oferta de lanzamiento: **-20 % para los primeros 20** con el código
  `LAUNCH20`."
- **Headline:** "Adapta tu CV a la oferta, con honestidad y apto para ATS"
- **CTA:** "Empezar mi CV adaptado"
- **Plan line:** "Basic $23.20 · **Pro $39.20 (mejor opción)** · Business $63.20 — USD, pago
  único. Pago seguro con Stripe."

- **Destination for all ads:** `https://resumora.net/pricing?utm_source=linkedin&utm_medium=paid&utm_campaign=launch_first20`

## Pause / kill rules

- Pause any ad set/creative with **0 purchases after $70–$100** spend.
- Pause if **7-day CPA > plan price** (Basic $23.20 / Pro $39.20 / Business $63.20).
- Pause if **ROAS < 2.5×**.
- Reallocate within the same guardrail ceiling only; **never auto-scale** above it.
- If guardrail `paused=true` or LinkedIn effective budget drops, pause the campaign in Campaign
  Manager immediately.

## Activation checklist (all required)

- [ ] **Insight Tag live**: `VITE_LINKEDIN_PARTNER_ID` + `VITE_LINKEDIN_CONVERSION_ID` added as
      GitHub Secrets, redeployed, consent-gated tag verified in Campaign Manager (see
      `docs/campaigns/tracking-setup.md`).
- [ ] **Conversion created**: `Resumora_Purchase` event-specific conversion; test purchase
      fires `lintrk('track', { conversion_id })`.
- [ ] **Billing added**: Campaign Manager → Account settings → Billing → add payment method.
- [ ] **Campaign built PAUSED** per this sheet (Feed only, target audience, $10/day min, copy).
- [ ] **Guardrail effective LinkedIn budget > 0**: `GET /api/admin/ads-guardrail-status` (admin)
      or `node scripts/ads-budget-guardrail.mjs` shows `linkedinEffective >= 10` and
      `paused=false` (net20 with positive net, or `owner_funded` with `externalDailyBudgetUsd`
      and `hardCeilingUsd` set via `POST /api/admin/ads-funding-mode`).
- [ ] **Owner approval** — flip campaign to Active only after all above.

## Reference files

- Copy/targeting blocks: `docs/campaigns/linkedin-targeting.csv`
- All-platform launch steps: `docs/campaigns/all-channels-launch-sheet.md`
- Tracking setup: `docs/campaigns/tracking-setup.md`
- Budget guardrail: `docs/campaigns/budget-guardrail.md`

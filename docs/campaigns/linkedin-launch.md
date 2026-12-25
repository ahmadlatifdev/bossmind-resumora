# LinkedIn launch · paused

> **DROPPED FOREVER (2026-12-25).** LinkedIn is removed from Resumora.net. This document is
> retained as a historical record only — do NOT run LinkedIn ads, add a LinkedIn payment method,
> or use the LinkedIn organic posting instructions. Active socials = Facebook + Instagram + TikTok.

All paid platforms share the [20% net-income budget](budget-guardrail.md).
Use daily, trailing seven-day and month-to-date limits together. In `net20` a nonpositive
net gives $0. Only the owner can authorize a limited pre-sales `owner_funded` period.
Read the current remaining amount from `GET /api/admin/ads-guardrail-status`. Leave
the campaign paused if the report is missing, `paused=true`, the channel is held or
a binding limit cannot be enforced. Check [all release conditions](all-channels-launch-sheet.md)
and obtain explicit owner approval before any activation.

## LinkedIn allocation

The default **25%** share must reach **$10/day per ad set** before rounding.
Check that the available `linkedinEffective` amount also covers the minimum. At a
$40 shared ceiling this allows one $10 ad set before spending. Below $40 under
the default split, hold LinkedIn at $0. Only the owner can change funding or the
hard ceiling. Positive income, other caps and pause rules can still limit delivery.

Use the Resumora Page and confirm permission to advertise. Avoid the $250/day
continuous draft. Check the maximum possible charge against the shared daily
limit before considering any start date.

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
- **Budget:** $10/day minimum per active ad set within `linkedinEffective`.
- **Bidding:** **Manual CPC starting $2–$3 USD** bid cap (or Maximum Delivery if Manual CPC
  under-delivers). Expect $5–$11 CPC; do not auto-scale.
- **Schedule:** set a start and end date with an enforceable total. Review at least daily.

### Ad sets (pick one start, add second only after first proves CPA)

| Ad set                   | Location       | Language | Audience                                               | Budget      |
| ------------------------ | -------------- | -------- | ------------------------------------------------------ | ----------- |
| `LinkedIn_CA_EN_FR`      | Canada         | EN + FR  | 22–54, job seeker / career coach / HR / recruiter / TA | $10/day min |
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

- Pause any ad set/creative with **0 purchases at $70** spend.
- Pause if **7-day CPA > plan price** (Basic $23.20 / Pro $39.20 / Business $63.20).
- Pause if **ROAS < 2.5×**.
- Hold unused dollars until owner review. Never auto-scale.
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
- [ ] **Current budget covers at least one ad set.** `GET /api/admin/ads-guardrail-status` (admin)
      or `node scripts/ads-budget-guardrail.mjs --report "$REPORT"` shows `linkedinEffective >= 10` and
      `paused=false` (net20 with positive net, or `owner_funded` with `externalDailyBudgetUsd`
      and `hardCeilingUsd` set via `POST /api/admin/ads-funding-mode`).
- [ ] **Owner approval** — flip campaign to Active only after all above.

## Reference files

- Copy/targeting blocks: `docs/campaigns/linkedin-targeting.csv`
- All-platform launch steps: `docs/campaigns/all-channels-launch-sheet.md`
- Tracking setup: `docs/campaigns/tracking-setup.md`
- Budget guardrail: `docs/campaigns/budget-guardrail.md`

# Meta (Facebook/Instagram) Launch Campaign — Preparation Sheet

Status: **PAUSED / ready to create.** No Meta Ads API credentials exist, so this is a
click-by-click Meta Ads Manager guide + a reference CSV. Do NOT activate until tracking is
live, billing + the $10 credit are applied, `node scripts/ads-budget-guardrail.mjs --apply`
reports an effective budget > $0, **and** the owner explicitly approves.

## Guardrails

- Total Meta budget: **$10/day max** (Canada $5/day EN/FR + France or Spain $5/day = $10).
  Never exceed; the 20% net-income guardrail can force $0/day.
- **20% self-funding guardrail:** Meta spend ≤ 20% of net income (daily + trailing 7d), hard
  bootstrap ceiling $10/day total (Meta). **While net ≤ $0, effective budget is $0 and ads stay
  PAUSED.** Run `node scripts/ads-budget-guardrail.mjs` (dry-run) / `--apply` after the first
  paid sales; see `docs/campaigns/budget-guardrail.md`.
- Objective: **Sales (Purchase)**; fallback **Leads** only if the Purchase event can't be attributed.
- Placements: Automatic; exclude Audience Network if quality is poor.
- Pause rules (any one): **0 purchases after $70–$100** spend, **7-day CPA > plan price**, or
  **ROAS < 2.5×**. Reallocate within the same cap; never auto-scale.

## Meta $10 USD WhatsApp marketing ad credit workflow (credit-aware, tracked separately)

1. **Claim**: use the offer link/notification from Meta (Ads Manager / Business Suite banner or
   the email Meta sent for the WhatsApp Business marketing ad credit). Sign in to the Resumora
   ad account, select the ad account, and accept/claim the offer. If no offer banner appears,
   check **Billing → Payment settings → Credits/Promotions**; do not enter card details on
   unofficial pages.
2. **Verify**: confirm the credit balance, **expiry date**, **minimum spend**, and eligibility
   (currency, ad objective/placements, new vs existing ad account) in Billing before launching.
   Screenshot/record the expiry so the credit isn't wasted.
3. **Separate tracking**: log credit-funded spend separately from cash in the daily 15-min check
   (`docs/social-launch-execution.md`). Credit spend still obeys the pause/kill rules.
4. **Guardrail interaction**: while credit covers spend, **cash** spend is $0; once the credit is
   exhausted, Meta cash spend folds back into the 20% cash cap. The hard ceiling stays
   **$10/day total** regardless of credit balance.
5. **Activation gate (all required)**: tracking live (`VITE_META_PIXEL_ID` + Pixel Purchase verified;
   see `docs/campaigns/tracking-setup.md`) → billing + credit applied → guardrail
   `--apply` reports positive effective budget → **owner approval** → flip campaign Active.

## Activation gate (repeat)

Do NOT flip the campaign Active while `paused=true` (net ≤ $0). Required order:
tracking live → billing/credit applied → `node scripts/ads-budget-guardrail.mjs --apply` shows
Meta effective budget > $0 → owner approval.

## Destination (with UTM)

`https://resumora.net/pricing?utm_source=facebook&utm_medium=paid&utm_campaign=launch_first20`

## Campaign structure

- Campaign: **`Resumora_Launch_Meta_Conversions`** (Objective: Sales → Purchase; Campaign budget NOT used — set budgets at ad-set level).
- **Ad set A — Canada EN/FR** — $5/day, ages 22–54, locations Canada, languages EN+FR.
  Interests: Job search, Resume, Career change, LinkedIn, Indeed, Glassdoor, HR, Career coaching. Exclude existing customers (upload customer list if available).
- **Ad set B — France (or Spain)** — $5/day, ages 22–54, France (or Spain), language FR (or ES).
  Same interests.

## Creatives (3 per ad set + 1 static)

| #   | Format     | Asset                                                                    |
| --- | ---------- | ------------------------------------------------------------------------ |
| 1   | Video 9:16 | `public/social-ready/tailor-en.mp4` (Canada EN)                          |
| 2   | Video 9:16 | `public/social-ready/tailor-fr.mp4` (Canada FR / France)                 |
| 3   | Video 9:16 | `public/social-ready/tailor-es.mp4` (Spain)                              |
| 4   | Static 1:1 | before/after resume image (resumora-logo.png / og-image.png as fallback) |

## Primary text / headline / CTA (ready copy)

- **EN (Canada):** "Your resume shouldn't look like a copy of the job posting. Resumora tailors it to each job in 3 steps — ATS-safe, EN/FR/ES. Launch offer: **20% off the first 20** with code `LAUNCH20`."
  Headline: "Tailor your resume, not copy it" · CTA: "Learn More"
- **FR:** "Votre CV ne devrait pas ressembler à l'offre. Resumora l'adapte en 3 étapes (ATS, FR/EN/ES). -20 % pour les 20 premiers — code `LAUNCH20`."
  Headline: "Adaptez votre CV, sans copier" · CTA: "En savoir plus"
- **ES:** "Tu CV no debería parecer la oferta. Resumora lo adapta en 3 pasos (ATS, ES/EN/FR). -20 % para los primeros 20 — código `LAUNCH20`."
  Headline: "Adapta tu CV, sin copiarlo" · CTA: "Más información"

## Click-by-click setup (Meta Ads Manager → Ads Manager)

1. **Pixel**: Events Manager → Connect data → Web → add Pixel ID. Install the base Pixel code
   consent-gated (see `docs/campaigns/tracking-setup.md`) or via the existing CookieConsent flow.
2. **Billing**: Ad account → Payment settings → add card. (Required before activation.)
3. **Create campaign**: Campaigns → + Create → Objective **Sales** → conversion event **Purchase**
   (Pixel required). Manual campaign (no CBO).
4. **Ad set A (Canada)**: budget $5/day · audience as above · placements Automatic.
5. **Ad set B (France/Spain)**: budget $5/day · audience as above.
6. **Ads**: 3 video ads + 1 static per ad set; paste the copy above; destination = the UTM URL.
7. **Publish as PAUSED** (or keep draft). Flip to Active only after Pixel + billing confirmed.

## Reference CSV (for bulk reference; paste into Manager or use Ads API later)

`docs/campaigns/meta-launch.csv`

## Monitoring (Stripe)

- Stripe Dashboard → Promotion codes → filter `LAUNCH20` (redemptions).
- Stripe Dashboard → Payments (amount, net after fee) — break-even CPA below.

## Break-even CPA (after LAUNCH20 20% off)

- Basic: $29 → **$23.20** gross · Pro: $49 → **$39.20** gross · Business: $79 → **$63.20** gross.
- Rule: if a customer costs more than the plan price, or ROAS < 2.5×, pause that ad set/creative.
- Kill rule: 0 purchases after $70–$100 spend ⇒ pause and review creative/audience.

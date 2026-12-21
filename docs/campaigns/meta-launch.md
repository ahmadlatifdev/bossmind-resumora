# Facebook, Instagram and WhatsApp Business launch · paused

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

## Meta allocation

Facebook, Instagram and WhatsApp Business share **35%** of the allowed total.
Fund Canada EN/FR first, then France/Spain, at $5–$7 per funded region. The combined
maximum is $14/day and must stay within `metaEffective`. Keep settings in the reference
CSV subordinate to the daily result. Do not reassign a held regional share.

Stop at **$70 with zero purchases**, **ROAS below 2.5×**, or **seven-day CPA above the
LAUNCH20 price** for the relevant plan. Basic is **$23.20**, Pro **$39.20** and Business
**$63.20**. Pause the affected group in the provider console. Hold its channel until review.

## WhatsApp Business reconciliation

Track ads and paid WhatsApp marketing separately inside Meta. Use one stable invoice ID
for any click-to-WhatsApp charge reported on multiple platforms. Keep one expense with
the WhatsApp attribution and use a distinct invoice ID for each separate marketing charge.
Verify `facebookEffective`, `instagramEffective` and `whatsappEffective` against
`metaEffective` and both regional limits. Do not enter the Meta subtotal as an expense.
A failing group holds the entire Meta allocation.

## $10 WhatsApp credit

Check the offer in Meta Ads Manager → Billing → Payment settings → Credits/Promotions
or the original offer notice. Confirm minimum spend, eligible placements, balance
and expiry. Record actual credit used separately from cash. Count gross spend in the cap.
Apply the offer only to confirmed eligible WhatsApp costs. Full coverage gives $0 cash.
Hold for review before expiry or exhaustion. Never allow an automatic cash fallback.

## Destination (with UTM)

`https://resumora.net/pricing?utm_source=facebook&utm_medium=paid&utm_campaign=launch_first20`

## Campaign structure

- Campaign: **`Resumora_Launch_Meta_Conversions`** (Objective: Sales → Purchase; Campaign budget NOT used — set budgets at ad-set level).
- **Ad set A — Canada EN/FR** — $5–$7/day when funded, ages 22–54, locations Canada, languages EN+FR.
  Interests: Job search, Resume, Career change, LinkedIn, Indeed, Glassdoor, HR, Career coaching. Exclude existing customers (upload customer list if available).
- **Ad set B — France (or Spain)** — $5–$7/day when funded, ages 22–54, France (or Spain), language FR (or ES).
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
4. **Ad set A (Canada)**: use `metaRegions.canada` · audience as above · placements Automatic.
5. **Ad set B (France/Spain)**: use `metaRegions.franceSpain` · audience as above.
6. **Ads**: 3 video ads + 1 static per ad set; paste the copy above; destination = the UTM URL.
7. **Keep as a paused draft.** Check purchase reporting, credit terms, billing, available budget and owner approval.

## Reference CSV (for bulk reference; paste into Manager or use Ads API later)

`docs/campaigns/meta-launch.csv`

Review payments, LAUNCH20 redemptions, regional spend and performance daily.

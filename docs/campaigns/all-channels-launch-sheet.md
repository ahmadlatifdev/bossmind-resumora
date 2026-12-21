# Resumora paid campaign launch sheet

**Keep all paid drafts paused until the owner approves the amounts, accounts and dates.**
Organic search and organic social continue at $0. Use the [single shared budget](budget-guardrail.md)
for Google Search, Facebook, Instagram, WhatsApp Business, LinkedIn, TikTok and future approved
channels. Provider suggestions and CSV amounts never override a hold.

## Check today's limit

1. Combine all revenue once, less processing fees, refunds, disputes and tax. Use USD and UTC.
   Floor 20% of today's net, trailing seven-day net and calendar month-to-date net. Deduct
   earlier gross spend within each window, take the lowest remaining cap and apply the daily
   and lifetime ceilings. Deduct today's spend and outstanding commitments once. Keep at
   least 80% of positive earnings. Nonpositive net in any required window means $0 in `net20`.
2. Only the owner may approve a pre-sales exception. Set daily startup and hard limits,
   lifetime maximum and verified minimums for the selected platforms. Hold unselected
   amounts. The first positive net observation or 30 UTC days ends the exception permanently.
   Never charge extra owner funds or increase the ceiling automatically.
3. Open [Advertising budget](https://resumora.net/admin/master#advertising). Import a
   complete current report, preview it and confirm only verified figures. Check daily, weekly
   and monthly net, gross spend, open commitments, credit coverage and every pause reason.
   All paid platforms currently require manual enforcement.

| Group | Share | $40/day owner ceiling at zero net, nominal maximum | $100 net → $20 cap → $10 default ceiling, usable |
| --- | ---: | ---: | ---: |
| Google Search | 40% | $16 | $4 |
| Facebook + Instagram + WhatsApp Business | 35% | $14 | $0 |
| LinkedIn | 25% | $10 | $0 |
| TikTok | 0% | $0 | $0 |
| **Total** | **100%** | **$40 before startup minimums** | **$4 with $6 held** |

The $40 breakdown grants no approval. Use only selected minimums within each share. At $10,
hold Meta's $4 and LinkedIn's $2. Use 60/40 Google/Meta only with LinkedIn and TikTok
explicitly disabled and no additional channels.

### Exact UTM links (use these, do not improvise)

- **Google:** `https://resumora.net/pricing?utm_source=google&utm_medium=cpc&utm_campaign=launch_first20`
- **Meta (Facebook/Instagram):** `https://resumora.net/pricing?utm_source=facebook&utm_medium=paid&utm_campaign=launch_first20`
  (Instagram variants in `meta-launch.csv` use `utm_source=instagram`)
- **LinkedIn:** `https://resumora.net/pricing?utm_source=linkedin&utm_medium=paid&utm_campaign=launch_first20`

## Prepare each channel as a paused draft

### 1. Google Search

- [Google setup and ads](google-search-launch.md) · [Keyword import](google-search-keywords.csv)
- Use `Resumora_Launch_Google_Search` with Brand and EN/FR/ES exact or phrase keywords.
  Start with Search and a $1.50 manual CPC ceiling. Keep the **total** within `googleEffective`.
- Verify eligibility, available balance and expiry of the $500 Google credit in
  Google Ads → Billing → Promotions. Record actual coverage separately.

### 2. Meta

- [Meta setup and copy](meta-launch.md) · [Creative reference](meta-launch.csv)
- Use `Resumora_Launch_Meta_Conversions` with Sales → Purchase and retargeting.
  Read `metaRegions.canada` for Canada EN/FR and `metaRegions.franceSpain` for the
  France/Spain group. Use $5–$7 per funded region, never more than `metaEffective`
  across Facebook, Instagram and WhatsApp. At $14 this funds $7 per region.
- Reconcile the three individual spending lines and remaining amounts against Meta.
  Use the same invoice ID for a cross-listed click-to-WhatsApp charge. Record separate
  WhatsApp marketing expenses once in the same region and allocation.
- Check the $10 WhatsApp offer in Meta billing. Verify eligibility for the intended
  placements and any required spend. Record only credit actually applied.

### 3. LinkedIn

- [LinkedIn setup and copy](linkedin-launch.md) · [Targeting reference](linkedin-targeting.csv)
- Confirm Resumora Page access and the correct ad account. Keep
  `Resumora_LinkedIn_Paid_Conversions` paused. Use Website Visits, LinkedIn Feed,
  and a Canadian audience of coaches, HR professionals and recruiters. Use matched
  audiences for retargeting when eligible.
- Require `linkedinEffective >= 10` for one ad set. Each additional set requires
  another $10/day within the same share. Replace the $250/day continuous draft
  with a bounded schedule only after approval. If an enforceable spend limit is
  unavailable, leave paid delivery paused.

### 4. TikTok

Keep at $0 until the owner confirms a real public profile, API approval and explicit
enablement. An approved 15% share scales the other three shares proportionally
unless a complete split is provided. Recheck all minimums. Never invent account details.

## Release and review

- [ ] Verify all accounts, conversion reporting, billing, available credits and expiry.
      Use the existing [tracking setup](tracking-setup.md). Keep drafts paused.
- [ ] Confirm the report is current, less than one hour old and on today's UTC date.
      Update it immediately after any material change. The CLI preview is
      `node scripts/ads-budget-guardrail.mjs --report "$REPORT"`. Use `--apply`
      only for a verified report. A saved report does not authorize delivery.
- [ ] Check each remaining limit and maximum possible charge. Leave the platform paused
      if a daily or lifetime maximum cannot be guaranteed. Honor every minimum and hold.
- [ ] Count credit-funded spend at gross cost. Full verified coverage means $0 cash.
      Stop before credit depletion or expiry. Never switch automatically to cash.
- [ ] Stop at $70 with zero purchases across the pool or for any single group, ROAS
      below 2.5×, or seven-day CPA above LAUNCH20 prices of Basic $23.20, Pro $39.20
      or Business $63.20. Keep the affected group on hold pending owner review.
- [ ] On an emergency, exhausted limits, missing data or unconfirmed calculations, use
      **Emergency stop** and pause every affected paid campaign in its provider console.
      Check that delivery has stopped. Organic activity remains active.

# Resumora launch sheet for all paid channels

**Keep paid campaigns paused until the owner approves each launch.** Organic Facebook,
Instagram, LinkedIn, organic search and manual TikTok activity stay active at $0.
Use the [unified 20% budget](budget-guardrail.md) before entering any paid amount.
All figures are USD. A CSV amount or a platform suggestion cannot override a hold.

## Establish today's limit

1. Use current UTC observations. Net equals gross revenue less Stripe fees, refunds,
   disputes and tax. In `net20`, floor 20% of today's net, trailing seven-day net and
   month-to-date net separately. Subtract the previous six days' spend from the weekly
   limit and prior calendar-month-to-date spend from the monthly limit. Use the lowest
   remaining limit and the $10 default daily hard ceiling. At net ≤ $0 all paid budgets are $0.
2. Before sales, only the owner can authorize `owner_funded`. Limit the first 30 UTC days
   to the smaller of `externalDailyBudgetUsd` and `hardCeilingUsd`. Enforce the net limits
   as soon as positive net appears or the window ends. Never raise a ceiling automatically.
3. Check the current report and `GET /api/admin/ads-guardrail-status`. Deduct today's
   actual spend once. Hold any unusable share. A zero channel amount means pause that
   channel. `paused=true` means pause all paid ads in every console.

| Channel | Share | $40 owner budget and $40 ceiling at zero net | $100 net → $20 cap → $10 default ceiling |
| --- | ---: | ---: | ---: |
| Google Search | 40% | $16 | $4 |
| Meta, Facebook and Instagram combined | 35% | $14 | $0 |
| LinkedIn | 25% | $10 | $0 |
| TikTok | 0% | $0 | $0 |
| **Usable before spend and other holds** | **100% allocated** | **$40** | **$4 with $6 held** |

At $10, Meta's rounded $4 and LinkedIn's $2 fall below minimums. Keep those dollars
unspent. Use 60/40 Google/Meta only if the owner explicitly disables both LinkedIn and
TikTok. The $40 calculation is illustrative and has no effect on live accounts.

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
  across Facebook and Instagram. At $14 this funds $7 per region.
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

- [ ] Confirm each account, conversion reporting, billing, credit eligibility and expiry.
      Follow the existing [tracking setup](tracking-setup.md). Import drafts only.
- [ ] Run `node scripts/ads-budget-guardrail.mjs --report "$REPORT"` with complete inputs.
      Review the gross limits and per-channel holds. The optional `--apply` saves the
      daily report in Firestore only. Never enter a fresh budget on top of unspent commitments.
- [ ] Confirm owner approval for the specific amounts, dates and platforms. Keep drafts
      paused if the report is missing, stale or invalid, or the limits cannot be enforced.
- [ ] Monitor aggregate spend, purchases and credit balances. Fully credited spend costs
      $0 cash and still counts at full value. Hold for review before depletion or expiry.
- [ ] Pause immediately at $70 with zero purchases (the low end of $70–$100), ROAS below
      2.5×, or seven-day CPA above the LAUNCH20 price of **Basic $23.20**, **Pro $39.20**
      or **Business $63.20**. Record the stop, hold the affected channel and review with
      the owner. Apply all platform stops manually, including global pauses and exhausted budgets.

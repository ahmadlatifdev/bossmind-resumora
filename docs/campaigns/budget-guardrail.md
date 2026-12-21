# Resumora paid advertising budget

**One budget covers Google Search, Facebook and Instagram together, LinkedIn and TikTok.**
The default `net20` policy limits total gross paid spend, including credits, to 20% of net income.
Organic posts, organic search and manual content cost $0 and continue during every paid hold.
Only the owner can approve a launch. This policy changes no platform settings.

## Calculate the available amount

Use USD and UTC calendar days. Net income is gross revenue minus Stripe fees, refunds,
disputes and tax. Keep cents until computing each limit. Include negative days in the sums.

| Window                               | Limit on gross spend           | Amount available for today's allocation                 |
| ------------------------------------ | ------------------------------ | ------------------------------------------------------- |
| Today                                | floor(20% × today's net)       | Daily limit                                             |
| Trailing seven days, including today | floor(20% × seven-day net)     | Weekly limit less spend on the previous six days        |
| Calendar month through today         | floor(20% × month-to-date net) | Monthly limit less this month's spend through yesterday |

Round remaining amounts down to whole dollars and clamp each at $0. Use the smallest
remaining amount and the owner’s `hardCeilingUsd` (default **$10/day total**).
Deduct today's gross spend from each channel's allocation once. A zero or negative net
in any required window gives all paid channels $0 in `net20`. Prior spend can exhaust a
window even with positive income. A refund can reduce today's cap below spend already
incurred. Pause immediately and review any overrun.

## Owner-funded launch

The audited owner setting `owner_funded` allows a pre-sales budget for up to 30 UTC days,
starting with `ownerFundedSince`. At zero net, the smaller of `externalDailyBudgetUsd` and
`hardCeilingUsd` applies. The external amount defaults to zero. A missing start date blocks
this mode until the owner records it through the funding endpoint. Pausing or changing
modes does not reset the original date.

A positive net observation in the reporting window ends the exception. From then on,
or on day 31, apply all three net limits as well as both owner limits. Count prior
owner-funded spend in the same windows. If the budget shrinks below spend, stop.
No automatic increase, transfer or change of mode is permitted.

## Allocate one ceiling

| Channel                                  | Default | Controls                                                                                                                   |
| ---------------------------------------- | ------: | -------------------------------------------------------------------------------------------------------------------------- |
| [Google Search](google-search-launch.md) |     40% | Brand and EN/FR/ES exact or phrase searches. Track the $500 Google offer separately.                                       |
| [Facebook and Instagram](meta-launch.md) |     35% | One combined Meta pool. Canada EN/FR and France/Spain each get $5–$7 when funded. Track the $10 WhatsApp offer separately. |
| [LinkedIn](linkedin-launch.md)           |     25% | Require at least $10 per ad set both before rounding the share and in remaining whole dollars.                             |
| TikTok                                   |      0% | Keep paused until the owner confirms API approval and a real live profile, and explicitly enables it.                      |

Use largest fractional remainders to distribute whole dollars. Equal remainders follow
Google, Meta, LinkedIn, TikTok order. Only explicit `linkedinEnabled=false` **and**
`tiktokEnabled=false` select the historical 60/40 Google/Meta split, with the remainder
going to Meta. Hold disabled shares and amounts below minimums. Never redistribute a hold.

Meta receives $0 below $5. A $5–$9 allocation funds Canada only, up to $7. From $10
through $14 split across both regions, with an odd dollar going to Canada. Hold any
excess above $14. Deduct each region's actual spend before testing its remaining minimum.

| Calculation before spending, with no other holds             | Ceiling | Google |          Meta | LinkedIn | TikTok | Held |
| ------------------------------------------------------------ | ------: | -----: | ------------: | -------: | -----: | ---: |
| Owner-funded at $0 net, both owner limits $40/day            |     $40 |    $16 | $14 ($7 + $7) |      $10 |     $0 |   $0 |
| $100 daily net gives a $20 cap, then the default $10 ceiling |     $10 |     $4 |            $0 |       $0 |     $0 |   $6 |
| `net20` at $0 net                                            |      $0 |     $0 |            $0 |       $0 |     $0 |   $0 |

The $10 ceiling produces raw shares of $4, $4, $2 and $0. Only Google clears its
minimum. The $40 calculation illustrates the policy and grants no spending approval.

## Stop rules and credits

- A global pause, budget exhaustion, missing current report or reported channel overrun
  sets all effective budgets to $0. Pause all paid campaigns in the provider consoles.
- Review each ad set or ad group. Stop at **$70 with zero purchases**, the conservative
  end of the $70–$100 range, or at **ROAS below 2.5×** on measured activity.
- Stop if seven-day cost per acquisition exceeds the applicable LAUNCH20 price.
  Basic is **$23.20**, Pro **$39.20** and Business **$63.20**. A failing group holds its
  whole channel for review. Keep its pause flag until the owner resolves it.
- Count the entire gross charge toward every limit. Cash equals gross spend less the
  confirmed credit applied today, so full coverage costs $0 cash. Record each offer's
  actual eligibility, cumulative use and expiry. Hold the affected channel when the next
  allocation could exhaust the balance, expiry is unknown or expiry is today or tomorrow.
  Review before any switch to cash. An advertised offer alone provides no credit.

## Daily report and controls

`functions/lib/adsGuardrail.js` computes the same decision for the admin API and the CLI.
The CLI reads USD balance transactions for the current month and at least 30 days.
Supply a complete local JSON report for the chosen UTC day. Keep reports out of version control.

| Field                                    | Required input                                                                                                                                                                                                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `date`                                   | UTC date as `YYYY-MM-DD`. Use `--date` for a past day.                                                                                                                                                                                                              |
| `spendByChannel`                         | Today's gross USD for each of `google`, `meta`, `linkedin`, `tiktok`, including confirmed credits.                                                                                                                                                                  |
| `metaSpendByRegion`                      | When Meta spent money, `canada` and `franceSpain` must sum to its total.                                                                                                                                                                                            |
| `priorSixSpendUsd`, `priorMonthSpendUsd` | Gross totals through yesterday across every platform. Each window is measured independently.                                                                                                                                                                        |
| `taxByDate`                              | Map of UTC dates to USD tax for the entire earnings window. Omitted dates mean confirmed zero tax.                                                                                                                                                                  |
| `metrics`                                | Per-channel list for every active group. Include `plan` (basic/pro/business), cumulative `spendUsd`, `purchases`, measured `roas`, seven-day `cpa7dUsd` when purchases exist, and applicable `paused` or `exhausted` flags. Required for channels with spend today. |
| `credits`                                | For each relevant `google` or `meta` offer, supply `active`, cumulative `usedUsd` including today, `todayUsd` actually applied and UTC `expiresOn`.                                                                                                                 |
| `exhausted`                              | Set true when the overall budget is exhausted.                                                                                                                                                                                                                      |

1. Run `node scripts/ads-budget-guardrail.mjs --report "$REPORT"` with the report path.
   Review the dry run. Missing reports yield a hold. Invalid inputs abort the run. Keep
   ads paused until the report is complete and the results are current.
2. After review, `--apply` saves only `ads_guardrails/{YYYY-MM-DD}` using a conditional write.
   It never changes funding settings or calls ad providers. An empty report cannot overwrite
   a verified one. Recalculate after income, spend, credit or performance changes.
3. Check `GET /api/admin/ads-guardrail-status` with admin access. Read `paused`, `channelReasons`,
   `googleEffective`, `metaEffective`, `linkedinEffective`, `tiktokEffective` and `metaRegions`.
   These are **remaining** amounts. Never add them on top of an outstanding platform budget.
   The response includes `netUsd`, `weeklyNetUsd`, `monthlyNetUsd`, `fundingMode`,
   `externalDailyBudgetUsd`, `hardCeiling`, `allocation`, `configuredSplit` and `channelSplit`.
4. Only the owner can change `ads_guardrails/settings` via audited
   `POST /api/admin/ads-funding-mode` or `POST /api/admin/ads-hard-ceiling`. The funding
   endpoint accepts the funding limits, `paused`, `linkedinEnabled`, `tiktokEnabled`,
   `tiktokApproved`, `tiktokProfileLive` and `channelSplit`. All three TikTok flags must
   be true. A single `tiktok` fraction (default 0.15 after approval) scales 40/35/25
   proportionally. A full map requires four nonnegative fractions summing to one.
5. Follow the [launch sheet](all-channels-launch-sheet.md). Operators must enforce stops
   in each console. If a platform can exceed the remaining limit and a binding cap is
   unavailable, leave it paused. No automatic provider-side pause or launch is configured.

## Google Ads CAD funding controls (2026-12-21 extension)

`computeGoogleAdsFinance()` (appended to `functions/lib/adsGuardrail.js`, preserving the shared 4-channel guardrail above) adds CAD accounting for Google Ads account `9753489156`:

- **Policy:** live mode remains `net20`; 20% of eligible realized net revenue (USD→CAD live FX) + **verified available** Google promo credit only; pending/unverified/expired credit = $0.
- **Caps:** CA$2/day combined average, CA$61/month combined across EN/FR/ES; 15% safety + 13% tax reserves and outstanding liabilities reduce available funding.
- **Pause/resume:** auto-paused with CA$0 when funding/quota is insufficient, below the CA$1 minimum campaign budget, FX unavailable, or explicit `paused=true`; resumes automatically when eligible funding/quota exists.
- **Language rotation:** CA$2 combined with CA$1 min rotates 2 of 3 languages per UTC day; total never exceeds combined budget.
- **Duplicate guard + audit:** one deterministic allocation doc per day `ads_guardrails/google_ads_allocation_{YYYY-MM-DD}`; audited owner endpoint `POST /api/admin/google-ads-accounting` (`setGoogleAdsAccounting`); live controller `functions/lib/googleAdsController.js` + `googleAdsProtectionCron` + owner `POST /api/admin/google-ads-control` (`sync_now`/`emergency_pause`/`clear_manual_pause`); CLI `scripts/google-ads-finance.mjs` (`--apply` writes allocation + `admin_audit`).
- Full details: `docs/campaigns/google-ads-automation.md`; offline EN/FR/ES config `docs/campaigns/google-ads-campaign-config.json`.

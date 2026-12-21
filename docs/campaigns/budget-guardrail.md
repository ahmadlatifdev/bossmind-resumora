# Resumora shared advertising budget

**Use one budget for all paid acquisition.** Google Search, Facebook, Instagram, WhatsApp
Business, LinkedIn, TikTok and future approved channels draw from the same pool. A platform
can qualify without making a sale itself. Organic posts and search continue at $0.
No report, funding preference or credit balance authorizes a campaign launch.

## Calculate the available amount

Use USD and UTC calendar days. Combine all settled revenue once, then subtract processing
fees, refunds, disputes and taxes. The server uses the existing read-only balance feed.
Deduplicate by transaction ID across pages. Marketing reports identify the source of a
sale and never add to income. Unassigned sales remain in the pool. Include days with losses.
Keep cents until computing each whole-dollar limit.

| Window | Limit on gross spend | Amount available for today's allocation |
| --- | --- | --- |
| Today | floor(20% × today's net) | Daily limit |
| Trailing seven days, including today | floor(20% × seven-day net) | Weekly limit less spend on the previous six days |
| Calendar month through today | floor(20% × month-to-date net) | Monthly limit less this month's spend through yesterday |

Take the lowest remaining limit, the daily owner ceiling (default **$10 total**) and
any remaining lifetime ceiling through yesterday. Round down and clamp at zero. Then
subtract today's settled gross spend and all open commitments once. Check the same exposure
against the assigned channel and region. If any net window is zero or negative in
`net20`, all paid amounts are zero. A refund can drive the limit below incurred spend.
Stop new spending and reconcile. The engine cannot reverse a settled charge.

The business keeps at least 80% of positive net income under the income-funded rule.
The dashboard shows the reserve floor and actual net less spend and commitments separately.
Gross spend includes provider credits. Never add commitments on top of a displayed balance.

## Initial owner funding

Only the owner may select `owner_funded` before sales. Set a positive daily startup amount
(`externalDailyBudgetUsd`), `hardCeilingUsd`, `lifetimeCeilingUsd` and verified
`platformMinimumsUsd` for selected platforms. Use whole USD, rounding provider minimums up.
Each selected platform can receive only its minimum if all constraints allow it. Leave all
others at zero. A missing selection or limit holds startup funding. There are no automatic
owner charges or top-ups.

The first approval records `ownerFundedSince`. The exception ends after 30 UTC days or at
the first observed positive net day, whichever comes first. A durable history flag prevents
a later refund, quiet day or new month from restarting it. Count all earlier spending in the
applicable windows. The effective mode becomes `net20` and any tighter owner limit remains.
The owner can lower limits or stop funding at any time.

## Allocate one ceiling

| Group | Default share | Conditions |
| --- | ---: | --- |
| [Google Search](google-search-launch.md) | 40% | Brand and EN/FR/ES exact or phrase searches. Check the $500 Google offer. |
| [Facebook, Instagram and WhatsApp Business](meta-launch.md) | 35% | One Meta pool, including WhatsApp marketing fees. Check the separate $10 WhatsApp offer. |
| [LinkedIn](linkedin-launch.md) | 25% | Require $10 per ad set before rounding and in remaining spendable dollars. |
| TikTok | 0% | Require explicit enablement, API approval and a real live profile. |

Distribute whole dollars by largest remainder, with ties in table order. The legacy 60/40
Google/Meta split requires both LinkedIn and TikTok explicitly disabled and no additional
channels. Hold unused amounts. Never increase another group's allowance after a stop.

Meta first checks Canada EN/FR and France/Spain. Use $5–$7 per funded region, up to $14
combined. At $5–$9 only Canada qualifies, up to $7. From $10 split between regions, with
any odd dollar going to Canada. Subtract settled and open regional expenses. For income-funded
planning, divide eligible remaining Meta dollars equally across Facebook, Instagram and
WhatsApp, assigning extra whole dollars in that order. Respect platform minimums and both
region limits simultaneously. Startup uses the owner-selected minimums instead.

| Planning calculation before costs and performance holds | Google | Meta | LinkedIn | TikTok |
| --- | ---: | ---: | ---: | ---: |
| $40/day owner funding with a $40 daily ceiling, sufficient lifetime room and zero net, nominal shares | $16 | $14 | $10 | $0 |
| $100 daily net → $20 income cap → $10 default ceiling, usable after minimums | $4 | $0 | $0 | $0 |
| Zero net in `net20` | $0 | $0 | $0 | $0 |

At $10 the raw shares are $4, $4, $2 and $0. Hold the $6 below minimums.
The $40 breakdown is a maximum distribution. Actual startup funding requires verified
minimums, owner approval and current data.

## Stop rules and credits

- Set every paid amount to zero on emergency stop, expired or incomplete data, a failed
  financial refresh, exhausted daily, seven-day, monthly or lifetime limits, missing settled
  gross spend, a credit rollback, reported overrun or $70 combined spend without purchases.
- Pause an affected group at $70 with no purchases, ROAS below 2.5× on measured activity,
  or seven-day CPA above the applicable LAUNCH20 price. Basic is $23.20, Pro $39.20 and
  Business $63.20. Any failing Meta group holds all three Meta platforms. Hold a platform
  below its minimum. Never force the provider minimum above the available amount.
- Verify eligibility, usable balance, qualifying placements and expiry in each billing
  console. Offers alone count as $0 available. Record Google and WhatsApp credits separately.
  Deduct confirmed coverage only from cash cost. Full coverage costs $0 cash.
- Hold the group if an active credit is unverified, near expiry (today or tomorrow), or
  could run out under the proposed amount plus commitments. Reconcile before spending.
  Disabling an active or consumed offer cannot silently switch the account to cash.

## Import the current report

In [Master Admin](https://resumora.net/admin/master#advertising), open **Advertising budget**
with owner access. Select **Import advertising report**, choose the current JSON, and use
**Preview report**. Review the amounts and holds before **Save verified report**. Each import
replaces the day's observations. Keep reports private and exclude personal details and keys.
Use one complete source snapshot with the following fields.

| Field | Required values |
| --- | --- |
| `date`, `observedAt` | Current UTC date (YYYY-MM-DD) and its ISO timestamp, less than 60 minutes old. |
| `expensesFrom`, `openingSpendUsd` | Start on or before both the first of the month and six days ago. Include all open commitments. Supply lifetime gross spend before that start. |
| `expenses` | List each invoice line once with stable `id`, UTC `date`, `platform`, `spentUsd` and the still-unspent `outstandingUsd`. Use `google`, `facebook`, `instagram`, `whatsapp`, `linkedin`, `tiktok` or an approved extra key. Include `region` of `canada` or `franceSpain` only for Meta. `kind` defaults to `ad`. Use `marketing` only for WhatsApp charges. |
| `taxByDate` | Map UTC dates to tax in USD for the current month and at least 30 days. Omission of a date affirms zero tax on that date. |
| `attribution` | Optional map of balance transaction IDs to a single platform. Only hashed references are retained. Unmatched transactions remain unassigned. |
| `metrics` | Map each active platform to an array of all ad groups. Each needs `plan` (basic, pro or business), cumulative `spendUsd`, `purchases`, measured `roas` when active and `cpa7dUsd` when purchases exist. Include applicable `paused` and `exhausted` flags. Required for spending or open commitments. |
| `credits` | Include `google` and `meta` with boolean `active` and `eligible`, cumulative `usedUsd` and applied `todayUsd`. Active offers require a fresh ISO `verifiedAt` and UTC `expiresOn`. Only WhatsApp charges qualify for the Meta offer. |
| `exhausted` | Optional global boolean. Set true at exhaustion. |

An identical expense ID repeated by Facebook or Instagram and WhatsApp counts once under
WhatsApp. Conflicting amounts, dates, regions or kinds block import. Use distinct IDs for
separate message marketing charges. Never add a Meta subtotal as another expense.

## Operations and enforcement

- The CLI calls the same owner API using the private `RESUMORA_ADS_OWNER` runtime variable.
  Preview with `node scripts/ads-budget-guardrail.mjs --report "$REPORT"`. After checking
  the result, append `--apply` to save the report and history atomically. No local payment
  credential is needed. A rejected import leaves the last accepted report in place.
  Stop manually on any error and verify the result before continuing.
- During a current report the existing scheduled check and authenticated dashboard reads
  refresh earnings at 15-minute intervals. Financial refreshes never renew ad data.
  Update the source report immediately on changes and at least hourly. A UTC date change
  requires a new report. A missing financial feed holds new allocations.
- `GET /api/admin/ads-guardrail-status` returns mode, net income, limits, allocations,
  remaining amounts, regional caps, actuals, commitments, credits, holds and enforcement.
  Attributed results use today's orders, gross return, net less ad cost and trailing
  seven-day CPA. The stop checks use reported ad-group metrics. Keep attribution current.
- The audited owner endpoint `POST /api/admin/ads-funding-mode` accepts either settings
  or a complete `report` with a boolean `apply`. Use `paused=true` for **Emergency stop**.
  The split accepts four fractions totaling one or a single TikTok fraction (15% by
  default once all three TikTok flags are true). An approved `additionalChannels` map
  assigns each extra platform a `share` and `minimumUsd`, reducing base shares proportionally.
- Google, Facebook, Instagram, WhatsApp Business, LinkedIn and TikTok all require **manual**
  provider enforcement. No paid-account API adapter is authorized here. The server supports
  only reductions and pauses for explicitly connected adapters. Follow the
  [launch sheet](all-channels-launch-sheet.md). Stop each manual account in its console.
  Leave the campaign paused whenever a binding maximum cannot be enforced.

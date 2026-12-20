# Ads Budget Guardrail — 3 channels (Google + Meta + LinkedIn)

Hard rule (default `net20` mode): **daily ad spend must never exceed 20% of the previous/current day's net earnings.** An owner-controlled `owner_funded` mode allows initial ads at net $0 within an explicit external daily budget + hard ceiling (audited). Hard ceiling default: **$10/day total** until owner raises it.

## Formula — `net20` (default)

- `net_usd = gross - fees - refunds - disputes - tax` (Stripe balance `net` / charge−fee−refund−dispute).
- `dailyCap = max(0, floor(net_usd × 0.20))`
- `weeklyCap = max(0, floor(sum(last 7 days net_usd) × 0.20))`
- `guardrailCap = min(dailyCap, weeklyCap)`
- `effective total = min(hardCeiling, guardrailCap)`
- **`net_usd <= 0` ⇒ effective budgets = $0 and all ads PAUSED.**
- Channel split (whole dollars, never exceeds ceiling):
  - LinkedIn disabled/zero: **60% Google / 40% Meta**
  - LinkedIn enabled (3 channels active): **40% Google / 35% Meta / 25% LinkedIn**

## Formula — `owner_funded` mode (owner override)

Owner can fund initial ads even when daily net income = $0:

- Fields in `ads_guardrails/settings`: `fundingMode` (`"net20"` | `"owner_funded"`), `externalDailyBudgetUsd`, `hardCeilingUsd`, `updatedBy`, `updatedAt` (plus optional `paused`, `linkedinEnabled`).
- `effective total = min(externalDailyBudgetUsd, hardCeilingUsd)` — split **40/35/25 Google/Meta/LinkedIn**.
- Net income is still tracked/reported but does not block spend.
- `paused = true` when `externalDailyBudgetUsd <= 0`, explicit owner `paused=true`, or ceiling <= 0.
- Never exceeds `externalDailyBudgetUsd` or `hardCeilingUsd` unless owner raises them.
- Switching back to `"net20"` restores the 20% rule immediately; `net<=0 ⇒ $0 + paused`.

## Examples

| Net earnings | 20% daily cap | Effective total    | State                       |
| ------------ | ------------- | ------------------ | --------------------------- |
| $100         | $20           | $10 (hard ceiling) | active, Meta $5 + Google $5 |
| $30          | $6            | $6                 | active, shrunk              |
| $0           | $0            | $0                 | **paused**                  |
| −$5          | $0            | $0                 | **paused**                  |

## Timezone

- "Day" = **UTC** (e.g., `YYYY-MM-DD`); reporting can annotate America/Toronto.

## Implementation

- `functions/lib/adsGuardrail.js` — pure math (`computeNetEarnings`, `computeGuardrail`, `computeThreeChannelSplit`, `computeChannelSplit`, `percent20`).
- `scripts/ads-budget-guardrail.mjs` — reads Stripe balance transactions + `ads_guardrails/settings` → net → caps for Google/Meta/LinkedIn. **Dry-run by default**; `--apply` persists to Firestore `ads_guardrails/{date}` (net + effective budgets + fundingMode + paused).
- Admin endpoints (`functions/adminEndpoints.js`):
  - `GET /api/admin/ads-guardrail-status` → `getAdsGuardrailStatus` (admin RBAC) — today + 7-day net, `netUsd`, `fundingMode`, `externalDailyBudgetUsd`, per-channel `googleEffective`/`metaEffective`/`linkedinEffective` (+ `channels` object), `paused`, hard ceiling, last run.
  - `POST /api/admin/ads-hard-ceiling` → `setAdsHardCeiling` (owner RBAC) — set `hardCeilingUsd`, audited.
  - `POST /api/admin/ads-funding-mode` → `setAdsFundingMode` (owner RBAC) — set `fundingMode`, `externalDailyBudgetUsd`, optional `hardCeilingUsd`, `paused`, `linkedinEnabled`; audited via `logAudit` (`admin_audit`).
- Firestore: `ads_guardrails/{YYYY-MM-DD}` (daily net + snapshot) + `ads_guardrails/settings` (`fundingMode`, `externalDailyBudgetUsd`, `hardCeilingUsd`, optional `paused`/`linkedinEnabled`, `updatedBy`, `updatedAt`). Server-only (denied to clients via the catch-all rule).

### Enabling owner-funded mode (example)

```powershell
# POST /api/admin/ads-funding-mode with owner password (X-Admin-Password header)
# Example: $40/day external budget, hard ceiling $40 -> Google $16 / Meta $14 / LinkedIn $10
# (LinkedIn requires $10/day minimum per ad set, so >= $40/day keeps LinkedIn at $10+.)
{
  "fundingMode": "owner_funded",
  "externalDailyBudgetUsd": 40,
  "hardCeilingUsd": 40
}
# Pause instantly: { "paused": true }
# Back to 20%-of-net: { "fundingMode": "net20" }
```

## Enforcement (no Ads API creds yet)

The guardrail **computes and reports** the required budgets; it does not mutate live ads. Manual steps to enforce:

1. Run `node scripts/ads-budget-guardrail.mjs` (or `--apply`) daily.
2. In Google Ads + Meta Ads Manager + LinkedIn Campaign Manager, set the returned `googleEffective` / `metaEffective` / `linkedinEffective` daily budgets.
3. If `paused=true`, **pause all campaigns/ad sets/ad groups** in all three platforms.
4. If the cap decreased, lower budgets accordingly; **never raise above the hard ceiling** without owner approval.

When Meta/Google/LinkedIn Ads API credentials are added, the `--apply` path can also call the Ads APIs to set budgets/pause and write an `admin_audit` entry.

## Alerting

- If actual spend > cap, or spend > $0 while `net_usd <= 0`: email `bossmind369@gmail.com` + `admin_audit` entry (wired once Ads API read is available; otherwise manual check).

## Changing the hard ceiling / funding mode

- Owner: `POST /api/admin/ads-hard-ceiling` with `{ "hardCeilingUsd": <n> }` (owner password) — audited.
- Owner: `POST /api/admin/ads-funding-mode` with `{ "fundingMode": "owner_funded" | "net20", "externalDailyBudgetUsd": <n>, "hardCeilingUsd": <n>, "paused": <bool>, "linkedinEnabled": <bool> }` — audited.

## Channel allocation (3-channel + 2-channel default)

- `computeChannelSplit(ceiling, googleShare=0.6)` — 2 channels (LinkedIn disabled/zero): 60% Google / 40% Meta. Preserved default.
- `computeThreeChannelSplit(ceiling)` — all 3 active (LinkedIn enabled or `owner_funded`): 40% Google / 35% Meta / 25% LinkedIn, floored to whole dollars + largest-remainder so parts always sum to ceiling and never exceed it.
- Reallocate per CPA/ROAS only within the same ceiling.

## Break-even & kill rules (prices after LAUNCH20)

- Basic $29 → **$23.20** · Pro $49 → **$39.20** · Business $79 → **$63.20** (net after 20% off).
- `computeKillRules()` pauses a channel/ad set when ANY of: **0 purchases after $70–$100** spend, **7-day CPA > plan price**, or **ROAS < 2.5×**.
- Reallocate budget to the winning channel within the same 20% ceiling (never exceed cap).

## Google $500 credit (tracked separately)

- Apply manually: Google Ads → Billing → Promotions (the promo code Google emailed).
- Track credit burn separately from cash spend; credit-funded spend still obeys pause/kill rules and folds into the 20% cash cap once exhausted. Prioritize the credit on Google Search Brand + high-intent exact/phrase (lowest CAC).

## Attribution

- `src/lib/attribution.js` captures `utm_*`, `gclid`, `fbclid`, `msclkid` to localStorage/sessionStorage on landing (wired in `App.tsx` `AnalyticsRouteTracker`).
- Checkout keeps `client_reference_id` + `prefilled_email` intact; UTM passthrough on `/pricing` unchanged.
- Server-side revenue ledger is computed from Stripe balance transactions by `scripts/ads-budget-guardrail.mjs`; offline purchase sync (CAPI + Google Ads offline conversion) is documented in `docs/campaigns/tracking-setup.md` (IDs/tokens still missing).

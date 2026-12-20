# Ads Budget Guardrail — 20% of net earnings

Hard rule: **daily ad spend (Meta + Google) must never exceed 20% of the previous/current day's net earnings.**

## Formula

- `net_usd = gross - fees - refunds - disputes - tax` (Stripe balance `net` / charge−fee−refund−dispute).
- `dailyCap = max(0, floor(net_usd × 0.20))`
- `weeklyCap = max(0, floor(sum(last 7 days net_usd) × 0.20))`
- `guardrailCap = min(dailyCap, weeklyCap)`
- `effective total = min(hardCeiling, guardrailCap)` — split Meta/Google proportionally to configured budgets.
- **`net_usd <= 0` ⇒ effective budgets = $0 and all ads PAUSED.**
- Hard absolute ceiling: **$10/day total** until owner explicitly raises it (never auto-scale above).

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

- `functions/lib/adsGuardrail.js` — pure math (`computeNetEarnings`, `computeGuardrail`, `percent20`).
- `scripts/ads-budget-guardrail.mjs` — read-only Stripe balance-transaction fetch → net → caps. **Dry-run by default**; `--apply` persists to Firestore `ads_guardrails/{date}`.
- Admin endpoints (`functions/adminEndpoints.js`):
  - `GET /api/admin/ads-guardrail-status` → `getAdsGuardrailStatus` (admin RBAC) — today + 7-day net, computed caps, paused state, hard ceiling, last run.
  - `POST /api/admin/ads-hard-ceiling` → `setAdsHardCeiling` (owner RBAC) — set `hardCeilingUsd`, audited.
- Firestore: `ads_guardrails/{YYYY-MM-DD}` (daily net) + `ads_guardrails/settings` (`hardCeilingUsd`). Server-only (denied to clients via the catch-all rule).

## Enforcement (no Ads API creds yet)

The guardrail **computes and reports** the required budgets; it does not mutate live ads. Manual steps to enforce:

1. Run `node scripts/ads-budget-guardrail.mjs` (or `--apply`) daily.
2. In Meta Ads Manager + Google Ads, set the returned `metaEffective` / `googleEffective` daily budgets.
3. If `paused=true` (net ≤ $0), **pause all campaigns/ad sets/ad groups** in both platforms.
4. If the cap decreased, lower budgets accordingly; **never raise above the hard ceiling** without owner approval.

When Meta/Google Ads API credentials are added, the `--apply` path can also call the Ads API to set budgets/pause and write an `admin_audit` entry.

## Alerting

- If actual spend > cap, or spend > $0 while `net_usd <= 0`: email `bossmind369@gmail.com` + `admin_audit` entry (wired once Ads API read is available; otherwise manual check).

## Changing the hard ceiling

- Owner: `POST /api/admin/ads-hard-ceiling` with `{ "hardCeilingUsd": <n> }` (owner password) — audited.

## Channel allocation (default 60/40)

`computeChannelSplit(ceiling, googleShare=0.6)` — Google Search 60%, Meta 40% by default; adjustable per CPA/ROAS. Split floors to whole dollars and never exceeds the ceiling.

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

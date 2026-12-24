# Master Admin Financials

English-only Master Admin (`/admin/master`) financial ledger and 10% stock allocation.

## APIs

| Method | Path                             | Function                |
| ------ | -------------------------------- | ----------------------- |
| GET    | `/api/admin/financials`          | `getAdminFinancials`    |
| POST   | `/api/admin/financials/allocate` | `runFinanceAllocation`  |
| Cron   | `15 7 * * *` America/Toronto     | `financeAllocationCron` |

Auth: same admin password header as Master Dashboard (`X-Admin-Password`).

## Firestore

Collection: `financials`

Typical fields:

- `projectId` - `resumora` \| `koki-dodi` \| `elegancyart` \| `ai-video` \| `tiktok-ai` \| `bossmind-capital` \| `global-stock`
- Investment isolation: `bossmind-capital` and `global-stock` are classified as `investment_isolated`; `investmentIsolationEnabled` defaults to `true` so no automatic operating-to-investment transfers occur unless explicitly changed by the owner. Operating and investment ledgers must not be commingled.
- `type` — `revenue` \| `cost` \| `tax`
- `category` — e.g. `subscriptions`, `hosting`, `stripe_fees`, `stock_allocation_out`, `stock_allocation_in`
- `amountCents` — integer USD cents
- `currency` — `USD`
- `monthKey` — `YYYY-MM`
- `description` — short English note (no secrets)
- `source` — `seed` \| `dashboard_sync` \| `stock_allocation` \| manual

Settings doc: `admin_settings/finance`

- `taxRatePct` (default from env `FINANCE_TAX_RATE_PCT`, else 20)
- `stockAllocationPct` (default from env `FINANCE_STOCK_ALLOCATION_PCT`, else 10)
- `allocationEnabled` - set `false` to disable auto-allocation (rollback)
- `investmentIsolationEnabled` - defaults to `true`; prevents automatic operating-fund transfers into the isolated BossMind Capital / Global Stock investment ledger

Idempotency lock: `financials/allocation-lock-YYYY-MM-DD`

## Env (Cloud Run / Functions — key names only)

- `FINANCE_TAX_RATE_PCT`
- `FINANCE_STOCK_ALLOCATION_PCT`

## Dummy project test (after deploy)

1. In Firestore Console, add a revenue row (example):

```json
{
  "projectId": "elegancyart",
  "type": "revenue",
  "category": "subscriptions",
  "amountCents": 100000,
  "currency": "USD",
  "monthKey": "2026-09",
  "description": "Dummy test revenue",
  "source": "manual_test"
}
```

2. Optional cost row with `type: "cost"`, `amountCents: 20000`, `category: "hosting"`.
3. Open `https://resumora.net/admin/master#financials` → **Refresh financials**.
4. Click **Run today's 10% stock allocation** once.
5. Confirm:
   - ElegancyArt shows cost category `stock_allocation_out`
   - Global Stock Trade shows revenue `stock_allocation_in`
   - Second click same day returns skipped / “already ran”
6. Cleanup: delete the dummy docs and today’s `allocation-lock-*` / `alloc-out-*` / `alloc-in-*` docs if this was a dry run.

## Rollback

1. Set `admin_settings/finance.allocationEnabled` to `false`, **or**
2. Set Cloud Run env `FINANCE_STOCK_ALLOCATION_PCT=0` on allocation functions and redeploy via GitHub Actions.
3. Cron still runs but records a disabled lock for the day; no transfers.
4. Reverse a mistaken day by deleting that day’s `alloc-out-*` / `alloc-in-*` / `allocation-lock-*` docs (never print payment secrets while doing so).

## Google AdSense revenue (separate from paid Google Ads)

Google AdSense is a **revenue-generating** service, independent from paid Google Ads campaigns (which remain paused/excluded and are never touched by AdSense code).

- Publisher (existing account reuse only): `pub-4012521753139352` / `ca-pub-4012521753139352`.
- Readiness/status endpoint: `GET /api/admin/adsense-status` (admin auth). Also returned as `dashboard.adsense` from `GET /api/admin/master-dashboard` and as `adsense` on `/api/admin/financials` + `/api/admin/financials/overview`.
- Revenue import endpoint: `POST /api/admin/adsense-revenue` (owner password via `x-admin-password`, audited). Body:
  ```json
  {
    "projectId": "elegancyart",
    "reportSource": "adsense_management_api",
    "verified": true,
    "rows": [
      {
        "date": "2026-12-20",
        "domain": "elegancyart.com",
        "publisherId": "pub-4012521753139352",
        "currency": "USD",
        "earnings": 1.23,
        "impressions": 100,
        "clicks": 2
      }
    ],
    "fx": null
  }
  ```
  `reportSource` must be `adsense_management_api` or `owner_verified_export`; `verified` must be `true`; rows must use the project's allowed domain, the existing publisher ID, calendar dates not in the future, and non-negative earnings. Non-USD rows require `fx: { rateToUsd, source, asOf }`.
- Ledger rows go to `financials` only for the project ledger (`elegancyart` currently enabled) with deterministic doc IDs `adsense-<project>-<YYYY-MM-DD>-<currency>` (re-import replaces the same day instead of double-counting). Fields: `projectId`, `type:"revenue"`, `category:"adsense"`, `amountCents` (USD), `originalAmountCents`, `originalCurrency`, `fx`, `monthKey`, `dayKey`, `source:"adsense_report"`, `reportSource`, `publisherId`, `impressions`, `clicks`, `verified:true`, `importedBy`.
- No revenue is fabricated or claimed without a verified report; live status currently returns `UNVERIFIED_GOOGLE_LOGIN_REQUIRED` and no imported revenue. Owner deployment artifacts: `docs/adsense/elegancyart-readiness.md`.
- Eligible projects: only `elegancyart` has revenue import enabled; Resumora public pages need separate owner approval and never receive ads on checkout/paid/sensitive pages; Koki & Dodi children's content forbids personalized ads (blocked); investment divisions are excluded. Ad placement evaluator: `functions/lib/adsenseMonetization.js` `evaluateAdsensePlacement()` (fail-closed, consent-gated, duplicate/invalid-traffic guardrails).

## Notes

- Catalog projects start sparse until real ledger rows exist; Resumora may show a synced 30d revenue hint from Master Dashboard analytics.
- Client site EN/FR/ES is unchanged; only admin UI is locked to English.
- Do not log Stripe charge IDs, customer PII, or secret values in `description`.

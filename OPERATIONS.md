# Resumora.net Operations Record

Durable index of what reached production. The machine-readable source of truth is
[`operations/ledger.json`](operations/ledger.json); this file is the human-facing index.

## Status taxonomy

| Status                           | Meaning                                                                     |
| -------------------------------- | --------------------------------------------------------------------------- |
| **Deployed**                     | Change reached production (Firebase / Cloud Run reports success).           |
| **Verified**                     | Deployed change confirmed working via a live check.                         |
| **Failed**                       | Deployment or change did not work and needs a fix.                          |
| **Awaiting manual confirmation** | Needs an operator decision or external step (consent, billing, publishing). |

A successful deploy is only **Deployed**; it becomes **Verified** only when a live check
confirms the expected behavior. External steps stay **Awaiting manual confirmation** until
they carry their own evidence.

## Current state (see ledger for full detail)

- **Deployments:** `instagramOauthLogin@instagramoauthlogin-00005-yah` — **Verified**
  (`config_id` + `live_login_test` passed: expected = observed = `config_id=4628667120731059`).
- **Automation:** CI recording + scheduled reconcile are **unverified** (recorded manually so far;
  the workflows are committed but not yet run — pending push of `ef9dd48`).
- **Incidents:** 1 resolved (`config-id-1050`), 1 open (`callback-config-drift`).
- **Publications:** `reel-tailor-resume-en` — **Verified** (publication source + public playback evidenced).
- **Pending manual confirmations:** Meta consent; redeploy `instagramOauthCallback`.

## Reconciliation

The hourly scheduled job (`reconcile-ops.yml`) compares live Cloud Run revisions to the
ledger and writes the `reconciliation` block in `operations/ledger.json`:

- `lastRun` — when reconciliation last succeeded (Toronto time).
- `state` — `fresh` / `drift` / `blocked` (see below).
- `unmatchedDeployments` — live revisions not recorded (a deploy bypassed the record path).
- `unresolvedErrors` — open incident IDs.

| state     | Meaning                                                      |
| --------- | ------------------------------------------------------------ |
| `fresh`   | Ran, no drift.                                               |
| `drift`   | One or more live revisions are unrecorded → alert sent.      |
| `blocked` | Cloud access failed (auth expired / source unavailable).     |
| `stale`   | `lastRun` is older than the schedule interval (job stopped). |

**Expected next run:** on the `reconcile-ops.yml` cron (`15 * * * *`). If `lastRun` falls
behind, treat the record as **Stale**; if `state=blocked`, treat it as **Blocked** — both
flow through the alert channel (`DEPLOY_NOTIFY_WEBHOOK` / Slack / Discord).

## Recording a deployment

- **CI** — `deploy-prod.yml` records every successful deploy and commits the ledger.
- **Direct PowerShell** — after `npx firebase deploy --only functions:resumora-checkout:<fn>`,
  run `node scripts/record-deployment.mjs <entry.json>` (idempotent; stable ID from
  services + revision, so reruns add no duplicate).

## Privacy

This file and `operations/ledger.json` contain **no credentials, tokens, OAuth URLs,
customer data, or private support details**. App / config identifiers are public Meta
identifiers (not secrets). Secrets live in Secret Manager only. Production deployment,
rollback, billing, Meta consent, and reel publication remain operator decisions —
automation records and verifies but never executes those actions.

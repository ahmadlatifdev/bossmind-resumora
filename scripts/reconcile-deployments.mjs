#!/usr/bin/env node
/**
 * reconcile-deployments.mjs — READ-ONLY reconciliation of the operations ledger
 * against live production state, with its own status persisted.
 *
 * It never modifies deployment / incident / publication records. It only:
 *   1. compares each tracked function's live Cloud Run revision (gcloud describe)
 *      to the latest recorded revision in operations/ledger.json, and
 *   2. writes the `reconciliation` block (lastRun, state, unmatchedDeployments,
 *      blockedDeployments, unresolvedErrors) so staleness, drift and failed
 *      lookups are visible.
 *
 * State:
 *   fresh   — ran, no drift and no failed lookups.
 *   drift   — one or more live revisions are not recorded (a deployment bypassed
 *             the record/verify workflow); no failed lookups.
 *   blocked — one or more gcloud lookups failed (source unavailable / auth
 *             expired). Genuine drift (unmatchedDeployments) stays separate from
 *             failed lookups (blockedDeployments), so a mixed run records both.
 *   stale   — lastRun is older than the schedule interval (computed on read, not
 *             written here; see --stale-after).
 *
 * Exit code: 1 when any lookup is blocked (set AFTER the ledger is written), 0
 * otherwise.
 *
 * If drift or a blocked lookup is found and a webhook is configured
 * (DEPLOY_NOTIFY_WEBHOOK / DISCORD_WEBHOOK_URL / SLACK_WEBHOOK_URL), it sends
 * one alert line per condition (no secrets).
 *
 * Usage:
 *   node scripts/reconcile-deployments.mjs [serviceName ...]
 *   (with no args, reconciles every service already present in the ledger)
 */
'use strict';

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEDGER = path.join(ROOT, 'operations', 'ledger.json');
const PROJECT = 'resumora-live';

function torontoNow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(new Date());
  const g = (t) => (parts.find((p) => p.type === t) || {}).value;
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}:${g('second')}-05:00`;
}

function gcloud(args) {
  try {
    return execFileSync('gcloud', args, { encoding: 'utf8', shell: process.platform === 'win32' }).trim();
  } catch (e) {
    return `ERR: ${String(e.stderr || e.message || '').replace(/\s+/g, ' ').slice(0, 200)}`;
  }
}

function liveRevision(service) {
  const raw = gcloud([
    'functions', 'describe', service,
    '--gen2', '--region=us-central1', '--project=' + PROJECT,
    '--format=value(serviceConfig.revision,updateTime)',
  ]);
  if (raw.startsWith('ERR')) return { error: raw };
  const [revision, updateTime] = raw.split(/\s+/);
  return { revision, updateTime };
}

async function alert(line) {
  const webhook =
    process.env.DEPLOY_NOTIFY_WEBHOOK ||
    process.env.DISCORD_WEBHOOK_URL ||
    process.env.SLACK_WEBHOOK_URL ||
    '';
  if (!webhook) {
    console.log('ALERT (no webhook configured): ' + line);
    return;
  }
  const isDiscord = /discord(?:app)?\.com\/api\/webhooks/i.test(webhook);
  const body = isDiscord ? { content: line } : { text: line };
  const res = await fetch(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  console.log('ALERT sent: ' + line + (res.ok ? '' : ` (webhook HTTP ${res.status})`));
}

function main() {
  const ledger = existsSync(LEDGER)
    ? JSON.parse(readFileSync(LEDGER, 'utf8'))
    : { deployments: [], incidents: [], reconciliation: {} };

  const recorded = new Map(); // service -> latest revision
  for (const d of ledger.deployments || []) {
    for (const s of d.services || []) recorded.set(s, d.revision);
  }

  let services = process.argv.slice(2);
  if (!services.length) services = [...recorded.keys()];

  // Genuine drift (unrecorded revision) is kept separate from a failed lookup,
  // so operators can tell "a deployment bypassed recording" apart from
  // "gcloud was unreachable".
  const drift = [];
  const blocked = [];
  const inSync = [];

  if (!services.length) {
    // Nothing to reconcile — cannot claim fresh. Treat as blocked.
    blocked.push('(no tracked services)');
  }

  for (const s of services) {
    const live = liveRevision(s);
    if (live.error) {
      blocked.push(`${s}@(unreachable)`);
      console.log(`${s}: ${live.error} -> BLOCKED (lookup failed)`);
      continue;
    }
    const rec = recorded.get(s);
    if (rec === live.revision) {
      inSync.push(s);
      console.log(`${s}: live=${live.revision} -> IN SYNC (updateTime=${live.updateTime || '?'})`);
    } else {
      drift.push(`${s}@${live.revision}`);
      console.log(`${s}: live=${live.revision} recorded=${rec || '(none)'} -> DRIFT (unrecorded deployment)`);
    }
  }

  const unresolvedErrors = (ledger.incidents || [])
    .filter((i) => i.status === 'open')
    .map((i) => i.id);

  const state = blocked.length > 0
    ? 'blocked'
    : drift.length > 0
      ? 'drift'
      : 'fresh';

  ledger.reconciliation = {
    lastRun: torontoNow(),
    state,
    unmatchedDeployments: drift,
    blockedDeployments: blocked,
    unresolvedErrors,
  };

  mkdirSync(path.dirname(LEDGER), { recursive: true });
  writeFileSync(LEDGER, JSON.stringify(ledger, null, 2) + '\n', 'utf8');

  console.log(`\nreconciliation state=${state}  inSync=${inSync.length}  drift=${drift.length}  blocked=${blocked.length}  unresolved=${unresolvedErrors.length}`);
  if (drift.length) {
    const line = `Resumora ops reconcile: DRIFT detected — ${drift.join(', ')}`;
    alert(line).catch((e) => console.error('alert failed:', e.message));
  }
  if (blocked.length) {
    const line = `Resumora ops reconcile: BLOCKED (lookup failed) — ${blocked.join(', ')}`;
    alert(line).catch((e) => console.error('alert failed:', e.message));
  }

  // Signal failure only AFTER the ledger write above, so a blocked run still
  // persists its results. exitCode (not process.exit) lets the write + alerts
  // finish before the process ends.
  if (blocked.length > 0) {
    process.exitCode = 1;
  }
}

main();

#!/usr/bin/env node
/**
 * record-deployment.mjs — record a deployment or incident in the operations ledger.
 *
 * The ledger (operations/ledger.json) is the single durable source of truth for
 * what reached production. This script appends to it IDEMPOTENTLY: the record
 * ID is derived from stable fields (services + revision for deployments, or an
 * explicit id for incidents), so re-running the same input creates no duplicate.
 *
 * Usage:
 *   node scripts/record-deployment.mjs <entry.json>
 *
 * Entry JSON shape (deployment):
 *   { "kind": "deployment", "env": "resumora-live", "services": ["instagramOauthLogin"],
 *     "revision": "instagramoauthlogin-00005-yah", "gitCommit": "sha-or-null",
 *     "method": "firebase-cli", "status": "Deployed", "checks": [...],
 *     "pending": [...], "rollbackReference": "...", "note": "..." }
 *
 * Entry JSON shape (incident):
 *   { "kind": "incident", "id": "incident-...", "symptom": "...", "cause": "...",
 *     "fix": "...", "verification": "...", "remainingAction": "...",
 *     "status": "resolved", "linkedDeployment": "..." }
 *
 * Toronto timestamp is auto-computed (America/Toronto). No credential values are
 * ever written — keep tokens, OAuth URLs, and secrets out of the entry JSON.
 */
'use strict';

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEDGER = path.join(ROOT, 'operations', 'ledger.json');

function torontoNow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const g = (t) => (parts.find((p) => p.type === t) || {}).value;
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}:${g('second')}-05:00`;
}

function loadLedger() {
  if (!existsSync(LEDGER)) {
    return { schema: 1, deployments: [], incidents: [] };
  }
  return JSON.parse(readFileSync(LEDGER, 'utf8'));
}

function saveLedger(ledger) {
  mkdirSync(path.dirname(LEDGER), { recursive: true });
  writeFileSync(LEDGER, JSON.stringify(ledger, null, 2) + '\n', 'utf8');
}

function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node scripts/record-deployment.mjs <entry.json>');
    process.exit(2);
  }
  const entry = JSON.parse(readFileSync(path.resolve(file), 'utf8'));
  const ledger = loadLedger();

  if (entry.kind === 'incident') {
    const id = entry.id;
    if (ledger.incidents.some((i) => i.id === id)) {
      console.log(`SKIP (already recorded): incident ${id}`);
      return;
    }
    ledger.incidents.push({ ...entry, recordedAt: torontoNow() });
    saveLedger(ledger);
    console.log(`RECORDED incident: ${id}`);
    return;
  }

  // deployment
  const services = Array.isArray(entry.services) ? entry.services : [entry.service];
  const id = `${services.join('+')}@${entry.revision}`;
  if (ledger.deployments.some((d) => d.id === id)) {
    console.log(`SKIP (already recorded): ${id}`);
    return;
  }
  ledger.deployments.push({
    id,
    recordedAt: torontoNow(),
    timestampToronto: entry.timestampToronto || torontoNow(),
    environment: entry.env || 'resumora-live',
    gitCommit: entry.gitCommit || null,
    deployMethod: entry.method || 'unknown',
    revision: entry.revision || null,
    services,
    config: entry.config || {},
    verification: {
      status: entry.status || 'Deployed',
      checks: entry.checks || [],
      pending: entry.pending || [],
    },
    rollbackReference: entry.rollbackReference || '',
    note: entry.note || '',
  });
  saveLedger(ledger);
  console.log(`RECORDED deployment: ${id}  (status=${entry.status || 'Deployed'})`);
}

main();

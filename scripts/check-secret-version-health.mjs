#!/usr/bin/env node
/**
 * check-secret-version-health.mjs — verify no production function is bound to a
 * DISABLED/DESTROYED Secret Manager version (which aborts instance startup, as
 * happened to stripeWebhook on 2026-11-13 when STRIPE_SECRET_KEY v14 was disabled).
 *
 * Reads version METADATA only (state field — never secret values) and runs via
 * gcloud directly, so it works from any authenticated monitor even when the
 * target function cannot start.
 *
 * Usage: node scripts/check-secret-version-health.mjs [function ...]
 *        (no args → a default list of the payment/webhook functions)
 * Exit code 1 when any binding is not ENABLED.
 */
'use strict';

import { execFileSync } from 'node:child_process';

const PROJECT = 'resumora-live';
const REGION = 'us-central1';
const DEFAULT_FUNCTIONS = [
  'stripeWebhook',
  'createCheckoutSession',
  'cancelSubscription',
  'processClientRefund',
];

function gcloud(args) {
  try {
    return execFileSync('gcloud', args, { encoding: 'utf8', shell: process.platform === 'win32' }).trim();
  } catch (e) {
    return `ERR: ${String(e.stderr || e.message || '').replace(/\s+/g, ' ').slice(0, 200)}`;
  }
}

// Alert via the operator webhook (Slack/Discord) — a channel that is INDEPENDENT
// of stripeWebhook, so it still fires when the webhook function cannot start.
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
  try {
    const res = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    console.log('ALERT sent: ' + line + (res.ok ? '' : ` (webhook HTTP ${res.status})`));
  } catch (e) {
    console.error('ALERT send failed: ' + e.message + ' — ' + line);
  }
}

function checkFunction(fn) {
  const raw = gcloud([
    'functions', 'describe', fn, '--gen2', '--region=' + REGION,
    '--project=' + PROJECT, '--format=json(serviceConfig.secretEnvironmentVariables)',
  ]);
  if (raw.startsWith('ERR')) return { fn, error: raw };
  let j;
  try { j = JSON.parse(raw); } catch { return { fn, error: 'unparseable describe output' }; }
  if (!j || !j.serviceConfig) return { fn, results: [], note: 'no gen2 serviceConfig (not a gen2 function or missing)' };
  const secrets = (j.serviceConfig && j.serviceConfig.secretEnvironmentVariables) || [];
  const results = [];
  for (const s of secrets) {
    const state = gcloud([
      'secrets', 'versions', 'describe', String(s.version),
      '--secret=' + s.secret, '--project=' + PROJECT, '--format=value(state)',
    ]);
    results.push({ secret: s.secret, version: s.version, state: String(state || '').trim() });
  }
  return { fn, results };
}

function main() {
  // Self-test: verify the DISABLED state is detectable via a known-disabled version.
  if (process.argv.includes('--self-test')) {
    const state = gcloud([
      'secrets', 'versions', 'describe', '14', '--secret=STRIPE_SECRET_KEY',
      '--project=' + PROJECT, '--format=value(state)',
    ]);
    const detected = String(state).trim() === 'DISABLED';
    console.log(`self-test: STRIPE_SECRET_KEY@14 state=${String(state).trim()} -> ${detected ? 'DISABLED detected (ALERT path works)' : 'NOT detected'}`);
    process.exitCode = detected ? 0 : 1;
    return;
  }

  const fns = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_FUNCTIONS;
  let bad = 0;
  for (const fn of fns) {
    const r = checkFunction(fn);
    if (r.error) { console.log(`${fn}: ERROR ${r.error}`); bad += 1; continue; }
    if (!r.results.length) { console.log(`${fn}: (no secret bindings)`); continue; }
    for (const s of r.results) {
      const ok = s.state === 'ENABLED';
      if (!ok) bad += 1;
      console.log(`${fn}  ${s.secret}@${s.version}  state=${s.state}  ${ok ? 'OK' : 'ALERT'}`);
    }
  }
  if (bad) {
    const line = `Resumora secret-version health: ${bad} binding(s) not ENABLED (webhook may fail to start)`;
    console.error('ALERT: ' + line);
    alert(line);
    process.exitCode = 1;
  } else {
    console.log('all tracked secret bindings ENABLED');
  }
}

main();

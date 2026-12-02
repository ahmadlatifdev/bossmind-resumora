#!/usr/bin/env node
/**
 * sync-secrets.mjs — Centralized Secret Synchronizer (the "Vault").
 *
 * Reads `.env.production.vault` (KEY=VALUE) and pushes every key to Google Cloud
 * Secret Manager non-interactively via gcloud. `create` for new secrets, `versions add`
 * for existing. Secret values are written to a throwaway temp file (referenced by
 * --data-file) and deleted immediately — never logged, never on stdout.
 *
 * Usage: npm run sync:secrets   (or node scripts/sync-secrets.mjs)
 */
import { readFileSync, existsSync, writeFileSync, unlinkSync, mkdtempSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VAULT = process.env.VAULT
  ? path.resolve(process.env.VAULT)
  : path.join(ROOT, '.env.production.vault');
const PROJECT = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'resumora-live';
const SHELL = process.platform === 'win32';

function parseVault(file) {
  const raw = readFileSync(file, 'utf8');
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith('//')) continue;
    const idx = t.indexOf('=');
    if (idx <= 0) continue;
    const key = t.slice(0, idx).trim();
    const val = t.slice(idx + 1).trim().replace(/^["']/, '').replace(/["']$/, '');
    if (key && val) out[key] = val;
  }
  return out;
}

function gcloud(args) {
  return spawnSync('gcloud', args, { encoding: 'utf8', shell: SHELL });
}

function listSecrets() {
  const res = gcloud(['secrets', 'list', '--project', PROJECT, '--format=value(name)']);
  if (res.status !== 0) {
    console.error(`  ✗ cannot list secrets: ${(res.stderr || '').trim().split('\n')[0]}`);
    process.exit(1);
  }
  return new Set(String(res.stdout || '').split(/\s+/).filter(Boolean));
}

function pushSecret(name, value, exists) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'vault-'));
  const tmp = path.join(dir, 'value.txt');
  writeFileSync(tmp, value, 'utf8');
  try {
    const args = exists
      ? ['secrets', 'versions', 'add', name, '--project', PROJECT, `--data-file=${tmp}`]
      : ['secrets', 'create', name, '--project', PROJECT, '--replication-policy=automatic', `--data-file=${tmp}`];
    const res = gcloud(args);
    return { ok: res.status === 0, action: exists ? 'updated' : 'created', err: res.stderr || '' };
  } finally {
    try { unlinkSync(tmp); } catch { /* ignore */ }
  }
}

function main() {
  if (!existsSync(VAULT)) {
    console.error(`Vault not found: ${VAULT}`);
    console.error('Create it from .env.production.vault.example and fill real values.');
    process.exit(1);
  }
  const entries = parseVault(VAULT);
  if (Object.keys(entries).length === 0) {
    console.error('Vault is empty.');
    process.exit(1);
  }

  console.log(`Vault: ${VAULT}`);
  console.log(`Project: ${PROJECT}  ·  ${Object.keys(entries).length} key(s)\n`);

  const existing = listSecrets();
  let ok = 0;
  let fail = 0;
  for (const [key, value] of Object.entries(entries)) {
    const r = pushSecret(key, value, existing.has(key));
    if (r.ok) {
      ok += 1;
      console.log(`  ✓ ${key} (${r.action})`);
    } else {
      fail += 1;
      console.error(`  ✗ ${key}: ${r.err.trim().split('\n')[0]}`);
    }
  }

  console.log(`\nDone: ${ok} synced, ${fail} failed.`);
  process.exit(fail > 0 ? 1 : 0);
}

main();

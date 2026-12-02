#!/usr/bin/env node
/**
 * backup-state.mjs — Automated State Backup (BossMind Memory Protection).
 *
 * Snapshots the current deployed state to a local JSON file so a bad deploy can
 * never erase what's live:
 *   - deployed function names (no source, just names)
 *   - active secret NAMES (values are intentionally NOT captured)
 *   - Firestore schema (indexes + rules) content
 *
 * Output: backups/state-<ISO timestamp>.json
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(ROOT, 'backups');
const PROJECT = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'resumora-live';
const SHELL = process.platform === 'win32';

function sh(cmd, args) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', shell: SHELL, maxBuffer: 20 * 1024 * 1024 });
  return res.status === 0 ? String(res.stdout || '').trim() : '';
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function main() {
  mkdirSync(BACKUP_DIR, { recursive: true });

  // 1. Deployed functions (names only).
  let functions = [];
  const gFunctions = safeJson(sh('gcloud', ['functions', 'list', '--project', PROJECT, '--format=json']));
  if (Array.isArray(gFunctions)) {
    functions = gFunctions.map((f) => String(f.name || '').split('/').pop()).filter(Boolean);
  }
  if (functions.length === 0) {
    const fb = safeJson(sh('firebase', ['functions:list', '--project', PROJECT, '--json']));
    const arr = Array.isArray(fb) ? fb : fb && fb.functions;
    if (Array.isArray(arr)) {
      functions = arr
        .map((f) => String(f.name || f.function || '').replace(/\(.*\)$/, '').trim())
        .filter(Boolean);
    }
  }

  // 2. Active secret names (values never captured).
  const secrets = sh('gcloud', ['secrets', 'list', '--project', PROJECT, '--format=value(name)'])
    .split(/\s+/)
    .filter(Boolean);

  // 3. Firestore schema (indexes + rules).
  const indexesPath = path.join(ROOT, 'firestore.indexes.json');
  const rulesPath = path.join(ROOT, 'firestore.rules');
  const firestore = {
    indexes: existsSync(indexesPath) ? safeJson(readFileSync(indexesPath, 'utf8')) : null,
    rules: existsSync(rulesPath) ? readFileSync(rulesPath, 'utf8') : null,
  };

  const snapshot = {
    at: new Date().toISOString(),
    project: PROJECT,
    functions,
    secretNames: secrets,
    firestore,
  };

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = path.join(BACKUP_DIR, `state-${stamp}.json`);
  writeFileSync(outPath, JSON.stringify(snapshot, null, 2), 'utf8');

  console.log(`✅ State backed up → ${outPath}`);
  console.log(`   ${functions.length} functions · ${secrets.length} secret names · firestore schema captured`);
}

main();

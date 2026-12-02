#!/usr/bin/env node
/**
 * pre-flight-check.mjs — Pre-Flight Deployment Guard (the "Safety Net").
 *
 * Compares functions currently deployed in the cloud against the local codebase.
 * If a function is live in the cloud but missing from local source, deploying would
 * DELETE it — so we HALT and warn. A `.preflight-allowlist.json` can explicitly
 * whitelist known-legacy functions that are safe to remove.
 *
 * Usage:
 *   node scripts/pre-flight-check.mjs
 *   node scripts/pre-flight-check.mjs --allow-delete    # ignore the allowlist, just warn
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FUNC_DIR = path.join(ROOT, 'functions');
const PROJECT = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'resumora-live';
const ALLOWLIST_FILE = path.join(ROOT, '.preflight-allowlist.json');
const SHELL = process.platform === 'win32';

function sh(cmd, args) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', shell: SHELL });
  return res.status === 0 ? String(res.stdout || '').trim() : '';
}

/** Cloud function names (firebase functions:list primary — codebase-aware; gcloud fallback). */
function listCloudFunctions() {
  const names = new Set();

  // Primary: firebase functions:list (only the resumora-checkout codebase; excludes
  // non-Firebase Cloud Run services like the SSR host).
  const raw = sh('firebase', ['functions:list', '--project', PROJECT, '--json']);
  if (raw) {
    try {
      const data = JSON.parse(raw);
      const arr = Array.isArray(data) ? data : data.result || data.functions || [];
      for (const item of arr) {
        const n = String(item.id || item.entryPoint || item.name || '').trim();
        if (n) names.add(n);
      }
    } catch {
      /* ignore */
    }
  }

  // Fallback: gcloud functions list (names only).
  if (names.size === 0) {
    for (const n of sh('gcloud', ['functions', 'list', '--project', PROJECT, '--format=value(name)']).split(/\s+/)) {
      if (n) names.add(n);
    }
  }

  if (names.size === 0) {
    console.error('✗ could not list cloud functions (gcloud/firebase auth?).');
    process.exit(1);
  }
  return names;
}

/** Local function names: scan functions/**\/ for exports.NAME = on* patterns. */
function listLocalFunctions() {
  const names = new Set();
  const re = /([A-Za-z0-9_]+)\s*=\s*(?:onRequest|onSchedule|onCall|onTaskQueue|onObjectFinalized|onDocumentWritten|onDocumentUpdated|onDocumentDeleted|onMessagePublished)\s*\(/g;
  function walk(dir) {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|mjs|cjs)$/.test(e.name)) {
        let content;
        try {
          content = readFileSync(p, 'utf8');
        } catch {
          continue;
        }
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(content))) names.add(m[1]);
      }
    }
  }
  walk(FUNC_DIR);
  return names;
}

function readAllowlist() {
  if (!existsSync(ALLOWLIST_FILE)) return new Set();
  try {
    const data = JSON.parse(readFileSync(ALLOWLIST_FILE, 'utf8'));
    const arr = Array.isArray(data) ? data : data.functions || [];
    return new Set(arr.map(String));
  } catch {
    return new Set();
  }
}

function main() {
  const allowDelete = process.argv.includes('--allow-delete');
  const cloud = listCloudFunctions();
  const local = listLocalFunctions();
  const allowlist = readAllowlist();

  const drift = [...cloud].filter((f) => !local.has(f)).sort();
  const blocked = drift.filter((f) => !allowlist.has(f));
  const acknowledged = drift.filter((f) => allowlist.has(f));

  if (blocked.length > 0) {
    console.error('\n⚠️  BRANCH DRIFT DETECTED — deployment halted.');
    console.error(`The following ${blocked.length} function(s) are live in the cloud but missing locally:`);
    for (const f of blocked) console.error(`   - ${f}`);
    console.error('\nDeploying would DELETE them. Options:');
    console.error('   1. Restore their source into functions/ before deploying.');
    console.error('   2. Add them to .preflight-allowlist.json if they are confirmed legacy.');
    console.error('   3. Review with: firebase functions:list');
    console.error('');
    process.exit(1);
  }

  if (acknowledged.length > 0 && !allowDelete) {
    console.log(`\nℹ  ${acknowledged.length} allowlisted legacy function(s) will be deleted:`);
    for (const f of acknowledged) console.log(`   - ${f}`);
  }

  console.log(`✅ Pre-flight passed. ${cloud.size} cloud functions, ${local.size} local functions, ${blocked.length} blockers.`);
}

main();

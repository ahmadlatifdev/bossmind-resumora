#!/usr/bin/env node
/**
 * deploy-safe.mjs — One-command safe deployment.
 *
 * Orchestrates the full guarded pipeline in order:
 *   1. Pre-Flight Check   (halts on branch drift)
 *   2. State Backup       (snapshot functions / secrets / firestore schema)
 *   3. Secret Sync        (push .env.production.vault → Secret Manager)
 *   4. Firebase Deploy    (--only functions,firestore:rules)
 *
 * Usage: npm run deploy:safe     (or node scripts/deploy-safe.mjs)
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = (name) => path.join(ROOT, 'scripts', name);
const PROJECT = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'resumora-live';

function run(label, cmd, args, { cwd = ROOT } = {}) {
  console.log(`\n── ${label} ──`);
  const res = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  return res.status === 0;
}

function node(script, extra = []) {
  return run(`Step: ${path.basename(script)}`, process.execPath, [script, ...extra]);
}

function main() {
  console.log('==============================================');
  console.log('  deploy:safe — guarded production deployment');
  console.log(`  project: ${PROJECT}`);
  console.log('==============================================');

  // 1. Pre-flight (halt on drift).
  if (!node(SCRIPT('pre-flight-check.mjs'))) {
    console.error('\n✗ Aborted: pre-flight check failed (branch drift).');
    process.exit(1);
  }

  // 2. Backup current state.
  node(SCRIPT('backup-state.mjs'));

  // 3. Sync secrets from the vault.
  if (!node(SCRIPT('sync-secrets.mjs'))) {
    console.error('\n✗ Aborted: secret sync failed.');
    process.exit(1);
  }

  // 4. Deploy.
  console.log('\n── Step: firebase deploy --only functions,firestore:rules ──');
  const firebaseBin = process.env.FIREBASE_BIN || 'firebase';
  const res = spawnSync(
    firebaseBin,
    ['deploy', '--only', 'functions,firestore:rules', '--project', PROJECT],
    { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' }
  );

  if (res.status === 0) {
    console.log('\n✅ deploy:safe completed successfully.');
  } else {
    console.error('\n⚠️ firebase deploy reported errors (see above).');
    console.error('   Common cause on this project: the "Domain Restricted Sharing" org policy');
    console.error('   blocks making new HTTP functions public — they deploy but stay private.');
    process.exit(1);
  }
}

main();

#!/usr/bin/env node
/**
 * deploy-safe.mjs — One-command safe deployment.
 *
 * Orchestrates: pre-flight → state backup → secret sync → firebase deploy.
 *
 * Two modes:
 *   - Full    : `firebase deploy --only functions,firestore:rules` (halts on branch drift).
 *   - Targeted: set DEPLOY_TARGETS=fn1,fn2,... to deploy only those functions +
 *               firestore rules (codebase-qualified), so live drift functions are
 *               NOT reconciled/deleted. Pre-flight runs as a warning in this mode.
 *
 * Usage:
 *   npm run deploy:safe                                            # full
 *   $env:DEPLOY_TARGETS="schedulePost,listScheduledPosts"; npm run deploy:safe   # targeted
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'resumora-live';
const CODEBASE = process.env.FUNCTIONS_CODEBASE || 'resumora-checkout';
const targets = (process.env.DEPLOY_TARGETS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function node(script, extra = []) {
  console.log(`\n── Step: ${path.basename(script)} ──`);
  const res = spawnSync(process.execPath, [script, ...extra], { cwd: ROOT, stdio: 'inherit' });
  return res.status === 0;
}

function main() {
  const targeted = targets.length > 0;
  console.log('==============================================');
  console.log(
    targeted
      ? `  deploy:safe (TARGETED) — ${targets.join(', ')} + firestore rules`
      : '  deploy:safe (FULL) — functions + firestore rules'
  );
  console.log(`  project: ${PROJECT}`);
  console.log('==============================================');

  // 1. Pre-flight. Targeted deploys never reconcile/delete, so drift is warn-only.
  const ok = node('scripts/pre-flight-check.mjs');
  if (!targeted && !ok) {
    console.error('\n✗ Aborted: pre-flight check failed (branch drift).');
    process.exit(1);
  }

  // 2. Backup current state (always).
  node('scripts/backup-state.mjs');

  // 3. Sync secrets from .env (single source of truth) — push only missing ones
  //    to avoid version-churning existing secrets like STRIPE_SECRET_KEY.
  if (existsSync(path.join(ROOT, '.env'))) {
    process.env.SYNC_ONLY_MISSING = '1';
    node('scripts/sync-secrets.mjs');
  } else {
    console.log('\n── Step: sync-secrets (skipped — no .env) ──');
  }

  // 4. Deploy.
  const only = targeted
    ? targets.map((t) => `functions:${CODEBASE}:${t}`).join(',') + ',firestore:rules'
    : 'functions,firestore:rules';
  console.log(`\n── Step: firebase deploy --only ${only} ──`);
  const firebaseBin = process.env.FIREBASE_BIN || 'firebase';
  const res = spawnSync(firebaseBin, ['deploy', '--only', only, '--project', PROJECT], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  if (res.status === 0) {
    console.log('\n✅ deploy:safe completed successfully.');
  } else {
    console.error('\n⚠️ firebase deploy reported errors (see above).');
    process.exit(1);
  }
}

main();

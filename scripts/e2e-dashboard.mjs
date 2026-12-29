/**
 * Automated browser acceptance runner:
 *   1. builds the frontend with VITE_USE_EMULATORS=1
 *   2. starts vite preview on :4173
 *   3. starts Playwright against it (Auth + Firestore emulators must be running
 *      on 9099/8089 — run this script INSIDE `firebase emulators:exec`).
 *
 * Usage:
 *   npx firebase-tools emulators:exec --config emulator.config.json \
 *     --project demo-resumora "node scripts/e2e-dashboard.mjs"
 */
'use strict';

import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

mkdirSync('tests/artifacts', { recursive: true });

function run(cmd, args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: 'inherit',
      env: { ...process.env, ...env },
      shell: process.platform === 'win32',
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))));
  });
}

try {
  console.log('== building frontend (emulator mode) ==');
  await run('npm', ['run', 'build'], { VITE_USE_EMULATORS: '1' });

  console.log('== starting preview server :4173 ==');
  const preview = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  await new Promise((r) => setTimeout(r, 4000));

  console.log('== running Playwright acceptance ==');
  await run('npx', ['playwright', 'test', 'tests/e2e-dashboard.spec.ts'], {
    PLAYWRIGHT_BASE_URL: 'http://localhost:4173',
  });

  preview.kill();
  console.log('== e2e dashboard PASS ==');
} catch (err) {
  console.error('e2e dashboard FAILED:', err.message);
  process.exit(1);
}

#!/usr/bin/env node
/**
 * Lists the Firebase function names in functions/ by scanning source files for
 * trigger assignments (exports.NAME = onXxx(...), exportsObj.NAME = onXxx(...),
 * etc.). Regex-based so it does NOT require firebase-admin (whose
 * initializeApp() cannot parse the WIF OIDC credentials file in CI).
 *
 * Used by deploy-prod.yml to build a targeted `--only functions:resumora-checkout:<fn>,...`
 * list so the CI never deletes "drift" functions (e.g. bossmindMemoryWorker).
 */
'use strict';
// Final deploy trigger: re-run deploy-prod.yml after the Secret Manager IAM fix.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve('functions');

const TRIGGERS =
  '(?:onRequest|onCall|onSchedule|onObjectFinalized|onDocumentWritten|onDocumentCreated|onDocumentUpdated|onDocumentDeleted|onTaskDispatched|onCustomEventPublished|onMessagePublished)';

// Matches `<obj>.NAME = onXxx(` — the leading `.` catches exports., exportsObj.,
// module.exports., and any register-function parameter name.
const RE = new RegExp('\\.([A-Za-z0-9_]+)\\s*=\\s*' + TRIGGERS + '\\s*\\(', 'g');

function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (ent === 'node_modules' || ent.startsWith('.')) continue;
    const full = path.join(dir, ent);
    let isDir = false;
    try {
      isDir = fs.statSync(full).isDirectory();
    } catch {
      continue;
    }
    if (isDir) {
      walk(full, out);
    } else if (ent.endsWith('.js') || ent.endsWith('.cjs')) {
      out.push(full);
    }
  }
  return out;
}

const names = new Set();
for (const file of walk(ROOT, [])) {
  const src = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = RE.exec(src)) !== null) {
    names.add(m[1]);
  }
}

console.log([...names].sort().join(','));

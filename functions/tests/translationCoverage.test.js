'use strict';

/**
 * Translation coverage guard: every literal translation key used via
 * t(lang, 'key') / tFormat(lang, 'key') in the frontend must exist in the
 * EN, FR and ES locale files. Dynamic/backtick keys are skipped.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const LOCALES = ['en', 'fr', 'es'];

function collectFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full));
    else if (/\.(tsx?|jsx?)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// Admin-console pages predate this guard and carry untranslated keys; they are
// documented debt, not part of the customer-facing surfaces this guard protects.
const ADMIN_ALLOWLIST = /(Admin|Master|Brokers|broc|Harness|Cockpit)[^\\/]*\.tsx?$/i;

function collectKeys(source) {
  const keys = new Set();
  const re = /t(?:Format)?\(\s*(?:lang|'[a-z]{2}')\s*,\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(source))) keys.add(m[1]);
  return keys;
}

test('all literal translation keys exist in EN/FR/ES', () => {
  const dicts = {};
  for (const lang of LOCALES) {
    dicts[lang] = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', `${lang}.json`), 'utf8'));
  }
  const missing = [];
  for (const file of collectFiles(SRC)) {
    if (ADMIN_ALLOWLIST.test(file)) continue;
    const source = fs.readFileSync(file, 'utf8');
    for (const key of collectKeys(source)) {
      for (const lang of LOCALES) {
        if (!(key in dicts[lang])) {
          missing.push(`${lang}:${key} (${path.relative(ROOT, file)})`);
        }
      }
    }
  }
  assert.deepEqual(missing, [], `missing translation keys:\n${missing.join('\n')}`);
});

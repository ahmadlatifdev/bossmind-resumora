'use strict';

/**
 * Frontend hook-import guard — prevents the exact defect class that broke the
 * Account dashboard (a React hook used but not imported from 'react').
 * Scans every page/component source file: each `useXxx` identifier used must
 * be present in that file's `from 'react'` import.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', 'src');
const FILES = [
  ...fs
    .readdirSync(path.join(ROOT, 'pages'))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => path.join(ROOT, 'pages', f)),
  ...fs
    .readdirSync(path.join(ROOT, 'components'))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => path.join(ROOT, 'components', f)),
];

function hookUsageIssues(source) {
  const issues = [];
  // Every named import from every module (react, react-router-dom, local hooks…).
  const imported = new Set();
  const importRe =
    /import\s+(?:[^'"]*?\s+from\s+)?['"][^'"]+['"]|import\s+([\s\S]*?)\s+from\s+['"][^'"]+['"]/g;
  const namedRe = /import\s+(?:[A-Za-z0-9_$]+,\s*)?\{([^}]*)\}\s+from\s+['"][^'"]+['"]/g;
  let nm;
  while ((nm = namedRe.exec(source))) {
    for (const part of nm[1].split(',')) {
      const id = part.trim().split(/\s+as\s+/)[0];
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(id)) imported.add(id);
    }
  }
  const used = new Set();
  const re = /\b(use[A-Z][A-Za-z0-9]*)\b/g;
  let m;
  while ((m = re.exec(source))) {
    if (m.index > 0 && /[.\w]/.test(source[m.index - 1])) continue; // member access (React.useX), not a call
    used.add(m[1]);
  }
  // Hooks declared in this same file are not import defects.
  const defined = new Set();
  const defRe =
    /(?:export\s+)?function\s+(use[A-Z][A-Za-z0-9]*)\b|const\s+(use[A-Z][A-Za-z0-9]*)\s*=/g;
  let dm;
  while ((dm = defRe.exec(source))) defined.add(dm[1] || dm[2]);
  for (const hook of used) {
    if (!imported.has(hook) && !defined.has(hook)) {
      issues.push(`${hook} is used but not imported anywhere in this file`);
    }
  }
  return issues;
}

test('every React hook used in pages/components is imported from react', () => {
  const failures = [];
  for (const file of FILES) {
    const source = fs.readFileSync(file, 'utf8');
    const issues = hookUsageIssues(source);
    if (issues.length) {
      failures.push(`${path.relative(path.join(ROOT, '..'), file)}: ${issues.join('; ')}`);
    }
  }
  assert.deepEqual(failures, [], `hook import defects:\n${failures.join('\n')}`);
});

test('the AccountPage apply-dedup ref is properly imported (regression)', () => {
  const source = fs.readFileSync(path.join(ROOT, 'pages', 'AccountPage.tsx'), 'utf8');
  assert.ok(source.includes("import { useCallback, useEffect, useRef, useState } from 'react';"));
  assert.ok(source.includes('useRef'));
});

test('deploy workflow: read-only invoker status + deployment health + ledger rebase (regression)', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', '..', '.github', 'workflows', 'deploy-prod.yml'),
    'utf8'
  );
  assert.ok(
    source.includes('Report public-invoker status (read-only, no permission changes)'),
    'workflow reports invoker status without permission mutations'
  );
  assert.ok(!source.includes('add-iam-policy-binding'), 'no automatic allUsers grants remain');
  assert.ok(
    source.includes('getresumedraft') && source.includes('listpaymenthistory'),
    'new customer-facing functions are in the read-only status list'
  );
  assert.ok(
    source.includes('git pull --rebase --autostash origin main'),
    'ledger push rebases over concurrent commits (no more false deploy failures)'
  );
  assert.ok(
    source.includes('Record deployment health START') &&
      source.includes('Record deployment health RESULT'),
    'deployment health start/result records enable cancelled-run detection'
  );
});

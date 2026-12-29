'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

test('offline queue: string serialization round-trip never fails (regression)', async () => {
  const mod = await import('../../src/lib/syncQueue.mjs');
  const draft = { name: 'Ahmed', summary: 'resume', skills: ['a', 'b'] };
  const raw = JSON.stringify(draft);

  // Enqueue as a plain string, parse back, remove by payload.
  let queue = mod.enqueueItem([], raw);
  assert.deepEqual(queue, [raw]);
  const parsed = mod.parseItems(queue);
  assert.equal(parsed.length, 1);
  assert.deepEqual(parsed[0].draft, draft, 'parsed draft matches the original object');
  queue = mod.removeItem(queue, raw);
  assert.deepEqual(queue, [], 'queue drains after a successful sync');
});

test('offline queue: corrupt entries are skipped, not fatal', async () => {
  const mod = await import('../../src/lib/syncQueue.mjs');
  const parsed = mod.parseItems(['not json', JSON.stringify({ name: 'ok' })]);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].draft.name, 'ok');
});

test('offline queue: per-user isolation keys', async () => {
  const mod = await import('../../src/lib/syncQueue.mjs');
  assert.notEqual(mod.queueStorageKey('uidA'), mod.queueStorageKey('uidB'));
  assert.equal(mod.queueStorageKey('uidA'), 'resumora_sync_queue_v1:uidA');
  assert.ok(mod.queueStorageKey('').endsWith(':anon'));
});

test('sync decision: no-op, initial, conflict, version restore, recovery, reject', () => {
  const { decideSyncAction } = require('../resumeIngest')._test;
  assert.deepEqual(
    decideSyncAction({
      hasLatest: true,
      latestHash: 'h1',
      incomingHash: 'h1',
      versionHashes: [],
      baseSavedAt: '',
      latestSavedAt: '',
    }),
    { action: 'noop' }
  );
  assert.deepEqual(
    decideSyncAction({
      hasLatest: false,
      incomingHash: 'h2',
      versionHashes: [],
      baseSavedAt: '',
      latestSavedAt: '',
    }),
    { action: 'initial' }
  );
  assert.deepEqual(
    decideSyncAction({
      hasLatest: true,
      latestHash: 'h1',
      latestSavedAt: '2026-12-28T10:00:00Z',
      incomingHash: 'h2',
      baseSavedAt: '2026-12-28T09:00:00Z',
      versionHashes: [],
    }),
    { action: 'conflict' },
    'newer server save must never be silently overwritten'
  );
  assert.deepEqual(
    decideSyncAction({
      hasLatest: true,
      latestHash: 'h1',
      latestSavedAt: 't1',
      incomingHash: 'h2',
      baseSavedAt: '',
      versionHashes: [],
    }),
    { action: 'version_required' },
    'an UNVERSIONED request can never overwrite an existing resume'
  );
  assert.deepEqual(
    decideSyncAction({
      hasLatest: true,
      latestHash: 'h1',
      latestSavedAt: 't1',
      incomingHash: 'h2',
      baseSavedAt: 't1',
      versionHashes: ['h2'],
    }),
    { action: 'restore' },
    'a known version backup can be restored when the CURRENT version is referenced'
  );
  assert.deepEqual(
    decideSyncAction({
      hasLatest: true,
      latestHash: 'h1',
      latestSavedAt: 't1',
      incomingHash: 'h2',
      baseSavedAt: 't0',
      versionHashes: ['h2'],
    }),
    { action: 'conflict' },
    'historical restorations still require the exact current-version reference'
  );
  assert.deepEqual(
    decideSyncAction({
      hasLatest: true,
      latestHash: 'h1',
      latestSavedAt: 't1',
      incomingHash: 'h2',
      baseSavedAt: 't1',
      versionHashes: [],
      recoveryGrant: true,
    }),
    { action: 'restore' },
    'a server-validated recovery grant authorizes restore when the current version is referenced'
  );
  assert.deepEqual(
    decideSyncAction({
      hasLatest: true,
      latestHash: 'h1',
      latestSavedAt: 't1',
      incomingHash: 'h2',
      baseSavedAt: 't0',
      versionHashes: [],
      recoveryGrant: true,
    }),
    { action: 'conflict' },
    'a recovery grant cannot replace a version the user did not review'
  );
  assert.deepEqual(
    decideSyncAction({
      hasLatest: true,
      latestHash: 'h1',
      latestSavedAt: '',
      incomingHash: 'h2',
      baseSavedAt: '',
      versionHashes: [],
    }),
    { action: 'version_required' },
    'an UNVERSIONED request can never overwrite (mandatory version validation)'
  );
  assert.deepEqual(
    decideSyncAction({
      hasLatest: true,
      latestHash: 'h1',
      latestSavedAt: 't1',
      incomingHash: 'h2',
      baseSavedAt: 't1',
      versionHashes: [],
    }),
    { action: 'reject' },
    'unrecognized new content with a VALID version reference must go through the edit transaction (no credit bypass)'
  );
});

test('sync decision: newer server version wins over a recovery grant', () => {
  const { decideSyncAction } = require('../resumeIngest')._test;
  assert.deepEqual(
    decideSyncAction({
      hasLatest: true,
      latestHash: 'h1',
      latestSavedAt: '2026-12-28T10:00:00Z',
      incomingHash: 'h2',
      baseSavedAt: '2026-12-28T09:00:00Z',
      versionHashes: [],
      recoveryGrant: true,
    }),
    { action: 'conflict' }
  );
});

test('recovery gateway: grantCurrentSavedAt is declared in EVERY transaction scope (runtime regression)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'resumeIngest.js'), 'utf8');
  // Split into transaction callbacks and check declaration-before-use.
  const txnStarts = [...src.matchAll(/db\.runTransaction\(async \(txn\) => \{/g)].map(
    (m) => m.index
  );
  assert.ok(txnStarts.length >= 2, 'both sync transactions exist');
  for (let i = 0; i < txnStarts.length; i += 1) {
    const start = txnStarts[i];
    const end = i + 1 < txnStarts.length ? txnStarts[i + 1] : src.length;
    const block = src.slice(start, end);
    if (!block.includes('grantCurrentSavedAt')) continue;
    const firstUse = block.indexOf('grantCurrentSavedAt');
    const decl = block.indexOf('let grantCurrentSavedAt');
    assert.ok(
      decl !== -1 && decl < firstUse,
      `transaction #${i + 1}: grantCurrentSavedAt used before declaration`
    );
  }
});

test('secure gateway: draft + payment reads route through existing public services (static guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ingest = fs.readFileSync(path.join(__dirname, '..', 'resumeIngest.js'), 'utf8');
  assert.ok(
    ingest.includes(
      "mode === 'draft_get' || mode === 'draft_sync' || mode === 'draft_recovery_grant'"
    ),
    'parse service dispatches draft read/sync AND recovery-grant modes'
  );
  assert.ok(ingest.includes('respondDraftGateway'), 'shared draft gateway handler exists');
  assert.ok(
    ingest.includes("'OWNERSHIP_CONFIRMATION_REQUIRED'"),
    'server refuses grants without acknowledged ownership'
  );
  const billing = fs.readFileSync(path.join(__dirname, '..', 'billingEndpoints.js'), 'utf8');
  assert.ok(
    billing.includes("String(req.query.mode || '') === 'payments'"),
    'refunds service serves payment history via mode=payments'
  );
  const api = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'lib', 'resumeApi.js'),
    'utf8'
  );
  assert.ok(api.includes("mode: 'draft_get'"), 'client reads the draft through the gateway');
  assert.ok(api.includes("mode: 'draft_sync'"), 'client syncs through the gateway');
  assert.ok(
    api.includes("mode: 'draft_recovery_grant'"),
    'client requests recovery grants through the gateway'
  );
  const account = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'pages', 'AccountPage.tsx'),
    'utf8'
  );
  assert.ok(
    account.includes('recoverMaskedNote'),
    'unidentified browser candidates mask PII until ownership is confirmed'
  );
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function load() {
  return import('../../scripts/deploy-functions-batched.mjs');
}

test('queued deploy prioritizes requested fixes despite older rollout timestamps', async () => {
  const { prioritizeDeployments } = await load();
  const skipped = new Set(['a', 'b', 'c']);
  const targets = ['a', 'b', 'c', 'd', 'e'];
  const done = new Set(['c']);
  assert.deepEqual(prioritizeDeployments(targets, '', done, skipped), ['d', 'e']);
  assert.deepEqual(prioritizeDeployments(targets, 'e, b, unknown, c, b', done, skipped), [
    'e',
    'b',
    'd',
  ]);
  assert.deepEqual([...skipped], ['a']);
});

test('chunk splits into bounded batches and keeps order', async () => {
  const { chunk } = await load();
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([1, 2], 5), [[1, 2]]);
  assert.deepEqual(chunk([], 2), []);
});

test('quota detection distinguishes retryable GCP 429 from permanent failures', async () => {
  const { isQuotaError } = await load();
  assert.equal(
    isQuotaError('Error: HTTP 429 Quota exceeded for metric per project mutation requests'),
    true
  );
  assert.equal(isQuotaError('Status: RESOURCE_EXHAUSTED'), true);
  assert.equal(isQuotaError('Permission denied while deploying'), false);
  assert.equal(isQuotaError(''), false);
});

test('exponential backoff doubles delay and caps at five minutes', async () => {
  const { retryDelayMs } = await load();
  assert.equal(retryDelayMs(0, 30000), 30000);
  assert.equal(retryDelayMs(1, 30000), 60000);
  assert.equal(retryDelayMs(2, 30000), 120000);
  assert.equal(retryDelayMs(10, 30000), 300000);
});

test('checkpoint persists per commit and resets for a different commit', async () => {
  const { loadCheckpoint, saveCheckpoint } = await load();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-checkpoint-'));
  const file = path.join(dir, 'checkpoint.json');
  try {
    const saved = saveCheckpoint(file, { sha: 'abc123', deployed: ['a', 'b'] });
    assert.deepEqual(saved.deployed, ['a', 'b']);
    assert.equal(loadCheckpoint(file, 'abc123').deployed.length, 2);
    assert.deepEqual(loadCheckpoint(file, 'other').deployed, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('live function time parsing ignores malformed data and maps batch sizes', async () => {
  const { parseLiveFunctionTimes, normalizeFunctions, buildOnlyTargets, parseArgs } = await load();
  const map = parseLiveFunctionTimes(
    JSON.stringify([
      {
        name: 'projects/p/locations/us-central1/functions/foo',
        updateTime: '2026-12-24T18:35:43Z',
        state: 'ACTIVE',
      },
      { name: 'bad', updateTime: 'not-a-date' },
    ])
  );
  assert.equal(map.get('foo').state, 'ACTIVE');
  assert.equal(map.has('bad'), false);
  assert.deepEqual(parseLiveFunctionTimes('not json').size, 0);

  assert.deepEqual(normalizeFunctions(['b', 'a', 'a', 'x;rm -rf']), ['a', 'b']);
  assert.equal(
    buildOnlyTargets(['a', 'b']),
    'functions:resumora-checkout:a,functions:resumora-checkout:b'
  );

  const args = parseArgs([
    '--dry-run',
    '--skip-live-since-commit',
    '--batch-size=3',
    '--max-retries=0',
  ]);
  assert.equal(args.dryRun, true);
  assert.equal(args.skipLiveSinceCommit, true);
  assert.equal(args.batchSize, 3);
  assert.equal(args.maxRetries, 0);
});

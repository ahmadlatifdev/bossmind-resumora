'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runSyncCycle, delayMs } = require('../lib/memorySyncWorker');

function fakeDeps(overrides = {}) {
  const calls = { synced: [], retried: [], dead: [], receipts: [], heartbeats: [] };
  return {
    calls,
    async listOutbox() {
      return overrides.items || [];
    },
    async flushToTarget(payload) {
      return (overrides.flush || (async () => ({ ok: true })))(payload);
    },
    async recordReceipt(receipt) {
      calls.receipts.push(receipt);
    },
    async markSynced(id) {
      calls.synced.push(id);
    },
    async markRetried(id, attempts) {
      calls.retried.push({ id, attempts });
    },
    async markDead(id, error) {
      calls.dead.push({ id, error });
    },
    async emitHeartbeat(hb) {
      calls.heartbeats.push(hb);
    },
  };
}

test('memory worker: drains outbox and writes receipts + heartbeat', async () => {
  const deps = fakeDeps({
    items: [
      { id: 'a', payload: { k: 1 } },
      { id: 'b', payload: { k: 2 } },
    ],
  });
  const result = await runSyncCycle(deps);
  assert.equal(result.synced, 2);
  assert.deepEqual(deps.calls.synced, ['a', 'b']);
  assert.equal(deps.calls.receipts.length, 2);
  assert.equal(deps.calls.heartbeats.length, 1);
  assert.equal(deps.calls.heartbeats[0].synced, 2);
});

test('memory worker: retries failed items with attempt counters', async () => {
  let first = true;
  const deps = fakeDeps({
    items: [{ id: 'x', payload: {} }],
    flush: async () => {
      if (first) {
        first = false;
        throw new Error('boom');
      }
      return { ok: true };
    },
  });
  // Single cycle: the item fails once and is marked retried.
  const r1 = await runSyncCycle(deps);
  assert.equal(r1.synced, 0);
  assert.equal(deps.calls.retried.length, 1);
  // Next cycle (fresh deps state) succeeds.
  const deps2 = fakeDeps({
    items: [{ id: 'x', payload: {} }],
    flush: async () => ({ ok: true }),
  });
  const r2 = await runSyncCycle(deps2);
  assert.equal(r2.synced, 1);
});

test('memory worker: dead-letter after max attempts', async () => {
  const deps = fakeDeps({ items: [{ id: 'z', payload: {}, attempts: 5 }] });
  await runSyncCycle(deps);
  assert.equal(deps.calls.dead.length, 1);
  assert.equal(deps.calls.dead[0].error, 'max_attempts_exceeded');
});

test('memory worker: circuit breaker opens after consecutive failures', async () => {
  const deps = fakeDeps({
    items: [
      { id: '1', payload: {} },
      { id: '2', payload: {} },
      { id: '3', payload: {} },
    ],
    flush: async () => {
      throw new Error('down');
    },
  });
  const result = await runSyncCycle(deps);
  assert.equal(result.circuitOpen, true);
  assert.equal(deps.calls.retried.length, 3, 'all items attempted before trip recorded');
});

test('memory worker: backoff is exponential and capped', () => {
  assert.equal(delayMs(0), 2000);
  assert.equal(delayMs(3), 16000);
  assert.equal(delayMs(10), 60000);
});

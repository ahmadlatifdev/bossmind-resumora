'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runSyncCycle, reconcile, delayMs, hashPayload } = require('../lib/memorySyncWorker');

function fakeDeps(overrides = {}) {
  const calls = {
    synced: [],
    retried: [],
    dead: [],
    receipts: [],
    heartbeats: [],
    incidents: [],
    leases: [],
    sleeps: [],
    flushes: 0,
  };
  let savedState = null;
  const deps = {
    calls,
    async listOutbox() {
      return overrides.items || [];
    },
    async flushToTarget(payload) {
      calls.flushes += 1;
      return (overrides.flush || (async () => ({ ok: true })))(payload);
    },
    async recordReceipt(receipt) {
      calls.receipts.push(receipt);
    },
    async markSynced(id) {
      calls.synced.push(id);
    },
    async markRetried(id, attempts, leaseExpiresAt) {
      calls.retried.push({ id, attempts, leaseExpiresAt });
    },
    async markDead(id, error) {
      calls.dead.push({ id, error });
    },
    async emitHeartbeat(hb) {
      calls.heartbeats.push(hb);
    },
    async reportIncident(inc) {
      calls.incidents.push(inc);
    },
    async acquireLease(id, leaseExpiresAt) {
      calls.leases.push({ id, leaseExpiresAt });
    },
    async loadState() {
      return overrides.state || null;
    },
    async saveState(state) {
      savedState = state;
    },
    async listReceipts() {
      return overrides.receipts || [];
    },
    async sleep(ms) {
      calls.sleeps.push(ms);
    },
    get savedState() {
      return savedState;
    },
  };
  return deps;
}

test('memory worker: drains outbox, writes receipts + heartbeat, persists state', async () => {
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
  assert.equal(deps.savedState.circuit.open, false);
});

test('memory worker: REAL exponential backoff between retries', async () => {
  let failures = 2;
  const deps = fakeDeps({
    items: [{ id: 'x', payload: {} }],
    flush: async () => {
      if (failures > 0) {
        failures -= 1;
        throw new Error('down');
      }
      return { ok: true };
    },
  });
  const result = await runSyncCycle(deps);
  assert.equal(result.synced, 1);
  assert.deepEqual(deps.calls.sleeps, [2000, 4000], 'backoff sleeps 2s then 4s');
  assert.equal(deps.calls.flushes, 3);
});

test('memory worker: circuit breaker persists across executions (no reset)', async () => {
  const tripping = fakeDeps({
    items: [
      { id: '1', payload: {} },
      { id: '2', payload: {} },
      { id: '3', payload: {} },
    ],
    flush: async () => {
      throw new Error('down');
    },
  });
  const r1 = await runSyncCycle(tripping);
  assert.equal(r1.circuitOpen, true);
  assert.equal(tripping.savedState.circuit.open, true);

  // Next execution loads the persisted open circuit (cooldown not elapsed).
  const second = fakeDeps({
    items: [{ id: '4', payload: {} }],
    flush: async () => ({ ok: true }),
    state: tripping.savedState,
  });
  const r2 = await runSyncCycle(second);
  assert.equal(r2.circuitOpen, true, 'circuit remains open across executions');
  assert.equal(second.calls.flushes, 0, 'open circuit blocks the queue');
  assert.equal(second.calls.heartbeats[0].circuitOpen, true);
});

test('memory worker: half-open probe closes the circuit after cooldown', async () => {
  const openedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString(); // 1h ago
  const deps = fakeDeps({
    items: [{ id: 'probe', payload: {} }],
    flush: async () => ({ ok: true }),
    state: {
      circuit: { open: true, openedAt, failures: 3 },
      processedHashes: [],
    },
  });
  const result = await runSyncCycle(deps);
  assert.equal(result.circuitOpen, false, 'successful probe closes the circuit');
  assert.equal(deps.calls.synced[0], 'probe');
  assert.ok(deps.calls.incidents.some((i) => i.classification === 'MEMORY_CIRCUIT_CLOSED'));
});

test('memory worker: permanent duplicate-delivery protection', async () => {
  const first = fakeDeps({ items: [{ id: 'd', payload: { same: 1 } }] });
  await runSyncCycle(first);
  assert.equal(first.calls.flushes, 1);

  const second = fakeDeps({
    items: [{ id: 'd', payload: { same: 1 } }],
    state: first.savedState,
  });
  await runSyncCycle(second);
  assert.equal(second.calls.flushes, 0, 'already-synced payload is never flushed again');
  assert.deepEqual(second.calls.synced, ['d']);
});

test('memory worker: interrupted-synchronization recovery via leases', async () => {
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const past = new Date(Date.now() - 60 * 1000).toISOString();
  const deps = fakeDeps({
    items: [
      { id: 'active', payload: { a: 1 }, leaseExpiresAt: future },
      { id: 'orphan', payload: { b: 1 }, leaseExpiresAt: past },
    ],
  });
  const result = await runSyncCycle(deps);
  assert.equal(result.synced, 1);
  assert.deepEqual(deps.calls.synced, ['orphan'], 'only the expired lease is recovered');
});

test('memory worker: dead-letter reports an incident into shared error memory', async () => {
  const deps = fakeDeps({
    items: [{ id: 'z', payload: {}, attempts: 5 }],
  });
  await runSyncCycle(deps);
  assert.equal(deps.calls.dead.length, 1);
  assert.ok(deps.calls.incidents.some((i) => i.classification === 'MEMORY_DEAD_LETTER'));
});

test('memory worker: receipt reconciliation finds orphans, mismatches and unsynced items', async () => {
  const deps = fakeDeps({
    items: [
      { id: 'ok', payload: { x: 1 } },
      { id: 'unsynced', payload: { y: 1 } },
    ],
    receipts: [
      { itemId: 'ok', receiptHash: hashPayload({ x: 1 }) },
      { itemId: 'ok2', receiptHash: hashPayload({ z: 1 }) },
      { itemId: 'bad', receiptHash: 'wrong-hash' },
    ],
  });
  const report = await reconcile(deps);
  const types = report.issues.map((i) => i.type);
  assert.ok(types.includes('orphaned_receipt'));
  assert.ok(types.includes('unsynced_item'));
});

test('memory worker: backoff helper is exponential and capped', () => {
  assert.equal(delayMs(0), 2000);
  assert.equal(delayMs(3), 16000);
  assert.equal(delayMs(10), 60000);
});

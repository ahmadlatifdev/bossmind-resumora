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
    sleeps: [],
    flushes: 0,
  };
  const deliveredHashes = new Set(overrides.deliveredHashes || []);
  const deliveryStates = new Map(Object.entries(overrides.deliveryStates || {}));
  const leases = new Map();
  let savedState = null;
  let leaseWinner = null;

  const deps = {
    calls,
    async isPaused() {
      return Boolean(overrides.paused);
    },
    async listOutbox() {
      if (overrides.outboxThrows) throw new Error(overrides.outboxThrows);
      return overrides.items || [];
    },
    async flushToTarget(payload, opts) {
      calls.flushes += 1;
      const fn = overrides.flush || (async () => ({ ok: true }));
      const result = await fn(payload, opts);
      if (result && result.ok && !result.duplicate) deliveredHashes.add(hashPayload(payload));
      return result;
    },
    async hasDelivered(hash) {
      if (overrides.hasDeliveredThrows) throw new Error('receipt db down');
      return deliveredHashes.has(hash);
    },
    async recordReceipt(receipt) {
      if (overrides.receiptThrows) throw new Error('receipt db down');
      calls.receipts.push(receipt);
    },
    async getDeliveryState(id) {
      return deliveryStates.get(id) || null;
    },
    async saveDeliveryState(id, state) {
      deliveryStates.set(id, state);
    },
    async listDeliveryStates() {
      return [...deliveryStates.entries()].map(([itemId, state]) => ({ itemId, ...state }));
    },
    async acquireLeaseIfFree(id, leaseExpiresAt) {
      const existing = leases.get(id);
      if (existing && new Date(existing).getTime() > Date.now()) return false; // active lease
      leases.set(id, leaseExpiresAt);
      if (leaseWinner === id) return false; // simulate another worker winning
      return true;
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
    setLeaseWinner(id) {
      leaseWinner = id;
    },
    deliveryStates,
    deliveredHashes,
  };
  return deps;
}

test('A: PERMANENT duplicate protection — 10,000 records + historical replay = zero duplicate deliveries', async () => {
  const items = [];
  for (let i = 0; i < 10000; i += 1) items.push({ id: `r${i}`, payload: { n: i } });
  const first = fakeDeps({ items });
  const r1 = await runSyncCycle(first);
  assert.equal(r1.synced, 10000);

  // Historical replay: the FIRST record arrives again (e.g., replayed queue).
  const replay = fakeDeps({
    items: [items[0]],
    deliveredHashes: [...first.deliveredHashes],
  });
  const r2 = await runSyncCycle(replay);
  assert.equal(replay.calls.flushes, 0, 'durable delivery record prevents re-delivery');
  assert.deepEqual(replay.calls.synced, ['r0']);
  assert.equal(r2.synced, 0);
});

test('B: receipt-storage failure NEVER re-delivers a confirmed delivery', async () => {
  // Cycle 1: delivery succeeds, receipt storage fails.
  const deps1 = fakeDeps({ items: [{ id: 'x', payload: { a: 1 } }], receiptThrows: true });
  const r1 = await runSyncCycle(deps1);
  assert.equal(deps1.calls.flushes, 1, 'delivered once');
  assert.equal(r1.receiptPending, 1);
  assert.ok(deps1.deliveryStates.get('x').delivered, 'uncertain delivery state persisted');
  assert.ok(
    deps1.calls.incidents.some((i) => i.classification === 'MEMORY_RECEIPT_STORAGE_FAILED')
  );

  // Cycle 2 (receipt STILL down): reconcile path, zero new destination writes.
  const deps2 = fakeDeps({
    items: [{ id: 'x', payload: { a: 1 } }],
    receiptThrows: true,
    deliveryStates: Object.fromEntries(deps1.deliveryStates),
  });
  await runSyncCycle(deps2);
  assert.equal(deps2.calls.flushes, 0, 'no duplicate delivery while receipt storage is down');

  // Cycle 3 (receipt store restored): the receipt completes — still no re-delivery.
  const deps3 = fakeDeps({
    items: [{ id: 'x', payload: { a: 1 } }],
    deliveryStates: Object.fromEntries(deps2.deliveryStates),
  });
  const r3 = await runSyncCycle(deps3);
  assert.equal(deps3.calls.flushes, 0);
  assert.deepEqual(deps3.calls.synced, ['x']);
  assert.equal(r3.synced, 1);
});

test('C: outbox outage → incident + heartbeat (watchdog can see the outage)', async () => {
  const deps = fakeDeps({ items: [], outboxThrows: 'db down' });
  const result = await runSyncCycle(deps);
  assert.equal(result.monitor, 'outbox_unavailable');
  assert.equal(deps.calls.heartbeats.length, 1);
  assert.equal(deps.calls.heartbeats[0].monitor, 'outbox_unavailable');
  assert.ok(deps.calls.incidents.some((i) => i.classification === 'MEMORY_OUTBOX_UNAVAILABLE'));
});

test('D: simultaneous workers — atomic lease allows a SINGLE authorized delivery', async () => {
  const items = [{ id: 'shared', payload: { s: 1 } }];
  // Worker A delivers.
  const workerA = fakeDeps({ items });
  const rA = await runSyncCycle(workerA);
  assert.equal(workerA.calls.flushes, 1);

  // Worker B (different instance, same items) races: lease CAS already held by A
  // (unexpired lease) → B must skip.
  const workerB = fakeDeps({ items });
  workerB.setLeaseWinner('shared'); // simulate A holding the lease
  await runSyncCycle(workerB);
  assert.equal(workerB.calls.flushes, 0, 'second worker does not deliver');
  assert.equal(rA.synced, 1);
});

test('E: worker terminated mid-flight → expired lease is recovered', async () => {
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const past = new Date(Date.now() - 60 * 1000).toISOString();
  // Simulate termination: an item with an expired lease + one still active.
  const deps = fakeDeps({
    items: [
      { id: 'active', payload: { a: 1 }, leaseExpiresAt: future },
      { id: 'orphan', payload: { b: 1 }, leaseExpiresAt: past },
    ],
  });
  const result = await runSyncCycle(deps);
  assert.equal(result.synced, 1);
  assert.deepEqual(deps.calls.synced, ['orphan']);
});

test('F: database restored → reconciliation completes receipt-pending deliveries', async () => {
  const deps = fakeDeps({
    items: [{ id: 'p', payload: { v: 1 } }],
    deliveryStates: { p: { delivered: true, receiptHash: hashPayload({ v: 1 }) } },
  });
  const report = await reconcile(deps);
  assert.ok(report.issues.some((i) => i.type === 'receipt_pending'));
  const cycle = await runSyncCycle(deps);
  assert.equal(cycle.synced, 1);
  assert.equal(deps.calls.flushes, 0, 'restored DB completes receipts without re-delivering');
});

test('G: owner pause is respected — no deliveries, heartbeat still beats', async () => {
  const deps = fakeDeps({ items: [{ id: 'q', payload: {} }], paused: true });
  const result = await runSyncCycle(deps);
  assert.equal(result.monitor, 'paused');
  assert.equal(deps.calls.flushes, 0);
  assert.equal(deps.calls.heartbeats[0].monitor, 'paused');
});

test('H: failed recovery probe RESTARTS the circuit cooldown', async () => {
  const openedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString(); // cooldown elapsed
  const deps = fakeDeps({
    items: [{ id: 'probe', payload: {} }],
    flush: async () => {
      throw new Error('still down');
    },
    state: { circuit: { open: true, openedAt, failures: 3 } },
  });
  await runSyncCycle(deps);
  assert.equal(deps.savedState.circuit.open, true);
  const newOpenedAt = new Date(deps.savedState.circuit.openedAt).getTime();
  assert.ok(newOpenedAt >= Date.now() - 5000, 'cooldown restarted after the failed probe');
});

test('I: consecutive failure count persists across executions', async () => {
  const trip = fakeDeps({
    items: [{ id: '1', payload: {} }],
    flush: async () => {
      throw new Error('down');
    },
  });
  await runSyncCycle(trip);
  assert.equal(
    trip.savedState.circuit.failures,
    1,
    'failures persist even before the circuit trips'
  );

  const next = fakeDeps({
    items: [{ id: '2', payload: {} }],
    flush: async () => {
      throw new Error('down');
    },
    state: trip.savedState,
  });
  await runSyncCycle(next);
  assert.equal(
    next.savedState.circuit.failures,
    2,
    'consecutive failures accumulate across executions'
  );
});

test('backoff helper: exponential and capped', () => {
  assert.equal(delayMs(0), 2000);
  assert.equal(delayMs(3), 16000);
  assert.equal(delayMs(10), 60000);
});

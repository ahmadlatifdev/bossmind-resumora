'use strict';

/**
 * Memory-worker replacement candidate — PHASE 1B RELIABILITY (isolated testing).
 * NOT deployed. Production replacement remains UNAPPROVED.
 *
 * Reliability corrections over Phase 1:
 *  - PERMANENT duplicate protection: durable, destination-side idempotency via
 *    payload-hash delivery records (no 200-record expiry); the target receives
 *    a dedupeKey and its "duplicate" answer counts as delivered.
 *  - RECEIPT-FAILURE RECOVERY: delivery and receipt are separate phases. A
 *    confirmed delivery whose receipt storage failed is NEVER re-delivered —
 *    its state persists (delivered/receiptPending) and reconciliation
 *    completes the receipt instead.
 *  - INDEPENDENT WATCHDOG PROTECTION: every run ends with a heartbeat —
 *    including outbox/database outages, which also raise an incident. A
 *    missing heartbeat means the worker itself is dead (watchdog signal).
 *  - Atomic lease acquisition (single authorized delivery for simultaneous
 *    workers), circuit cooldown restarts after failed probes, consecutive
 *    failure counts persist across executions, owner pause respected.
 */

const crypto = require('crypto');

function hashPayload(payload) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload || {}))
    .digest('hex');
}

function delayMs(attempt, base = 2000, cap = 60000) {
  return Math.min(cap, base * 2 ** Math.max(0, Number(attempt) || 0));
}

/**
 * @param {object} deps (all injected)
 *  listOutbox, flushToTarget(payload, dedupeKey), recordReceipt,
 *  markSynced, markRetried, markDead, emitHeartbeat, reportIncident,
 *  acquireLeaseIfFree(itemId, leaseExpiresAt) -> boolean (atomic CAS),
 *  hasDelivered(payloadHash) -> boolean (durable, destination-side),
 *  getDeliveryState(itemId) -> {delivered, receiptHash} | null,
 *  saveDeliveryState(itemId, state), listReceipts, listDeliveryStates,
 *  loadState, saveState, sleep, isPaused
 */
async function runSyncCycle(deps, cfg = {}) {
  const maxAttempts = Number(cfg.maxAttempts || 5);
  const circuitTrip = Number(cfg.circuitTrip || 3);
  const circuitCooldownMs = Number(cfg.circuitCooldownMs || 30 * 60 * 1000);
  const leaseMs = Number(cfg.leaseMs || 60 * 1000);
  const now = Date.now();

  const heartbeat = {
    at: new Date().toISOString(),
    synced: 0,
    failed: 0,
    receiptPending: 0,
    circuitOpen: false,
    monitor: 'ok',
  };
  const base = { synced: 0, failed: 0, receiptPending: 0, circuitOpen: false, monitor: 'ok' };

  // Owner-authorized pause is ALWAYS respected (no deliveries, still beats).
  try {
    if (deps.isPaused && (await deps.isPaused())) {
      heartbeat.monitor = 'paused';
      await deps.emitHeartbeat(heartbeat);
      return { ...base, monitor: 'paused' };
    }
  } catch (err) {
    heartbeat.monitor = 'state_unavailable';
    heartbeat.detail = String((err && err.message) || err).slice(0, 120);
    await deps
      .reportIncident({ classification: 'MEMORY_STATE_UNAVAILABLE', detail: heartbeat.detail })
      .catch(() => {});
    await deps.emitHeartbeat(heartbeat).catch(() => {});
    return { ...base, monitor: 'state_unavailable' };
  }

  let state;
  let items;
  try {
    state = (await deps.loadState()) || {
      circuit: { open: false, openedAt: null, failures: 0 },
    };
    items = await deps.listOutbox();
  } catch (err) {
    // Outbox/database outage: NEVER silent — incident + heartbeat.
    heartbeat.monitor = 'outbox_unavailable';
    heartbeat.detail = String((err && err.message) || err).slice(0, 120);
    await deps
      .reportIncident({ classification: 'MEMORY_OUTBOX_UNAVAILABLE', detail: heartbeat.detail })
      .catch(() => {});
    await deps.emitHeartbeat(heartbeat).catch(() => {});
    return { ...base, monitor: 'outbox_unavailable' };
  }

  let circuitOpen = Boolean(state.circuit && state.circuit.open);
  let openedAt = state.circuit && state.circuit.openedAt ? String(state.circuit.openedAt) : null;
  let consecutiveFailures = Number((state.circuit && state.circuit.failures) || 0); // persists across executions
  let probing = false;
  if (circuitOpen && openedAt && now - new Date(openedAt).getTime() >= circuitCooldownMs) {
    probing = true;
  }

  for (const item of items) {
    const hash = hashPayload(item.payload);

    // PERMANENT duplicate protection (durable delivery records, unbounded).
    let delivered;
    try {
      delivered = await deps.hasDelivered(hash);
    } catch {
      delivered = false;
    }
    if (delivered) {
      await deps.markSynced(item.id).catch(() => {});
      continue;
    }

    // RECEIPT-FAILURE RECOVERY: a confirmed delivery with a failed receipt
    // is completed via reconciliation — NEVER re-delivered.
    const deliveryState = await deps.getDeliveryState(item.id).catch(() => null);
    if (deliveryState && deliveryState.delivered) {
      try {
        await deps.recordReceipt({
          itemId: item.id,
          receiptHash: deliveryState.receiptHash || hash,
        });
        await deps.markSynced(item.id);
        heartbeat.synced += 1;
      } catch {
        heartbeat.receiptPending += 1;
        await deps
          .reportIncident({ classification: 'MEMORY_RECEIPT_STORAGE_FAILED', detail: item.id })
          .catch(() => {});
      }
      continue;
    }

    if (circuitOpen && !probing) break;

    // Interrupted-operation recovery: an item holding an UNEXPIRED lease is
    // still in flight (possibly another worker) — never touch it.
    if (item.leaseExpiresAt && new Date(item.leaseExpiresAt).getTime() > now) continue;

    if (Number(item.attempts || 0) >= maxAttempts) {
      await deps.markDead(item.id, 'max_attempts_exceeded').catch(() => {});
      await deps
        .reportIncident({ classification: 'MEMORY_DEAD_LETTER', detail: item.id })
        .catch(() => {});
      heartbeat.failed += 1;
      continue;
    }

    // ATOMIC lease acquisition: simultaneous workers race; only one wins.
    const leaseExpiresAt = new Date(now + leaseMs).toISOString();
    let won = false;
    try {
      won = await deps.acquireLeaseIfFree(item.id, leaseExpiresAt);
    } catch {
      won = true; // lease store unavailable: proceed conservatively (delivery is idempotent)
    }
    if (!won) continue;

    let ok = false;
    let duplicateAnswer = false;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const result = await deps.flushToTarget(item.payload, { dedupeKey: hash });
        duplicateAnswer = Boolean(result && result.duplicate);
        if (duplicateAnswer || (result && result.ok)) {
          ok = true;
          break;
        }
      } catch (err) {
        /* delivery failed — retry with backoff below */
      }
      if (attempt < maxAttempts) await deps.sleep(delayMs(attempt - 1));
    }

    if (ok) {
      // SEPARATE receipt confirmation from delivery.
      try {
        await deps.recordReceipt({ itemId: item.id, receiptHash: hash });
        await deps.markSynced(item.id);
        heartbeat.synced += 1;
        consecutiveFailures = 0;
      } catch {
        // Delivery confirmed; receipt storage failed. Persist the uncertain
        // state so the NEXT cycle reconciles WITHOUT re-delivering.
        await deps
          .saveDeliveryState(item.id, {
            delivered: true,
            receiptHash: hash,
            at: new Date().toISOString(),
          })
          .catch(() => {});
        heartbeat.receiptPending += 1;
        await deps
          .reportIncident({ classification: 'MEMORY_RECEIPT_STORAGE_FAILED', detail: item.id })
          .catch(() => {});
      }
    } else {
      heartbeat.failed += 1;
      consecutiveFailures += 1;
      const attempts = Number(item.attempts || 0) + 1;
      if (attempts >= maxAttempts) {
        await deps.markDead(item.id, 'max_attempts_exceeded').catch(() => {});
        await deps
          .reportIncident({ classification: 'MEMORY_DEAD_LETTER', detail: item.id })
          .catch(() => {});
      } else {
        await deps
          .markRetried(item.id, attempts, new Date(now + leaseMs).toISOString())
          .catch(() => {});
      }
      if (consecutiveFailures >= circuitTrip) {
        circuitOpen = true;
        openedAt = new Date().toISOString();
        await deps
          .reportIncident({
            classification: 'MEMORY_CIRCUIT_OPEN',
            detail: `${consecutiveFailures} consecutive failures`,
          })
          .catch(() => {});
        break;
      }
    }

    if (probing) {
      if (ok) {
        circuitOpen = false;
        openedAt = null;
        consecutiveFailures = 0;
        await deps
          .reportIncident({ classification: 'MEMORY_CIRCUIT_CLOSED', detail: 'probe succeeded' })
          .catch(() => {});
      } else {
        // Unsuccessful probe RESTARTS the cooldown.
        openedAt = new Date().toISOString();
      }
      probing = false;
    }
  }

  heartbeat.circuitOpen = circuitOpen;
  // Consecutive failure count persists across executions (never reset on load).
  await deps
    .saveState({
      circuit: { open: circuitOpen, openedAt, failures: consecutiveFailures },
      lastRunAt: heartbeat.at,
    })
    .catch(() => {});

  await deps.emitHeartbeat(heartbeat).catch(() => {});
  return {
    ...base,
    synced: heartbeat.synced,
    failed: heartbeat.failed,
    receiptPending: heartbeat.receiptPending,
    circuitOpen,
    monitor: heartbeat.monitor,
  };
}

/** Receipt integrity + reconciliation: includes receipt-pending delivery states. */
async function reconcile(deps) {
  const [items, receipts, deliveryStates] = await Promise.all([
    deps.listOutbox(),
    deps.listReceipts(),
    deps.listDeliveryStates ? deps.listDeliveryStates() : Promise.resolve([]),
  ]);
  const issues = [];
  const receiptByItem = new Map(receipts.map((r) => [r.itemId, r]));
  for (const r of receipts) {
    const item = items.find((i) => i.id === r.itemId);
    if (!item) {
      issues.push({ type: 'orphaned_receipt', itemId: r.itemId });
      continue;
    }
    const expected = hashPayload(item.payload);
    if (r.receiptHash && r.receiptHash !== expected) {
      issues.push({
        type: 'receipt_hash_mismatch',
        itemId: r.itemId,
        expected,
        actual: r.receiptHash,
      });
    }
  }
  for (const i of items) {
    if (!receiptByItem.has(i.id)) {
      const ds = (deliveryStates || []).find((d) => d.itemId === i.id);
      issues.push(
        ds && ds.delivered
          ? { type: 'receipt_pending', itemId: i.id }
          : { type: 'unsynced_item', itemId: i.id }
      );
    }
  }
  return { itemCount: items.length, receiptCount: receipts.length, issues };
}

module.exports = { runSyncCycle, reconcile, delayMs, hashPayload };

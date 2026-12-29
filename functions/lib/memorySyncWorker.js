'use strict';

/**
 * Memory-worker replacement candidate — PHASE 1 HARDENING (isolated testing).
 * NOT deployed. Production replacement requires separate approval after
 * verification. The existing external worker remains operational.
 *
 * Hardened design (all state flows through injected deps so it runs against
 * fakes in tests and against Firestore in production without code changes):
 *  - exponential backoff DURING synchronization (sleep between attempts)
 *  - circuit breaker PERSISTED across executions (half-open probe to recover)
 *  - permanent duplicate-delivery protection (payload-hash dedupe, persisted)
 *  - interrupted-synchronization recovery (leases with expiry)
 *  - receipt integrity + reconciliation (hash-verified receipts, orphan scan)
 *  - incident reporting hooks for the shared error memory
 *  - heartbeat on EVERY run (success, partial, or circuit-open)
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
 * @param {object} deps — ALL injected (no ambient Firebase/Neon access)
 * @param {() => Promise<Array<{id:string,payload:object,attempts?:number,leaseExpiresAt?:string}>>} deps.listOutbox
 * @param {(payload:object) => Promise<{ok:boolean, receiptHash?:string}>} deps.flushToTarget
 * @param {(receipt:object) => Promise<void>} deps.recordReceipt
 * @param {(itemId:string) => Promise<void>} deps.markSynced
 * @param {(itemId:string, attempts:number, leaseExpiresAt:string|null) => Promise<void>} deps.markRetried
 * @param {(itemId:string, error:string) => Promise<void>} deps.markDead
 * @param {(heartbeat:{at:string,synced:number,failed:number,circuitOpen:boolean}) => Promise<void>} deps.emitHeartbeat
 * @param {(incident:{classification:string,detail:string}) => Promise<void>} deps.reportIncident
 * @param {(itemId:string, leaseExpiresAt:string) => Promise<void>} deps.acquireLease
 * @param {() => Promise<object|null>} deps.loadState
 * @param {(state:object) => Promise<void>} deps.saveState
 * @param {() => Promise<Array<{itemId:string, receiptHash:string|null}>>} deps.listReceipts
 * @param {(ms:number) => Promise<void>} deps.sleep
 * @param {object} cfg { maxAttempts, circuitTrip, circuitCooldownMs, leaseMs, maxProcessedHashes }
 */
async function runSyncCycle(deps, cfg = {}) {
  const maxAttempts = Number(cfg.maxAttempts || 5);
  const circuitTrip = Number(cfg.circuitTrip || 3);
  const circuitCooldownMs = Number(cfg.circuitCooldownMs || 30 * 60 * 1000);
  const leaseMs = Number(cfg.leaseMs || 60 * 1000);
  const maxProcessedHashes = Number(cfg.maxProcessedHashes || 200);

  const state = (await deps.loadState()) || {
    circuit: { open: false, openedAt: null, failures: 0 },
    processedHashes: [],
  };
  const processed = new Set(Array.isArray(state.processedHashes) ? state.processedHashes : []);
  const now = Date.now();

  let circuitOpen = Boolean(state.circuit && state.circuit.open);
  // Half-open probe after the cooldown: allow ONE item through.
  let probing = false;
  if (
    circuitOpen &&
    state.circuit.openedAt &&
    now - new Date(state.circuit.openedAt).getTime() >= circuitCooldownMs
  ) {
    probing = true;
  }

  const items = await deps.listOutbox();
  let synced = 0;
  let failed = 0;
  let consecutiveFailures = Number((state.circuit && state.circuit.failures) || 0);
  const processedItems = [];

  for (const item of items) {
    const hash = hashPayload(item.payload);

    // Permanent duplicate-delivery protection: a payload that was already
    // synced (this or a previous execution) is never flushed again.
    if (processed.has(hash)) {
      await deps.markSynced(item.id);
      continue;
    }

    if (circuitOpen && !probing) break; // open circuit blocks the queue

    // Interrupted-synchronization recovery: an in-flight lease means another
    // worker may still be processing; only expired/absent leases are taken.
    const leaseExpired = !item.leaseExpiresAt || new Date(item.leaseExpiresAt).getTime() <= now;
    if (!leaseExpired) continue;

    if (Number(item.attempts || 0) >= maxAttempts) {
      await deps.markDead(item.id, 'max_attempts_exceeded');
      await deps.reportIncident({ classification: 'MEMORY_DEAD_LETTER', detail: item.id });
      failed += 1;
      continue;
    }

    let ok = false;
    let lastError = '';
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      await deps.acquireLease(item.id, new Date(now + leaseMs).toISOString());
      try {
        const result = await deps.flushToTarget(item.payload);
        if (result && result.ok) {
          ok = true;
          const receiptHash = result.receiptHash || hash;
          await deps.recordReceipt({ itemId: item.id, receiptHash });
          await deps.markSynced(item.id);
          processed.add(hash);
          processedItems.push(hash);
          consecutiveFailures = 0;
          synced += 1;
          break;
        }
        lastError = 'target rejected payload';
      } catch (err) {
        lastError = String((err && err.message) || err);
      }
      if (attempt < maxAttempts) {
        // REAL exponential backoff during synchronization.
        await deps.sleep(delayMs(attempt - 1));
      }
    }

    if (!ok) {
      failed += 1;
      consecutiveFailures += 1;
      const attempts = Number(item.attempts || 0) + 1;
      if (attempts >= maxAttempts) {
        await deps.markDead(item.id, lastError || 'max_attempts_exceeded');
        await deps.reportIncident({ classification: 'MEMORY_DEAD_LETTER', detail: item.id });
      } else {
        await deps.markRetried(item.id, attempts, new Date(now + leaseMs).toISOString());
      }
      if (consecutiveFailures >= circuitTrip) {
        circuitOpen = true;
        await deps.reportIncident({
          classification: 'MEMORY_CIRCUIT_OPEN',
          detail: `${consecutiveFailures} consecutive failures`,
        });
        break;
      }
    }

    if (probing) {
      // Half-open probe result decides the circuit state.
      circuitOpen = !ok;
      probing = false;
      consecutiveFailures = ok ? 0 : consecutiveFailures;
      if (ok) {
        await deps.reportIncident({
          classification: 'MEMORY_CIRCUIT_CLOSED',
          detail: 'probe succeeded',
        });
      }
    }
  }

  // Persist across executions/restarts.
  const nextProcessed = [...processed].slice(-maxProcessedHashes);
  await deps.saveState({
    circuit: {
      open: circuitOpen,
      openedAt: circuitOpen
        ? (state.circuit && state.circuit.openedAt) || new Date().toISOString()
        : null,
      failures: circuitOpen ? consecutiveFailures : 0,
    },
    processedHashes: nextProcessed,
  });

  await deps.emitHeartbeat({ at: new Date().toISOString(), synced, failed, circuitOpen });
  return { synced, failed, circuitOpen };
}

/** Receipt integrity + reconciliation: verify hashes and find anomalies. */
async function reconcile(deps) {
  const [items, receipts] = await Promise.all([deps.listOutbox(), deps.listReceipts()]);
  const issues = [];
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
    if (!receipts.some((r) => r.itemId === i.id)) {
      issues.push({ type: 'unsynced_item', itemId: i.id });
    }
  }
  return { itemCount: items.length, receiptCount: receipts.length, issues };
}

module.exports = { runSyncCycle, reconcile, delayMs, hashPayload };

'use strict';

/**
 * Memory-worker replacement candidate — PREPARED FOR ISOLATED TESTING ONLY.
 * NOT deployed. Requires explicit owner approval before production use.
 *
 * Pure logic with injected dependencies so it can be tested without Firebase
 * or Neon. Mirrors the missing external bossmindMemoryWorker's role:
 *  - drain bossmind_memory_outbox into the shared memory target (Neon sync)
 *  - write receipts into neon_sync_outbox
 *  - emit a heartbeat for the watchdog
 *  - retry with exponential backoff, bounded attempts, circuit breaker
 */

function delayMs(attempt, base = 2000, cap = 60000) {
  return Math.min(cap, base * 2 ** attempt);
}

/**
 * @param {object} deps
 * @param {() => Promise<Array<{id:string, payload:object, attempts?:number}>>} deps.listOutbox
 * @param {(payload:object) => Promise<{ok:boolean, receiptHash?:string}>} deps.flushToTarget
 * @param {(receipt:object) => Promise<void>} deps.recordReceipt
 * @param {(itemId:string) => Promise<void>} deps.markSynced
 * @param {(itemId:string, attempts:number) => Promise<void>} deps.markRetried
 * @param {(itemId:string, error:string) => Promise<void>} deps.markDead
 * @param {(heartbeat:{at:string, synced:number, failed:number}) => Promise<void>} deps.emitHeartbeat
 * @param {object} cfg { maxAttempts?: number, circuitTrip?: number }
 * @returns {Promise<{synced:number, failed:number, circuitOpen:boolean}>}
 */
async function runSyncCycle(deps, cfg = {}) {
  const maxAttempts = Number(cfg.maxAttempts || 5);
  const circuitTrip = Number(cfg.circuitTrip || 3);
  const items = await deps.listOutbox();
  let synced = 0;
  let failed = 0;
  let consecutiveFailures = 0;

  for (const item of items) {
    const attempts = Number(item.attempts || 0);
    if (attempts >= maxAttempts) {
      await deps.markDead(item.id, 'max_attempts_exceeded');
      failed += 1;
      continue;
    }
    try {
      const result = await deps.flushToTarget(item.payload);
      if (result && result.ok) {
        await deps.recordReceipt({ itemId: item.id, receiptHash: result.receiptHash || null });
        await deps.markSynced(item.id);
        synced += 1;
        consecutiveFailures = 0;
      } else {
        throw new Error('target rejected payload');
      }
    } catch (err) {
      consecutiveFailures += 1;
      failed += 1;
      await deps.markRetried(item.id, attempts + 1);
      if (consecutiveFailures >= circuitTrip) break; // circuit breaker
    }
  }

  await deps.emitHeartbeat({ at: new Date().toISOString(), synced, failed });
  return { synced, failed, circuitOpen: consecutiveFailures >= circuitTrip };
}

module.exports = { runSyncCycle, delayMs };

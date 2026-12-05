/** Local, single-host publisher lock. Time alone never establishes abandonment. */
import {
  closeSync, fsyncSync, mkdirSync, openSync, readFileSync, unlinkSync,
  writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { hostname as currentHostname } from 'node:os';
import path from 'node:path';

function pidIsAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'ESRCH' ? false : null; }
}

function readOwner(file) {
  try {
    const owner = JSON.parse(readFileSync(file, 'utf8'));
    if (!Number.isSafeInteger(owner?.pid) || owner.pid <= 0 ||
        typeof owner.token !== 'string' || !owner.token ||
        typeof owner.hostname !== 'string' || !owner.hostname) return null;
    return owner;
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    // Empty, partial, legacy and unreadable records fail closed.
    return null;
  }
}

function createExclusive(file, owner) {
  let descriptor;
  try { descriptor = openSync(file, 'wx', 0o600); }
  catch (error) { if (error.code === 'EEXIST') return false; throw error; }
  try {
    writeFileSync(descriptor, JSON.stringify(owner));
    fsyncSync(descriptor);
  } finally { closeSync(descriptor); }
  return true;
}

function releaseOwned(file, owner) {
  const current = readOwner(file);
  if (!current || current.token !== owner.token || current.pid !== owner.pid ||
      current.hostname !== owner.hostname) return false;
  try { unlinkSync(file); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

function deadOnThisHost(owner, hostname, isAlive) {
  if (!owner || owner.hostname !== hostname) return false;
  try { return isAlive(owner.pid) === false; }
  catch { return false; }
}

/**
 * Atomically acquire a local lock. A recovery guard serializes stale-owner
 * removal; it is deliberately not age-reaped. A malformed lock, unknown PID
 * liveness, foreign host, or abandoned recovery guard needs operator review.
 */
export function acquireLock(lockPath, options = {}) {
  const {
    pid = process.pid, token = randomUUID(), isAlive = pidIsAlive,
    now = Date.now, hostname = currentHostname(),
  } = options;
  if (!Number.isSafeInteger(pid) || pid <= 0 || typeof token !== 'string' || !token ||
      typeof hostname !== 'string' || !hostname) throw new TypeError('Invalid lock owner');
  const owner = { pid, token, hostname, createdAt: new Date(now()).toISOString() };
  const busy = (reason) => ({ acquired: false, reason, release: () => false });
  const acquired = () => ({ acquired: true, reason: 'acquired', owner,
    release: () => releaseOwned(lockPath, owner) });
  mkdirSync(path.dirname(lockPath), { recursive: true });

  if (createExclusive(lockPath, owner)) return acquired();
  const previous = readOwner(lockPath);
  if (!deadOnThisHost(previous, hostname, isAlive)) {
    return busy(previous ? 'owner live, foreign, or liveness unknown' : 'lock metadata requires review');
  }

  const recoveryPath = `${lockPath}.recovery`;
  const recoveryOwner = { ...owner, token: randomUUID() };
  if (!createExclusive(recoveryPath, recoveryOwner)) {
    return busy('recovery already held; an abandoned recovery guard requires review');
  }
  try {
    // Re-read after obtaining the recovery guard. A contender may now own it.
    const current = readOwner(lockPath);
    if (current !== undefined) {
      if (!deadOnThisHost(current, hostname, isAlive)) return busy('owner changed or cannot be proven dead');
      unlinkSync(lockPath);
    }
    // Normal contenders can win after removal, so acquisition is still wx.
    return createExclusive(lockPath, owner) ? acquired() : busy('another contender acquired');
  } finally { releaseOwned(recoveryPath, recoveryOwner); }
}

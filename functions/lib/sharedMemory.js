'use strict';

/**
 * BossMind Central Shared Memory (Resumora project namespace).
 *
 * Authoritative, version-controlled, Firestore-backed memory records with:
 *  - project isolation (every record carries `project`)
 *  - duplicate detection (content hash)
 *  - versioned records (revision counter + update history)
 *  - timestamped audit history
 *  - recurrence counting for incidents
 *
 * Agents/automations MUST consultMemory() before starting work and
 * recordMemory() after verified results. Sensitive data (credentials,
 * financial records, PII) must never be stored here — reference them.
 */

const crypto = require('crypto');

const MEMORY_COL = 'bossmind_memory';

function hashContent(content) {
  return crypto
    .createHash('sha256')
    .update(String(content || ''))
    .digest('hex')
    .slice(0, 24);
}

function getDb() {
  // eslint-disable-next-line global-require
  const { getFirestore } = require('firebase-admin/firestore');
  return getFirestore();
}

/** Read the most recent memory records for a project (or all). */
async function consultMemory(db, { project = 'resumora', kinds = null, limit = 10 } = {}) {
  let q = db
    .collection(MEMORY_COL)
    .where('project', '==', String(project))
    .orderBy('createdAt', 'desc')
    .limit(Math.min(Number(limit) || 10, 50));
  const snap = await q.get();
  let records = snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
  if (Array.isArray(kinds) && kinds.length) {
    records = records.filter((r) => kinds.includes(r.kind));
  }
  return records;
}

/**
 * Record a verified result / decision / incident in shared memory.
 * Duplicate detection: an identical content hash within `dedupeWindowMs`
 * (default 10 min) returns the existing record instead of creating a new one.
 */
async function recordMemory(
  db,
  { project = 'resumora', kind = 'note', title = '', summary = '', evidence = {}, severity = null }
) {
  const now = new Date();
  const hash = hashContent(`${project}|${kind}|${title}|${summary}`);

  // Duplicate detection + recurrence counting.
  const dupSnap = await db
    .collection(MEMORY_COL)
    .where('project', '==', String(project))
    .where('contentHash', '==', hash)
    .orderBy('createdAt', 'desc')
    .limit(3)
    .get();
  const recentDup = dupSnap.docs.find((d) => {
    const created = (d.data() || {}).createdAt;
    if (!created) return false;
    const age = now.getTime() - new Date(created).getTime();
    return age < 10 * 60 * 1000;
  });
  if (recentDup) {
    await recentDup.ref.update({
      recurrenceCount: ((recentDup.data() || {}).recurrenceCount || 1) + 1,
      lastOccurredAt: now.toISOString(),
    });
    return { id: recentDup.id, deduplicated: true };
  }

  const docRef = db.collection(MEMORY_COL).doc();
  await docRef.set({
    id: docRef.id,
    project: String(project),
    kind: String(kind),
    title: String(title || '').slice(0, 200),
    summary: String(summary || '').slice(0, 2000),
    evidence: evidence && typeof evidence === 'object' ? evidence : {},
    severity: severity ? String(severity) : null,
    contentHash: hash,
    revision: 1,
    recurrenceCount: 1,
    createdAt: now.toISOString(),
    lastOccurredAt: now.toISOString(),
    updatedAt: now.toISOString(),
    auditHistory: [{ at: now.toISOString(), action: 'created', revision: 1 }],
  });
  return { id: docRef.id, deduplicated: false };
}

/** Append a new revision to an existing record (version-controlled update). */
async function appendRevision(db, id, { summary = null, evidence = null }) {
  const ref = db.collection(MEMORY_COL).doc(String(id));
  const snap = await ref.get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  const nextRevision = Number(data.revision || 1) + 1;
  const now = new Date().toISOString();
  await ref.update({
    revision: nextRevision,
    ...(summary !== null ? { summary: String(summary).slice(0, 2000) } : {}),
    ...(evidence !== null ? { evidence } : {}),
    updatedAt: now,
    auditHistory: [
      ...(Array.isArray(data.auditHistory) ? data.auditHistory : []),
      { at: now, action: 'revised', revision: nextRevision },
    ].slice(-50),
  });
  return { id, revision: nextRevision };
}

/**
 * Incident record (error memory) with recurrence tracking. Consult first —
 * an identical incident within the dedupe window increments the recurrence
 * count instead of creating a duplicate.
 */
async function recordIncident(
  db,
  {
    project = 'resumora',
    service = '',
    classification = '',
    severity = 'low',
    rootCause = null,
    solution = null,
    deploymentVersion = null,
  }
) {
  return recordMemory(db, {
    project,
    kind: 'incident',
    title: `${service || 'service'}: ${classification || 'unclassified error'}`,
    summary: JSON.stringify({ service, classification, rootCause, solution, deploymentVersion }),
    evidence: { service, classification, severity, rootCause, solution, deploymentVersion },
    severity,
  });
}

/** Read shared-memory health stats for the master dashboard. */
async function getMemoryStats(db) {
  const snap = await db.collection(MEMORY_COL).limit(100).get();
  const records = snap.docs.map((d) => d.data() || {});
  const open = records.filter((r) => r.kind === 'incident' && r.resolvedAt == null).length;
  const resolved = records.filter((r) => r.kind === 'incident' && r.resolvedAt != null).length;
  const recurring = records.filter((r) => Number(r.recurrenceCount || 1) > 1).length;
  const last = records
    .map((r) => r.updatedAt || r.createdAt)
    .filter(Boolean)
    .sort()
    .pop();
  return { total: records.length, open, resolved, recurring, lastSyncAt: last || null };
}

module.exports = {
  MEMORY_COL,
  consultMemory,
  recordMemory,
  appendRevision,
  recordIncident,
  getMemoryStats,
  hashContent,
};

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  consultMemory,
  recordMemory,
  appendRevision,
  recordIncident,
  getMemoryStats,
  hashContent,
} = require('../lib/sharedMemory');

/** Minimal in-memory Firestore fake covering the queries used by sharedMemory. */
function fakeDb() {
  const store = new Map(); // collection -> Map(id -> data)
  const col = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    const rows = store.get(name);
    return {
      doc: (id) => {
        const realId = id === undefined ? `auto_${rows.size + 1}` : String(id);
        return {
          id: realId,
          async set(data) {
            rows.set(realId, { ...data, _id: realId });
          },
          async update(data) {
            rows.set(realId, { ...(rows.get(realId) || {}), ...data, _id: realId });
          },
          async get() {
            const d = rows.get(realId);
            return { exists: Boolean(d), data: () => (d ? { ...d } : undefined) };
          },
          ref: {
            id: realId,
            async update(data) {
              rows.set(realId, { ...(rows.get(realId) || {}), ...data });
            },
          },
        };
      },
      where() {
        const query = {
          where: () => query,
          orderBy: () => query,
          limit: () => query,
          async get() {
            return {
              docs: [...rows.values()].map((d) => ({
                id: d._id,
                data: () => ({ ...d }),
                ref: { update: async (x) => rows.set(d._id, { ...d, ...x }) },
              })),
            };
          },
        };
        return query;
      },
      limit() {
        return {
          async get() {
            return { docs: [...rows.values()].map((d) => ({ id: d._id, data: () => ({ ...d }) })) };
          },
        };
      },
    };
  };
  return { collection: col };
}

test('shared memory: record + consult with project isolation', async () => {
  const db = fakeDb();
  const r1 = await recordMemory(db, {
    project: 'resumora',
    kind: 'note',
    title: 't1',
    summary: 's1',
  });
  const r2 = await recordMemory(db, {
    project: 'elegancyart',
    kind: 'note',
    title: 't2',
    summary: 's2',
  });
  assert.ok(r1.id);
  assert.ok(r2.id);
  const res = await consultMemory(db, { project: 'resumora' });
  assert.equal(res.length, 1);
  assert.equal(res[0].title, 't1');
});

test('shared memory: duplicate detection increments recurrence', async () => {
  const db = fakeDb();
  await recordMemory(db, { project: 'resumora', kind: 'incident', title: 'x', summary: 'boom' });
  const dup = await recordMemory(db, {
    project: 'resumora',
    kind: 'incident',
    title: 'x',
    summary: 'boom',
  });
  assert.equal(dup.deduplicated, true);
  const stats = await getMemoryStats(db);
  assert.equal(stats.total, 1);
  assert.equal(stats.recurring, 1);
});

test('shared memory: appendRevision versions the record with audit history', async () => {
  const db = fakeDb();
  const r = await recordMemory(db, {
    project: 'resumora',
    kind: 'decision',
    title: 'd',
    summary: 'v1',
  });
  const rev = await appendRevision(db, r.id, { summary: 'v2' });
  assert.equal(rev.revision, 2);
  const recs = await consultMemory(db, { project: 'resumora' });
  assert.equal(recs[0].revision, 2);
  assert.equal(recs[0].auditHistory.length, 2);
});

test('shared memory: incident records carry classification + severity', async () => {
  const db = fakeDb();
  const r = await recordIncident(db, {
    service: 'resume',
    classification: 'EDIT_LIMIT_REACHED',
    severity: 'high',
    deploymentVersion: 'b788bee',
  });
  assert.ok(r.id);
  const stats = await getMemoryStats(db);
  assert.equal(stats.open, 1);
});

test('shared memory: hashContent is stable', () => {
  assert.equal(hashContent('abc'), hashContent('abc'));
  assert.notEqual(hashContent('abc'), hashContent('abd'));
});

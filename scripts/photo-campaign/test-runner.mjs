#!/usr/bin/env node
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ANCHOR_MS, EXPECTED_PAGE_ID, CAPTIONS, LANGS, cycleKey, imgName,
  dueCycleFor, cycleDueAt, migrateLedger, selectCycle, runCampaign,
  createFileStore, createFacebookPublisher, parseArguments,
} from './runner.mjs';

const atCycle2 = () => Date.parse('2026-12-18T09:00:00-05:00');
class MemoryStore {
  constructor(ledger = {}, image = true) {
    this.value = structuredClone(ledger);
    this.image = image; this.hash = 'unchanged-image-hash';
    this.saves = 0; this.failSave = 0; this.completed = [];
  }
  read() { return structuredClone(this.value); }
  save(value) {
    this.saves++;
    if (this.failSave === this.saves) throw new Error('Simulated crash before durable write');
    this.value = structuredClone(value);
  }
  imageExists() { return this.image; }
  imagePath(cycle) { return '/mock/' + imgName(cycle); }
  imageHash() { return this.hash; }
  complete(cycle) { this.completed.push(cycle); }
}
const credentials = async () => ({ token: 'test-token', pageId: EXPECTED_PAGE_ID });
function fixture(ledger = {}, options = {}) {
  const store = new MemoryStore(ledger, options.image ?? true);
  const calls = { publish: [], verify: [], generate: 0, credentials: 0 };
  const publisher = {
    publish: async (args) => {
      calls.publish.push(args);
      assert.equal(store.read()[cycleKey(2, args.lang)]?.status, 'submitting', 'intent is durable before dispatch');
      return { outcome: 'accepted', postId: 'post-' + args.lang };
    },
    verify: async (args) => {
      calls.verify.push(args);
      assert.equal(store.read()[cycleKey(2, args.postId.split('-').at(-1))]?.postId, args.postId, 'ID is durable before verification');
      return { ok: true, url: 'https://facebook.example/' + args.postId, visibility: 'test-public' };
    },
  };
  const args = {
    store, now: atCycle2, publisher,
    getCredentials: async () => { calls.credentials++; return credentials(); },
    generate: async () => { calls.generate++; store.image = true; },
    log: () => {},
  };
  return { store, calls, publisher, args };
}
test('imports actual runner without automatic task execution', () => assert.equal(typeof runCampaign, 'function'));
test('CLI accepts only zero arguments or the sole dry-run switch', () => {
  assert.deepEqual(parseArguments([]), { dryRun: false });
  assert.deepEqual(parseArguments(['--dry-run']), { dryRun: true });
});
test('CLI rejects unknown, empty and extra arguments', () => {
  for (const args of [['--help'], [''], ['--dry-run', 'extra'], ['--dry-run', ''], ['extra', '--dry-run']]) {
    assert.throws(() => parseArguments(args), /Usage/);
  }
});
test('Windows launcher guards arguments and has a hardcoded dry-run invocation', () => {
  // Source verification only: cmd.exe execution is an operator check on Windows.
  const source = readFileSync(new URL('./run.bat', import.meta.url), 'utf8');
  assert.match(source, /if not "%2"=="" goto invalid_arguments/);
  assert.match(source, /if "%1"=="" goto prepare_live/);
  assert.match(source, /if "%~1"=="--dry-run" goto prepare_dry\r?\ngoto invalid_arguments/);
  assert.match(source, /if "%PHOTO_CAMPAIGN_DRY_RUN%"=="1" goto execute_dry/);
  assert.match(source, /:invalid_arguments[\s\S]*exit \/b 64/);
  assert.equal(source.includes('%*'), false, 'never forward unchecked arguments');
  const invocations = source.split(/\r?\n/).filter((line) => line.startsWith('"C:\\Program Files\\nodejs\\node.exe"'));
  assert.equal(invocations.length, 2);
  assert.equal(invocations.filter((line) => line.includes('" --dry-run >>')).length, 1);
  assert.equal(invocations.filter((line) => !line.includes('--dry-run')).length, 1);
  assert.ok(source.indexOf('goto invalid_arguments') < source.indexOf(invocations[0]));
});
test('Dec18 and Jan1 calendar boundaries use Toronto 09:00', () => {
  assert.equal(dueCycleFor(ANCHOR_MS, Date.parse('2026-12-18T08:59:59-05:00')), 1);
  assert.equal(dueCycleFor(ANCHOR_MS, atCycle2()), 2);
  assert.equal(new Date(cycleDueAt(3)).toISOString(), '2027-01-01T14:00:00.000Z');
});
test('Toronto 09:00 boundary stays correct through DST', () => {
  assert.equal(dueCycleFor(ANCHOR_MS, Date.parse('2027-03-26T08:59:59-04:00')), 8);
  assert.equal(dueCycleFor(ANCHOR_MS, Date.parse('2027-03-26T09:00:00-04:00')), 9);
  assert.equal(new Date(cycleDueAt(9)).toISOString(), '2027-03-26T13:00:00.000Z');
  assert.equal(new Date(cycleDueAt(26)).toISOString(), '2027-11-19T14:00:00.000Z');
});
test('completed current cycle never backfills unstarted historical cycles', () => {
  const ledger = migrateLedger(Object.fromEntries(LANGS.map((lang) => [cycleKey(5, lang), { status: 'published' }])));
  assert.equal(selectCycle(ledger, 5).cycle, null);
  assert.equal(selectCycle(ledger, 6).cycle, 6);
});
test('actually started incomplete cycle resumes before newer work', () => {
  assert.equal(selectCycle(migrateLedger({ campaign002_en: { status: 'published' } }), 5).cycle, 2);
});
test('legacy published receipts survive migration and resume verbatim', async () => {
  const old = { status: 'published', postId: 'existing-en', url: 'old-url', at: 'old-time' };
  const f = fixture({ campaign002_en: old });
  await runCampaign(f.args);
  assert.deepEqual(f.store.read().campaign002_en, old);
  assert.deepEqual(f.calls.publish.map((p) => p.lang), ['fr', 'es']);
});
test('normal cycle writes intent and ID, then skips on repeated run', async () => {
  const f = fixture();
  assert.equal((await runCampaign(f.args)).complete, true);
  await runCampaign(f.args);
  assert.equal(f.calls.publish.length, 3);
  assert.equal(f.calls.generate, 0);
});
test('crash after remote acceptance but before ID save blocks unknown-ID resend', async () => {
  const f = fixture();
  f.publisher.publish = async () => {
    f.calls.publish.push('accepted-remotely');
    f.store.failSave = f.store.saves + 1;
    return { outcome: 'accepted', postId: 'remote-en' };
  };
  await assert.rejects(runCampaign(f.args), /Simulated crash/);
  assert.equal(f.store.read().campaign002_en.status, 'submitting');
  assert.equal(f.store.read().campaign002_en.postId, undefined);
  f.store.failSave = 0;
  f.publisher.publish = async (args) => { f.calls.publish.push(args.lang); return { outcome: 'unknown' }; };
  await runCampaign(f.args);
  assert.deepEqual(f.calls.publish, ['accepted-remotely', 'fr', 'es']);
  await runCampaign(f.args);
  assert.equal(f.calls.publish.length, 3);
});
test('crash before verified receipt retains ID and reconciles without repost', async () => {
  const f = fixture();
  f.publisher.verify = async () => {
    f.store.failSave = f.store.saves + 1;
    return { ok: true, url: 'verified-url' };
  };
  await assert.rejects(runCampaign(f.args), /Simulated crash/);
  assert.equal(f.store.read().campaign002_en.postId, 'post-en');
  f.store.failSave = 0;
  f.publisher.verify = async ({ postId }) => ({ ok: true, url: 'https://facebook.example/' + postId });
  await runCampaign(f.args);
  assert.deepEqual(f.calls.publish.map((p) => p.lang), ['en', 'fr', 'es']);
});
test('network exception before a known ID stays uncertain across runs', async () => {
  const f = fixture();
  f.publisher.publish = async (args) => { f.calls.publish.push(args.lang); throw new Error('connection reset after remote acceptance'); };
  await runCampaign(f.args);
  await runCampaign(f.args);
  assert.equal(f.calls.publish.length, 3);
  assert.equal(f.store.read().campaign002_en.status, 'uncertain');
});
for (const status of [401, 429, 503]) {
  test('read-back HTTP ' + status + ' never allows a repost', async () => {
    const f = fixture();
    f.publisher.verify = async () => ({ ok: false, error: 'HTTP ' + status });
    await runCampaign(f.args); await runCampaign(f.args);
    assert.equal(f.calls.publish.length, 3);
    assert.equal(f.store.read().campaign002_en.postId, 'post-en');
    assert.equal(f.store.read().campaign002_en.status, 'uncertain');
  });
}
test('legacy failed-without-ID record cannot silently retry', async () => {
  const f = fixture({ campaign002_en: { status: 'failed', error: 'HTTP 500' } });
  await runCampaign(f.args);
  assert.deepEqual(f.calls.publish.map((p) => p.lang), ['fr', 'es']);
  assert.equal(f.store.read().campaign002_en.status, 'uncertain');
});
test('definitive rejection alone may retry, retaining attempt history', async () => {
  const f = fixture();
  f.publisher.publish = async (args) => {
    f.calls.publish.push(args.lang);
    return { outcome: 'rejected', definitive: true, error: 'invalid parameter' };
  };
  await runCampaign(f.args); await runCampaign(f.args);
  assert.equal(f.calls.publish.length, 6);
  assert.equal(f.store.read().campaign002_en.attempts.length, 2);
  assert.equal(f.store.read().campaign002_en.attempts[0].status, 'rejected');
});
test('persisted image is reused and changed asset blocks further dispatch', async () => {
  const f = fixture();
  f.publisher.verify = async () => ({ ok: false, error: 'temporary failure' });
  await runCampaign(f.args);
  f.store.hash = 'modified-image';
  assert.equal((await runCampaign(f.args)).reason, 'recorded_cycle_image_changed');
  assert.equal(f.calls.publish.length, 3);
  assert.equal(f.calls.generate, 0);
});
test('dry run has no writes, credential reads, generation or HTTP', async () => {
  const f = fixture({ campaign002_en: { status: 'uncertain', postId: 'existing' } }, { image: false });
  const before = f.store.read();
  await runCampaign({ ...f.args, dryRun: true });
  assert.deepEqual(f.store.read(), before);
  assert.equal(f.store.saves, 0);
  assert.deepEqual(f.calls, { publish: [], verify: [], generate: 0, credentials: 0 });
});
test('wrong target fails before generation or dispatch', async () => {
  const f = fixture({}, { image: false });
  await assert.rejects(runCampaign({ ...f.args, getCredentials: async () => ({ token: 'test', pageId: 'other-brand' }) }), /not valid/);
  assert.equal(f.calls.generate, 0); assert.equal(f.calls.publish.length, 0);
});
test('real file store replaces receipts atomically without losing baseline', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'photo-ledger-'));
  try {
    const store = createFileStore(dir);
    store.save({ campaign001_en: { status: 'published', postId: 'kept' } });
    const ledger = store.read(); ledger.campaign002_en = { status: 'submitting' }; store.save(ledger);
    assert.equal(store.read().campaign001_en.postId, 'kept');
    assert.equal(readdirSync(dir).some((name) => name.endsWith('.tmp')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
const response = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
async function withImage(fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'photo-http-'));
  const imagePath = path.join(dir, 'test.png'); writeFileSync(imagePath, 'fake-image');
  try { await fn(imagePath); } finally { rmSync(dir, { recursive: true, force: true }); }
}
test('actual HTTP adapter keeps malformed 2xx, 5xx and throttling unknown', async () => withImage(async (imagePath) => {
  for (const [status, body] of [[200, null], [500, { error: { code: 1 } }], [429, { error: { code: 4 } }]]) {
    const publisher = createFacebookPublisher({ fetchImpl: async () => response(status, body) });
    assert.equal((await publisher.publish({ token: 'test', pageId: EXPECTED_PAGE_ID, imagePath, caption: CAPTIONS.en })).outcome, 'unknown');
  }
}));
test('complete Graph parameter rejection is classified definitive', async () => withImage(async (imagePath) => {
  const publisher = createFacebookPublisher({ fetchImpl: async () => response(400, { error: { code: 100 } }) });
  const result = await publisher.publish({ token: 'test', pageId: EXPECTED_PAGE_ID, imagePath, caption: CAPTIONS.en });
  assert.equal(result.outcome, 'rejected'); assert.equal(result.definitive, true);
}));
test('HTTP deadline bounds a hung fetch and aborts its signal', async () => withImage(async (imagePath) => {
  let signal;
  const publisher = createFacebookPublisher({
    timeoutMs: 15, fetchImpl: async (_url, init) => { signal = init.signal; return new Promise(() => {}); },
  });
  assert.equal((await publisher.publish({ token: 'test', pageId: EXPECTED_PAGE_ID, imagePath, caption: CAPTIONS.en })).outcome, 'unknown');
  assert.equal(signal.aborted, true);
}));
test('verification requires full caption, correct target and published state', async () => {
  const body = { id: 'id', from: { id: EXPECTED_PAGE_ID }, permalink_url: 'https://facebook.example/id', is_published: true, message: CAPTIONS.en };
  const publisher = createFacebookPublisher({ fetchImpl: async () => response(200, body) });
  const args = { token: 'test', pageId: EXPECTED_PAGE_ID, postId: 'id', caption: CAPTIONS.en };
  assert.equal((await publisher.verify(args)).ok, true);
  body.message = CAPTIONS.en.slice(0, 40) + ' wrong ending';
  assert.equal((await publisher.verify(args)).ok, false);
  body.message = CAPTIONS.en; body.is_published = false;
  assert.equal((await publisher.verify(args)).ok, false);
});

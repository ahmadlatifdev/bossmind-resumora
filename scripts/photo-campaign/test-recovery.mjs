#!/usr/bin/env node
/**
 * Legacy-ledger compatibility tests against the actual runner/store adapters.
 * Replaces the previous graph.upload/search test API. No provider calls.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCampaign, createFileStore, CAPTIONS, EXPECTED_PAGE_ID } from './runner.mjs';

function fixture(t, record) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'photo-legacy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = createFileStore(dir);
  store.save({
    ...(record ? { campaign002_en: record } : {}),
    campaign002_fr: { status: 'published', postId: 'kept-fr' },
    campaign002_es: { status: 'published', postId: 'kept-es' },
  });
  writeFileSync(store.imagePath(2), 'existing-image');
  const calls = { publish: [], verify: [], search: 0 };
  const publisher = {
    publish: async (args) => { calls.publish.push(args); return { outcome: 'accepted', postId: 'new-en' }; },
    verify: async (args) => { calls.verify.push(args); return { ok: true, url: 'https://facebook.example/' + args.postId }; },
    search: async () => { calls.search++; throw new Error('Unknown-ID automatic search is intentionally unsupported'); },
  };
  const run = () => runCampaign({
    store, publisher, now: () => Date.parse('2026-12-18T09:00:00-05:00'),
    getCredentials: async () => ({ pageId: EXPECTED_PAGE_ID, token: 'test-only' }),
    generate: async () => { throw new Error('Existing image must be reused'); },
    log: () => {},
  });
  return { store, publisher, calls, run };
}

test('legacy intent without ID stays uncertain without searching or resubmitting', async (t) => {
  const f = fixture(t, { status: 'intent', intentId: 'campaign002_en', intentAt: '2026-12-18T14:00:00Z' });
  await f.run(); await f.run();
  const rec = f.store.read().campaign002_en;
  assert.equal(rec.status, 'uncertain');
  assert.equal(rec.caption, CAPTIONS.en + '  rc2en');
  assert.equal(f.calls.publish.length, 0);
  assert.equal(f.calls.verify.length, 0);
  assert.equal(f.calls.search, 0);
});

test('known legacy ID with intent metadata verifies its original suffixed caption', async (t) => {
  const f = fixture(t, { status: 'uncertain', intentId: 'campaign002_en', intentAt: '2026-12-18T14:00:00Z', postId: 'legacy-en' });
  await f.run();
  assert.equal(f.calls.verify[0].caption, CAPTIONS.en + '  rc2en');
  assert.equal(f.calls.verify[0].postId, 'legacy-en');
  assert.equal(f.calls.publish.length, 0);
  assert.equal(f.store.read().campaign002_en.status, 'published');
});

test('explicit saved caption wins; pre-intent legacy receipts use the base caption', async (t) => {
  const originalCaption = 'Original saved caption  rc2en';
  const explicit = fixture(t, { status: 'uncertain', postId: 'saved-en', intentId: 'campaign002_en', caption: originalCaption });
  await explicit.run();
  assert.equal(explicit.calls.verify[0].caption, originalCaption);
  const old = fixture(t, { status: 'uncertain', postId: 'pre-intent-en' });
  await old.run();
  assert.equal(old.calls.verify[0].caption, CAPTIONS.en);
  assert.equal(explicit.calls.publish.length + old.calls.publish.length, 0);
});

test('new posts save and publish only approved base captions without public markers', async (t) => {
  const f = fixture(t);
  await f.run();
  assert.equal(f.calls.publish.length, 1);
  assert.equal(f.calls.publish[0].caption, CAPTIONS.en);
  assert.equal(f.calls.verify[0].caption, CAPTIONS.en);
  assert.equal(f.store.read().campaign002_en.caption, CAPTIONS.en);
  assert.equal(f.store.read().campaign002_en.status, 'published');
  assert.equal(f.store.read().campaign002_fr.postId, 'kept-fr');
  assert.equal(f.store.read().campaign002_es.postId, 'kept-es');
});

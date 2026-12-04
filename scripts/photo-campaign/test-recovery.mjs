#!/usr/bin/env node
/** Regression tests for interrupted-upload recovery (mock Facebook API, no real posts). */
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCampaign, fullCaption, CAPTIONS } from './runner.mjs';

const PAGE_ID = 'TEST_PAGE';
const TOKEN = 'TEST_TOKEN';
const NOW = Date.parse('2026-12-18T09:00:00-05:00'); // cycle 2 due
const EN = CAPTIONS.en;          // base approved caption (no recovery code)
const EN_FULL = fullCaption(2, 'en'); // caption WITH the unique recovery code

function makeGraph() {
  return {
    uploadCount: 0,
    posts: [],
    searchError: null,
    async upload(pageId, token, imgBuf, filename, caption) {
      this.uploadCount += 1;
      const id = `mock_post_${this.uploadCount}`;
      this.posts.push({ id, message: caption, permalink_url: `https://facebook.com/${id}`, created_time: new Date(NOW).toISOString() });
      return { ok: true, postId: id };
    },
    async readBack(pageId, token, postId) {
      const p = this.posts.find((x) => x.id === postId);
      return p ? { ok: true, id: p.id, permalink_url: p.permalink_url, message: p.message, fromId: pageId } : { ok: false, error: 'not found' };
    },
    async search(pageId, token, caption, sinceMs) {
      if (this.searchError) return { ok: false, error: this.searchError };
      return { ok: true, posts: this.posts.filter((p) => Date.parse(p.created_time) >= sinceMs) };
    },
  };
}

function seed(dir, enEntry) {
  const ledger = { campaign002_fr: { status: 'published' }, campaign002_es: { status: 'published' } };
  if (enEntry) ledger.campaign002_en = enEntry;
  writeFileSync(path.join(dir, 'photo-ledger.json'), JSON.stringify(ledger, null, 2));
  writeFileSync(path.join(dir, 'campaign-002.png'), Buffer.from('fake'));
}
function readLedger(dir) { return JSON.parse(readFileSync(path.join(dir, 'photo-ledger.json'), 'utf8')); }

async function runCase({ enEntry, preUploads = 0, unrelated = 0, searchError = null }) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'resumora-photo-'));
  const graph = makeGraph();
  graph.searchError = searchError;
  // Simulate the runner's own prior uploads (these use the FULL caption with the code).
  for (let i = 0; i < preUploads; i++) await graph.upload(PAGE_ID, TOKEN, Buffer.from('x'), 'campaign-002.png', EN_FULL);
  // Simulate unrelated posts that only reuse the base ad text (no recovery code).
  for (let i = 0; i < unrelated; i++) graph.posts.push({
    id: `unrelated_${i}`, message: EN, permalink_url: `https://facebook.com/unrelated_${i}`, created_time: new Date(NOW).toISOString(),
  });
  seed(dir, enEntry);
  await runCampaign({
    graph, now: () => NOW, dryRun: false,
    generate: async (p) => writeFileSync(p, Buffer.from('fake')),
    campaignDir: dir, token: TOKEN, pageId: PAGE_ID, log: () => {},
  });
  return { ledger: readLedger(dir), graph, dir };
}

let failures = 0;
function check(label, got, want) {
  const ok = got === want;
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}

const INTENT = { status: 'intent', intentId: 'campaign002_en', pageId: PAGE_ID, intentAt: new Date(NOW).toISOString() };

// T1 — crash after upload: restart recovers the original post, no re-upload.
{
  const { ledger, graph } = await runCase({ enEntry: INTENT, preUploads: 1 });
  check('T1 recovered EN → published', ledger.campaign002_en?.status, 'published');
  check('T1 recovered original post id', ledger.campaign002_en?.postId, 'mock_post_1');
  check('T1 exactly one upload (no re-upload)', graph.uploadCount, 1);
}

// T2 — delayed visibility (0 matches) → uncertain, no upload.
{
  const { ledger, graph } = await runCase({ enEntry: INTENT, preUploads: 0 });
  check('T2 EN → uncertain', ledger.campaign002_en?.status, 'uncertain');
  check('T2 reason not_found_yet', ledger.campaign002_en?.reason, 'not_found_yet');
  check('T2 no upload sent', graph.uploadCount, 0);
}

// T3 — ambiguous (2 matches) → uncertain, no upload.
{
  const { ledger, graph } = await runCase({ enEntry: { ...INTENT, status: 'uncertain', postId: 'mock_post_1' }, preUploads: 2 });
  check('T3 EN → uncertain', ledger.campaign002_en?.status, 'uncertain');
  check('T3 reason ambiguous', ledger.campaign002_en?.reason, 'ambiguous');
  check('T3 no NEW upload (2 pre-existing only)', graph.uploadCount, 2);
}

// T4 — search unavailable → uncertain, no upload.
{
  const { ledger, graph } = await runCase({ enEntry: INTENT, preUploads: 0, searchError: 'network down' });
  check('T4 EN → uncertain', ledger.campaign002_en?.status, 'uncertain');
  check('T4 reason search_unavailable', ledger.campaign002_en?.reason, 'search_unavailable');
  check('T4 no upload sent', graph.uploadCount, 0);
}

// T5 — clean first upload (no prior record) still publishes.
{
  const { ledger, graph } = await runCase({ enEntry: null, preUploads: 0 });
  check('T5 EN → published', ledger.campaign002_en?.status, 'published');
  check('T5 one upload sent', graph.uploadCount, 1);
}

// T6 (NEW) — original photo missing from read-back, but an UNRELATED post reuses the
// same base ad text within the recovery window. Must stay uncertain + zero uploads.
{
  const { ledger, graph } = await runCase({ enEntry: INTENT, preUploads: 0, unrelated: 1 });
  check('T6 EN → uncertain (not falsely matched)', ledger.campaign002_en?.status, 'uncertain');
  check('T6 reason not_found_yet', ledger.campaign002_en?.reason, 'not_found_yet');
  check('T6 zero uploads (no repost of the unrelated post)', graph.uploadCount, 0);
}

console.log(`\n${failures === 0 ? 'ALL RECOVERY TESTS PASSED' : `${failures} RECOVERY TEST(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);

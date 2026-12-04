#!/usr/bin/env node
/** Unit tests for the schedule + resume/reconcile logic (no generation, no posts). */
const ANCHOR_MS = Date.parse('2026-12-04T09:00:00-05:00');
const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000;
function dueCycleFor(nowMs) { return Math.floor((nowMs - ANCHOR_MS) / TWO_WEEKS) + 1; }
function cycleKey(c, l) { return `campaign${String(c).padStart(3, '0')}_${l}`; }
function isPublished(ledger, c, l) { return ledger[cycleKey(c, l)]?.status === 'published'; }
function allPublished(ledger, c) { return ['en', 'fr', 'es'].every((l) => isPublished(ledger, c, l)); }
function activeCycle(ledger, due) { for (let c = due; c >= 2; c--) if (!allPublished(ledger, c)) return c; return 0; }

let fail = 0;
function check(label, got, want) {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: got ${got}, want ${want}`);
}

console.log('=== 1. Anchor-based 14-day schedule ===');
check('dueCycleFor(2026-12-04 09:00)', dueCycleFor(Date.parse('2026-12-04T09:00:00-05:00')), 1);
check('dueCycleFor(2026-12-18 09:00)', dueCycleFor(Date.parse('2026-12-18T09:00:00-05:00')), 2);
check('dueCycleFor(2027-01-01 09:00)', dueCycleFor(Date.parse('2027-01-01T09:00:00-05:00')), 3);
check('dueCycleFor(2027-01-15 09:00)', dueCycleFor(Date.parse('2027-01-15T09:00:00-05:00')), 4);
check('dueCycleFor(2026-12-17 09:00, day before)', dueCycleFor(Date.parse('2026-12-17T09:00:00-05:00')), 1);
check('dueCycleFor(2026-12-18 08:59, just before)', dueCycleFor(Date.parse('2026-12-18T08:59:00-05:00')), 1);

console.log('\n=== 2. Resume / skip logic ===');
const partial2 = { campaign002_en: { status: 'published' } };
check('activeCycle(partial cycle2, due=2) → resume 2', activeCycle(partial2, 2), 2);
const complete2 = {
  campaign002_en: { status: 'published' },
  campaign002_fr: { status: 'published' },
  campaign002_es: { status: 'published' },
};
check('activeCycle(complete cycle2, due=2) → nothing', activeCycle(complete2, 2), 0);
check('activeCycle(complete cycle2, due=3) → start 3', activeCycle(complete2, 3), 3);

console.log('\n=== 3. No catch-up burst (missed cycles) ===');
// laptop off for 3 cycles; due=5. Only cycle 5 should be worked, not 2,3,4,5.
const empty = {};
check('activeCycle(empty, due=5) → highest due only', activeCycle(empty, 5), 5);

console.log(`\n${fail === 0 ? 'ALL TESTS PASSED' : `${fail} TEST(S) FAILED`}`);
process.exit(fail === 0 ? 0 : 1);

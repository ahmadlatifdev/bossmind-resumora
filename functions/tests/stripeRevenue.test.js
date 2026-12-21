'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchEligibleMonthNetUsd } = require('../lib/stripeRevenue');

function jsonResponse(obj, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => obj };
}

test('Stripe pagination uses starting_after cursor, deduplicates IDs, and refunds/disputes reduce net', async () => {
  const day = Date.parse('2026-12-10T00:00:00Z') / 1000;
  const pages = [
    {
      data: [
        { id: 'tx1', currency: 'usd', created: day, type: 'payment', amount: 4900, fee: 170 },
        { id: 'tx2', currency: 'usd', created: day, type: 'refund', amount: -1700, fee: 0 },
      ],
      has_more: true,
    },
    {
      data: [
        { id: 'tx2', currency: 'usd', created: day, type: 'refund', amount: -1700, fee: 0 }, // duplicate
        { id: 'tx3', currency: 'usd', created: day, type: 'dispute', amount: -500, fee: 0 },
        { id: 'tx4', currency: 'usd', created: day, type: 'charge', amount: 2320, fee: 90 },
      ],
      has_more: false,
    },
  ];
  const seenCursors = [];
  const res = await fetchEligibleMonthNetUsd({
    stripeKey: 'sk_test_fake',
    monthKey: '2026-12',
    endSec: day + 86400,
    fetchImpl: async (url) => {
      const p = new URL(url).searchParams;
      seenCursors.push(p.get('starting_after'));
      return jsonResponse(pages[seenCursors.length - 1]);
    },
  });
  assert.deepEqual(seenCursors, [null, 'tx2']);
  assert.equal(res.complete, true);
  assert.equal(res.transactionCount, 4);
  assert.equal(res.grossUsd, 72.2);
  assert.equal(res.feesUsd, 2.6);
  assert.equal(res.refundsUsd, 17);
  assert.equal(res.disputesUsd, 5);
  assert.equal(res.netUsd, 47.6);
});

test('Stripe pagination fails closed on incomplete response, currency mismatch, and empty has_more', async () => {
  await assert.rejects(
    fetchEligibleMonthNetUsd({
      stripeKey: 'sk_test_fake',
      monthKey: '2026-12',
      endSec: Date.parse('2026-12-20T00:00:00Z') / 1000,
      fetchImpl: async () => jsonResponse({ data: [] }),
    }),
    /Incomplete Stripe balance transaction response/
  );
  await assert.rejects(
    fetchEligibleMonthNetUsd({
      stripeKey: 'sk_test_fake',
      monthKey: '2026-12',
      endSec: Date.parse('2026-12-20T00:00:00Z') / 1000,
      fetchImpl: async () =>
        jsonResponse({
          data: [{ id: 'tx1', currency: 'eur', created: 1, type: 'charge', amount: 100, fee: 0 }],
          has_more: false,
        }),
    }),
    /currency mismatch/
  );
  await assert.rejects(
    fetchEligibleMonthNetUsd({
      stripeKey: 'sk_test_fake',
      monthKey: '2026-12',
      endSec: Date.parse('2026-12-20T00:00:00Z') / 1000,
      fetchImpl: async () => jsonResponse({ data: [], has_more: true }),
    }),
    /empty page with has_more=true/
  );
});

/**
 * Complete, duplicate-safe Stripe balance transaction pagination for the
 * Google Ads finance engine. Uses `starting_after` cursor (never timestamp
 * offsets) and deduplicates transit IDs. Fails closed on incomplete pages or
 * non-USD transactions instead of silently returning partial/zero revenue.
 */
'use strict';

const { computeNetEarnings } = require('./adsGuardrail');

const STRIPE_VERSION = '2024-11-20.acacia';

/**
 * @param {{
 *   stripeKey: string,
 *   monthKey: string,
 *   endSec: number,
 *   fetchImpl?: typeof fetch,
 *   maxPages?: number,
 * }} opts
 */
async function fetchEligibleMonthNetUsd({
  stripeKey,
  monthKey,
  endSec,
  fetchImpl = fetch,
  maxPages = 100,
}) {
  if (!stripeKey) throw new Error('Missing Stripe key');
  if (!/^\d{4}-\d{2}$/.test(String(monthKey || ''))) throw new Error('Invalid monthKey');
  const monthGte = Math.floor(
    Date.UTC(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)) - 1, 1) / 1000
  );
  if (!Number.isFinite(endSec) || endSec < monthGte) throw new Error('Invalid endSec');

  const seen = new Set();
  const totals = {
    grossUsd: 0,
    feesUsd: 0,
    refundsUsd: 0,
    disputesUsd: 0,
    taxUsd: 0,
  };
  let cursor = '';
  let pages = 0;
  let complete = false;
  let count = 0;

  while (pages < maxPages) {
    pages += 1;
    const params = new URLSearchParams({
      'created[gte]': String(monthGte),
      'created[lte]': String(endSec),
      limit: '100',
    });
    if (cursor) params.set('starting_after', cursor);
    const res = await fetchImpl(`https://api.stripe.com/v1/balance_transactions?${params}`, {
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Stripe-Version': STRIPE_VERSION,
      },
    });
    if (!res || typeof res.ok !== 'boolean' || !res.ok) {
      throw new Error(
        `Stripe balance transactions unavailable (${res ? res.status : 'no response'})`
      );
    }
    const page = await res.json();
    if (!page || !Array.isArray(page.data) || typeof page.has_more !== 'boolean') {
      throw new Error('Incomplete Stripe balance transaction response');
    }
    if (page.data.length === 0 && page.has_more) {
      throw new Error('Stripe pagination returned empty page with has_more=true');
    }
    for (const tx of page.data) {
      if (!tx || typeof tx.id !== 'string' || !tx.id) {
        throw new Error('Stripe transaction missing id');
      }
      if (seen.has(tx.id)) continue; // duplicate page/transaction guard
      seen.add(tx.id);
      if (!Number.isSafeInteger(tx.amount) || !Number.isSafeInteger(tx.fee)) {
        throw new Error('Stripe transaction amount/fee invalid');
      }
      if (String(tx.currency || '').toLowerCase() !== 'usd') {
        throw new Error('Stripe balance transaction currency mismatch (expected usd)');
      }
      const amt = tx.amount / 100;
      const fee = tx.fee / 100;
      const type = String(tx.type || '');
      if (type === 'charge' || type === 'payment') {
        totals.grossUsd += amt;
        totals.feesUsd += fee;
      } else if (['refund', 'payment_refund', 'payment_reversal'].includes(type)) {
        totals.refundsUsd += Math.abs(amt);
      } else if (type === 'dispute' || (type === 'adjustment' && tx.amount < 0)) {
        totals.disputesUsd += Math.abs(amt);
      } else if (type === 'stripe_fee' || type === 'stripe_fx_fee') {
        totals.feesUsd += Math.abs(amt);
      } else if (type === 'payout' || type === 'payout_failure') {
        // Payouts are cash movement, not revenue/expense.
      }
      count += 1;
    }
    if (!page.has_more) {
      complete = true;
      break;
    }
    const nextCursor = page.data.length ? page.data[page.data.length - 1].id : '';
    if (!nextCursor || nextCursor === cursor) {
      throw new Error('Invalid Stripe pagination cursor');
    }
    cursor = nextCursor;
  }

  if (!complete) throw new Error('Stripe pagination exceeded maxPages (incomplete revenue)');
  const net = computeNetEarnings(totals);
  return {
    ...net,
    transactionCount: count,
    pages,
    complete: true,
  };
}

module.exports = { fetchEligibleMonthNetUsd, STRIPE_VERSION };

'use strict';

const { createHash } = require('node:crypto');
const META = Object.freeze(['facebook', 'instagram', 'whatsapp']);
const PLATFORMS = Object.freeze(['google', ...META, 'linkedin', 'tiktok']);
const REGIONS = ['canada', 'franceSpain'];
const MAX_AGE_MS = 60 * 60 * 1000;
const dayMs = 86400000;
const usd = (c) => c / 100;
const bucket = (key) => (META.includes(key) ? 'meta' : key);

function money(value) {
  const n = Math.round(value * 100);
  if (
    typeof value !== 'number' ||
    value < 0 ||
    !Number.isSafeInteger(n) ||
    Math.abs(n - value * 100) > 1e-6
  )
    throw new RangeError('Expected nonnegative USD with at most two decimal places');
  return n;
}

function fields(value, allowed) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw new RangeError('Unknown report field');
}

function dayOffset(day, n) {
  if (
    typeof day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    throw new RangeError('Invalid date');
  return new Date(Date.parse(day) + n * dayMs).toISOString().slice(0, 10);
}

function additionalChannels(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 20)
    throw new RangeError('Invalid additional channels');
  let total = 0;
  for (const [key, config] of Object.entries(value)) {
    fields(config, ['share', 'minimumUsd']);
    if (
      !/^[a-z][a-z0-9_]{1,31}$/.test(key) ||
      [...PLATFORMS, 'meta', 'unassigned', 'constructor', 'prototype'].includes(key) ||
      !Number.isFinite(config.share) ||
      config.share <= 0 ||
      config.share > 1 ||
      !Number.isSafeInteger(config.minimumUsd) ||
      config.minimumUsd < 1
    )
      throw new RangeError('Invalid channel settings');
    total += config.share;
  }
  if (total > 1) throw new RangeError('Combined weights exceed 100%');
  return value;
}

function platformKeys(settings) {
  return [...PLATFORMS, ...Object.keys(additionalChannels(settings.additionalChannels))];
}

function validateMinimums(value, settings) {
  fields(value, platformKeys(settings));
  for (const [key, min] of Object.entries(value)) {
    if (
      !Number.isSafeInteger(min) ||
      min < 1 ||
      min > 1000000 ||
      (key === 'linkedin' && min < 10) ||
      min < (settings.additionalChannels?.[key]?.minimumUsd ?? 1)
    )
      throw new RangeError('Invalid platform minimum');
  }
  return value;
}

// Only one attribution per balance movement. Never accept platform-reported sales as new money.
function reference(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(id))
    throw new Error('Missing or invalid transaction id');
  return createHash('sha256').update(id).digest('hex');
}

function fresh(instant, day, now) {
  const t = Date.parse(instant);
  return (
    typeof instant === 'string' &&
    Number.isFinite(t) &&
    new Date(t).toISOString().slice(0, 10) === day &&
    t <= now &&
    now - t < MAX_AGE_MS
  );
}

// Complete replacement report. Book each unique charge once at gross cost, even if two
// Meta exports contain the same click-to-WhatsApp charge. No raw IDs are persisted.
function normalizeReport(report, day, settings = {}) {
  const keys = platformKeys(settings);
  fields(report, [
    'date',
    'observedAt',
    'expensesFrom',
    'openingSpendUsd',
    'expenses',
    'taxByDate',
    'metrics',
    'credits',
    'exhausted',
    'attribution',
  ]);
  const week = dayOffset(day, -6),
    month = day.slice(0, 8) + '01';
  if (
    report.date !== day ||
    !fresh(report.observedAt, day, Date.parse(report.observedAt)) ||
    dayOffset(report.expensesFrom, 0) > (week < month ? week : month) ||
    !Array.isArray(report.expenses)
  )
    throw new Error('Incomplete dated advertising report');
  if (report.exhausted !== undefined && typeof report.exhausted !== 'boolean')
    throw new Error('Invalid stop');
  const opening = money(report.openingSpendUsd);
  const ads = new Map();
  for (const item of report.expenses) {
    fields(item, ['id', 'date', 'platform', 'spentUsd', 'outstandingUsd', 'region', 'kind']);
    const id = reference(item.id);
    const date = dayOffset(item.date, 0);
    const platform = item.platform;
    const meta = META.includes(platform);
    const settled = money(item.spentUsd);
    const pending = money(item.outstandingUsd);
    const kind = item.kind ?? 'ad';
    if (
      date < report.expensesFrom ||
      date > day ||
      !keys.includes(platform) ||
      (meta ? !REGIONS.includes(item.region) : item.region !== undefined) ||
      (kind !== 'ad' && !(platform === 'whatsapp' && kind === 'marketing'))
    )
      throw new Error('Invalid expense data');
    const previous = ads.get(id);
    if (previous) {
      if (
        previous.date !== date ||
        previous.settled !== settled ||
        previous.pending !== pending ||
        previous.region !== item.region ||
        previous.kind !== kind ||
        bucket(previous.platform) !== bucket(platform)
      )
        throw new Error('Conflicting duplicate expense');
      if (previous.platform !== platform) {
        if (![previous.platform, platform].includes('whatsapp'))
          throw new Error('Conflicting attribution');
        previous.platform = 'whatsapp';
      }
    } else ads.set(id, { date, platform, settled, pending, kind, region: item.region });
  }
  const costs = Object.fromEntries(
    keys.map((k) => [k, { today: 0, pending: 0, week: 0, marketing: 0 }])
  );
  const regions = { canada: 0, franceSpain: 0 };
  const reserved = { canada: 0, franceSpain: 0 };
  let six = 0,
    mtd = 0,
    prior = opening;
  for (const { date, platform, settled, pending, kind, region } of ads.values()) {
    const p = costs[platform];
    p.pending += pending;
    if (region) reserved[region] += pending;
    if (date >= week) p.week += settled;
    if (date === day) {
      p.today += settled;
      if (kind === 'marketing') p.marketing += settled;
      if (region) regions[region] += settled;
    } else {
      prior += settled;
      if (date >= week) six += settled;
      if (date >= month) mtd += settled;
    }
  }
  const groups = [...new Set(keys.map(bucket))];
  const sumField = (field) =>
    Object.fromEntries(
      groups.map((k) => [
        k,
        usd(keys.filter((p) => bucket(p) === k).reduce((s, p) => s + costs[p][field], 0)),
      ])
    );
  const inDollars = (values) =>
    Object.fromEntries(Object.entries(values).map(([k, c]) => [k, usd(c)]));
  const platformCosts = Object.fromEntries(keys.map((p) => [p, inDollars(costs[p])]));
  const attribution = {};
  if (
    report.attribution != null &&
    (typeof report.attribution !== 'object' || Array.isArray(report.attribution))
  )
    throw new Error('Invalid attribution map');
  for (const [id, platform] of Object.entries(report.attribution ?? {})) {
    if (!keys.includes(platform)) throw new Error('Unknown attribution');
    attribution[reference(id)] = platform;
  }
  if (!report.taxByDate || typeof report.taxByDate !== 'object' || Array.isArray(report.taxByDate))
    throw new Error('Missing tax data');
  for (const [d, tax] of Object.entries(report.taxByDate)) {
    dayOffset(d, 0);
    money(tax);
  }
  fields(report.metrics ?? {}, keys);
  const metrics = Object.fromEntries(groups.map((k) => [k, []]));
  for (const p of keys) {
    const rows = report.metrics?.[p] ?? [];
    if (!Array.isArray(rows) || ((costs[p].today || costs[p].pending) && !rows.length))
      throw new Error('Missing performance');
    let reported = 0;
    for (const row of rows) {
      fields(row, ['plan', 'spendUsd', 'purchases', 'cpa7dUsd', 'roas', 'paused', 'exhausted']);
      if (
        !['basic', 'pro', 'business'].includes(row.plan) ||
        !Number.isSafeInteger(row.purchases) ||
        row.purchases < 0 ||
        ((row.spendUsd > 0 || row.purchases > 0) && !Number.isFinite(row.roas)) ||
        ['paused', 'exhausted'].some((k) => row[k] !== undefined && typeof row[k] !== 'boolean')
      )
        throw new Error('Invalid performance');
      reported += money(row.spendUsd);
      if (row.purchases > 0 || row.cpa7dUsd != null) money(row.cpa7dUsd);
      metrics[bucket(p)].push({ ...row, platform: p });
    }
    if (reported < costs[p].today) throw new Error('Unreconciled group spend');
  }
  fields(report.credits, ['google', 'meta']);
  for (const k of ['google', 'meta']) {
    const credit = report.credits[k];
    fields(credit, ['active', 'eligible', 'usedUsd', 'todayUsd', 'expiresOn', 'verifiedAt']);
    if (typeof credit.active !== 'boolean' || typeof credit.eligible !== 'boolean')
      throw new Error('Unverified offer status');
    const applied = money(credit.todayUsd),
      used = money(credit.usedUsd);
    if (
      applied > used ||
      used > (k === 'google' ? 50000 : 1000) ||
      applied > costs[k === 'google' ? 'google' : 'whatsapp'].today ||
      (applied && (!credit.active || !credit.eligible))
    )
      throw new Error('Invalid credit coverage');
    if (credit.expiresOn != null) dayOffset(credit.expiresOn, 0);
  }
  return {
    reportVersion: 2,
    observedAt: report.observedAt,
    reportVerified: true,
    spendByChannel: sumField('today'),
    committedByChannel: sumField('pending'),
    platformCosts,
    priorLifetimeSpendUsd: usd(prior),
    priorSixSpendUsd: usd(six),
    priorMonthSpendUsd: usd(mtd),
    metaSpendByRegion: inDollars(regions),
    metaCommittedByRegion: inDollars(reserved),
    metrics,
    exhausted: report.exhausted === true,
    credits: report.credits,
    attribution,
    taxByDate: report.taxByDate,
  };
}

// A single read-only earnings source serves the CLI and automatic refresh. Keep even
// unattributed orders in the pool. A duplicate with different financial facts is unsafe.
async function loadEarnings(day, taxByDate, list, attribution = {}, keys = PLATFORMS) {
  const start = [day.slice(0, 8) + '01', dayOffset(day, -29)].sort()[0],
    week = dayOffset(day, -6);
  const totals = {};
  for (let d = start; d <= day; d = dayOffset(d, 1)) {
    totals[d] = {
      grossUsd: 0,
      feesUsd: 0,
      refundsUsd: 0,
      disputesUsd: 0,
      taxUsd: money(taxByDate[d] ?? 0),
    };
  }
  const attributed = Object.fromEntries(
    [...keys, 'unassigned'].map((k) => [k, { gross: 0, net: 0, purchases: 0, weeklyPurchases: 0 }])
  );
  const bounds = { gte: Date.parse(start) / 1000, lt: Date.parse(dayOffset(day, 1)) / 1000 };
  const seen = new Map(),
    cursors = new Set();
  let cursor;
  do {
    const page = await list({
      created: bounds,
      limit: 100,
      ...(cursor ? { starting_after: cursor } : {}),
    });
    if (!Array.isArray(page.data) || typeof page.has_more !== 'boolean')
      throw new Error('Incomplete financial report');
    for (const tx of page.data) {
      const id = reference(tx.id);
      const signature = JSON.stringify([tx.created, tx.type, tx.amount, tx.fee, tx.currency]);
      if (seen.has(id)) {
        if (seen.get(id) !== signature) throw new Error('Conflicting balance entry');
        continue;
      }
      seen.set(id, signature);
      const date = new Date(tx.created * 1000).toISOString().slice(0, 10);
      const t = totals[date];
      if (
        !t ||
        !Number.isSafeInteger(tx.amount) ||
        !Number.isSafeInteger(tx.fee) ||
        tx.currency !== 'usd'
      )
        throw new Error('Expected dated USD amounts');
      const p = attributed[attribution[id] ?? 'unassigned'];
      if (!p) throw new Error('Unknown platform');
      let delta = 0;
      if (['charge', 'payment'].includes(tx.type)) {
        t.grossUsd += tx.amount;
        delta = tx.amount;
        if (date === day) {
          p.gross += delta;
          p.purchases++;
        }
        if (date >= week) p.weeklyPurchases++;
      } else if (['refund', 'payment_refund', 'payment_reversal'].includes(tx.type)) {
        delta = -Math.abs(tx.amount);
        t.refundsUsd -= delta;
      } else if (tx.type === 'dispute' || (tx.type === 'adjustment' && tx.amount < 0)) {
        delta = -Math.abs(tx.amount);
        t.disputesUsd -= delta;
      } else if (['stripe_fee', 'stripe_fx_fee'].includes(tx.type)) {
        delta = -Math.abs(tx.amount);
        t.feesUsd -= delta;
      } else continue;
      t.feesUsd += tx.fee;
      if (date === day) p.net += delta - tx.fee;
    }
    cursor = page.has_more ? page.data.at(-1)?.id : null;
    if (page.has_more && (!cursor || cursors.has(cursor)))
      throw new Error('Invalid financial cursor');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  const netByDate = {};
  for (const [d, t] of Object.entries(totals)) {
    netByDate[d] = usd(t.grossUsd - t.feesUsd - t.refundsUsd - t.disputesUsd - t.taxUsd);
  }
  const today = totals[day];
  // Allocate the reported tax by today's gross mix, conserving every cent.
  let taxLeft = today.taxUsd;
  let grossLeft = today.grossUsd;
  for (const p of Object.values(attributed)) {
    const tax = grossLeft ? Math.round((taxLeft * p.gross) / grossLeft) : 0;
    grossLeft -= p.gross;
    taxLeft -= tax;
    p.net = usd(p.net - tax);
    p.gross = usd(p.gross);
  }
  if (taxLeft)
    attributed.unassigned.net = usd(Math.round(attributed.unassigned.net * 100) - taxLeft);
  const amounts = Object.fromEntries(Object.entries(today).map(([k, c]) => [k, usd(c)]));
  return { ...amounts, netByDate, netUsd: netByDate[day], attributed };
}

// One-way history marker survives a calendar rollover and a same-day refund.
function creditRegression(previous, next) {
  return ['google', 'meta'].some((k) => {
    const old = previous?.[k],
      cur = next?.[k];
    return old && (!cur || old.usedUsd > cur.usedUsd || (old.active && !cur.active));
  });
}
module.exports = {
  creditRegression,
  META,
  PLATFORMS,
  MAX_AGE_MS,
  bucket,
  additionalChannels,
  platformKeys,
  validateMinimums,
  normalizeReport,
  loadEarnings,
  fresh,
  dayOffset,
  money,
};

#!/usr/bin/env node
// USD observations only. --apply writes a budget snapshot, never a provider action.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import guardrail from '../functions/lib/adsGuardrail.js';

const { budgetStatus, CHANNELS, checkDate, dayOffset, computeNetEarnings } = guardrail;
const PROJECT = 'resumora-live';
const DOCUMENTS =
  'https://firestore.googleapis.com/v1/projects/' +
  PROJECT +
  '/databases/(default)/documents/ads_guardrails';

async function request(url, options, missingOk = false) {
  const result = await fetch(url, options);
  if (missingOk && result.status === 404) return null;
  if (!result.ok) throw new Error('Remote request failed');
  return result.json();
}

function firestoreValue(v) {
  if ('mapValue' in v) return decodeFields(v.mapValue.fields ?? {});
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(firestoreValue);
  if ('integerValue' in v || 'doubleValue' in v) return Number(v.integerValue ?? v.doubleValue);
  return v.booleanValue ?? v.stringValue ?? v.timestampValue ?? null;
}

function decodeFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, firestoreValue(v)]));
}

function encode(value) {
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  if (value === null) return { nullValue: null };
  if (typeof value === 'object') {
    const fields = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]));
    return { mapValue: { fields } };
  }
  if (typeof value === 'boolean') return { booleanValue: value };
  if (Number.isFinite(value)) return { doubleValue: value };
  if (typeof value === 'string') return { stringValue: value };
  throw new Error('Invalid snapshot value');
}

// Query actual UTC dates, including the full current month and bootstrap window.
// Totals stay in cents until the final conversion. Do not mix settlement currencies.
export async function loadEarnings(day, taxByDate, list) {
  const start = [day.slice(0, 8) + '01', dayOffset(day, -29)].sort()[0];
  const totals = {};
  for (let d = start; d <= day; d = dayOffset(d, 1)) {
    totals[d] = { grossUsd: 0, feesUsd: 0, refundsUsd: 0, disputesUsd: 0 };
  }
  const params = new URLSearchParams({
    'created[gte]': String(Date.parse(start) / 1000),
    'created[lt]': String(Date.parse(dayOffset(day, 1)) / 1000),
    limit: '100',
  });
  let more;
  do {
    const page = await list(params);
    if (!Array.isArray(page.data) || typeof page.has_more !== 'boolean') {
      throw new Error('Incomplete earnings response');
    }
    for (const tx of page.data) {
      const t = totals[new Date(tx.created * 1000).toISOString().slice(0, 10)];
      if (
        !t ||
        !Number.isSafeInteger(tx.amount) ||
        !Number.isSafeInteger(tx.fee) ||
        tx.currency !== 'usd'
      ) {
        throw new Error('Expected USD balance transactions in the requested period');
      }
      if (tx.type === 'charge' || tx.type === 'payment') t.grossUsd += tx.amount;
      else if (['refund', 'payment_refund', 'payment_reversal'].includes(tx.type))
        t.refundsUsd += Math.abs(tx.amount);
      else if (tx.type === 'dispute' || (tx.type === 'adjustment' && tx.amount < 0)) {
        t.disputesUsd += Math.abs(tx.amount);
      } else if (tx.type === 'stripe_fee' || tx.type === 'stripe_fx_fee') {
        t.feesUsd += Math.abs(tx.amount);
      } else continue;
      t.feesUsd += tx.fee;
    }
    more = page.has_more;
    if (more) {
      const cursor = page.data.at(-1)?.id;
      if (!cursor || cursor === params.get('starting_after'))
        throw new Error('Invalid transaction cursor');
      params.set('starting_after', cursor);
    }
  } while (more);

  const netByDate = {};
  let current;
  for (const [date, row] of Object.entries(totals)) {
    const usd = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v / 100]));
    current = computeNetEarnings({ ...usd, taxUsd: taxByDate[date] ?? 0 });
    netByDate[date] = current.netUsd;
  }
  return { ...current, netByDate };
}

function fields(value, allowed) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !allowed.includes(k))
  )
    throw new Error('Invalid report fields');
}

function amount(value) {
  if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(Math.round(value * 100))) {
    throw new Error('Invalid USD value');
  }
}

// The report is a complete replacement for this day's manual inputs, not an increment.
export function validateReport(report, day) {
  fields(report, [
    'date',
    'spendByChannel',
    'priorSixSpendUsd',
    'priorMonthSpendUsd',
    'taxByDate',
    'metrics',
    'credits',
    'exhausted',
    'metaSpendByRegion',
  ]);
  if (report.date !== day) throw new Error('Report date mismatch');
  fields(report.spendByChannel, CHANNELS);
  CHANNELS.forEach((k) => amount(report.spendByChannel[k]));
  if (report.spendByChannel.meta > 0 || report.metaSpendByRegion !== undefined) {
    fields(report.metaSpendByRegion, ['canada', 'franceSpain']);
    amount(report.metaSpendByRegion.canada);
    amount(report.metaSpendByRegion.franceSpain);
    const { canada, franceSpain } = report.metaSpendByRegion;
    if (
      Math.round(canada * 100) + Math.round(franceSpain * 100) !==
      Math.round(report.spendByChannel.meta * 100)
    ) {
      throw new Error('Regional Meta totals differ');
    }
  }
  amount(report.priorSixSpendUsd);
  amount(report.priorMonthSpendUsd);
  if (
    typeof report.taxByDate !== 'object' ||
    !report.taxByDate ||
    Array.isArray(report.taxByDate)
  ) {
    throw new Error('Expected taxByDate');
  }
  for (const [date, tax] of Object.entries(report.taxByDate)) {
    checkDate(date);
    amount(tax);
  }
  if (report.exhausted !== undefined && typeof report.exhausted !== 'boolean')
    throw new Error('Invalid pause state');
  fields(report.metrics ?? {}, CHANNELS);
  for (const channel of CHANNELS) {
    const group = report.metrics?.[channel] ?? [];
    const entries = Array.isArray(group) ? group : [group];
    if (report.spendByChannel[channel] && entries.length === 0)
      throw new Error('Missing paid channel metrics');
    for (const m of entries) {
      fields(m, ['plan', 'spendUsd', 'purchases', 'cpa7dUsd', 'roas', 'paused', 'exhausted']);
      if (!Object.hasOwn(guardrail.PRICES, m.plan)) throw new Error('Unknown LAUNCH20 plan');
      amount(m.spendUsd);
      if (!Number.isSafeInteger(m.purchases) || m.purchases < 0)
        throw new Error('Invalid purchase count');
      if (m.purchases > 0) amount(m.cpa7dUsd);
      if (m.spendUsd > 0 && !Number.isFinite(m.roas)) throw new Error('Missing ROAS');
      guardrail.computeKillRules(m);
      for (const k of ['paused', 'exhausted']) {
        if (m[k] !== undefined && typeof m[k] !== 'boolean') throw new Error('Invalid metric flag');
      }
    }
  }
  fields(report.credits ?? {}, ['google', 'meta']);
  for (const credit of Object.values(report.credits ?? {})) {
    fields(credit, ['active', 'usedUsd', 'todayUsd', 'expiresOn']);
    if (typeof credit.active !== 'boolean') throw new Error('Invalid credit state');
    amount(credit.usedUsd);
    amount(credit.todayUsd);
    if (credit.expiresOn != null) checkDate(credit.expiresOn);
  }
  return report;
}

export async function main(argv, read = readFileSync) {
  const flag = (key) => {
    const idx = argv.indexOf(key);
    if (idx < 0) return undefined;
    if (!argv[idx + 1] || argv[idx + 1].startsWith('--')) throw new Error('Missing argument');
    return argv[idx + 1];
  };
  const today = new Date().toISOString().slice(0, 10);
  const day = checkDate(flag('--date') ?? today);
  if (day > today) throw new Error('Future date');
  const filename = flag('--report');
  const report = filename ? validateReport(JSON.parse(read(filename, 'utf8')), day) : null;
  const token = read(join(process.env.TEMP || '/tmp', 'gtok.txt'), 'utf8').trim();
  const headers = { Authorization: 'Bearer ' + token };
  const [settingsDoc, secretDoc, existing] = await Promise.all([
    request(DOCUMENTS + '/settings', { headers }, true),
    request(
      'https://secretmanager.googleapis.com/v1/projects/' +
        PROJECT +
        '/secrets/STRIPE_SECRET_KEY/versions/latest:access',
      { headers }
    ),
    request(DOCUMENTS + '/' + day, { headers }, true),
  ]);
  const settings = decodeFields(settingsDoc?.fields ?? {});
  const key = Buffer.from(secretDoc.payload.data, 'base64').toString('utf8').trim();
  const earnings = await loadEarnings(day, report?.taxByDate ?? {}, (params) =>
    request('https://api.stripe.com/v1/balance_transactions?' + params, {
      headers: { Authorization: 'Bearer ' + key, 'Stripe-Version': '2024-11-20.acacia' },
    })
  );
  const previous = decodeFields(existing?.fields ?? {});
  const row = {
    date: day,
    ...earnings,
    net_usd: earnings.netUsd,
    reportVerified: Boolean(report),
    positiveNetSeen: previous.positiveNetSeen === true,
    spendByChannel: report?.spendByChannel ?? {},
    priorSixSpendUsd: report?.priorSixSpendUsd ?? 0,
    metaSpendByRegion: report?.metaSpendByRegion ?? null,
    priorMonthSpendUsd: report?.priorMonthSpendUsd ?? 0,
    credits: report?.credits ?? {},
    metrics: report?.metrics ?? {},
    exhausted: report?.exhausted ?? false,
  };
  const guard = budgetStatus(settings, [row], day);
  console.log(JSON.stringify({ ...guard, dryRun: !argv.includes('--apply') }, null, 2));
  if (!argv.includes('--apply')) return;
  if (!report && previous.reportVerified)
    throw new Error('Cannot replace verified inputs with an empty report');
  const doc = {
    ...guard,
    ...row,
    positiveNetSeen: guard.positiveNetSeen,
    creditStatus: guard.credits,
    computed_at: new Date().toISOString(),
    source: 'stripe_balance_transactions',
  };
  const params = new URLSearchParams();
  for (const name of Object.keys(doc)) params.append('updateMask.fieldPaths', name);
  if (existing) params.set('currentDocument.updateTime', existing.updateTime);
  else params.set('currentDocument.exists', 'false');
  await request(DOCUMENTS + '/' + day + '?' + params, {
    method: 'PATCH',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(encode(doc).mapValue),
  });
  console.log('Saved ads_guardrails/' + day + '. No ad platform was changed.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(() => {
    console.error(
      'Budget computation failed. Check date, report, access and USD inputs. Keep ads paused.'
    );
    process.exitCode = 1;
  });
}

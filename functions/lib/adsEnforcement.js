'use strict';

const { loadEarnings, creditRegression, fresh, money } = require('./adsFunding');
const { budgetStatus, validateSplit } = require('./adsGuardrail');
const {
  additionalChannels,
  validateMinimums,
  normalizeReport,
  platformKeys,
} = require('./adsFunding');

// Server-only allowlist. Organic publishing credentials do not grant advertising rights.
// Each adapter must apply a monotonic reduction across the entire platform account.
const ADAPTERS = Object.freeze({});

function planEnforcement(decision, adapters = ADAPTERS) {
  return Object.fromEntries(
    Object.entries(decision.platforms).map(([p, platform]) => {
      const adapter = adapters[p];
      const connected =
        adapter?.authorized === true &&
        typeof adapter.pauseAll === 'function' &&
        typeof adapter.reduceTo === 'function';
      const stop = decision.paused || !platform.availableUsd;
      return [
        p,
        {
          mode: connected ? 'automatic' : 'manual',
          action: stop ? 'pause' : 'reduce_only',
          remainingUsd: stop ? 0 : platform.availableUsd,
        },
      ];
    })
  );
}

async function enforce(decision, adapters = ADAPTERS) {
  const actions = planEnforcement(decision, adapters);
  await Promise.all(
    Object.entries(actions).map(async ([key, item]) => {
      if (item.mode !== 'automatic') return;
      try {
        if (item.action === 'pause') await adapters[key].pauseAll();
        else await adapters[key].reduceTo(item.remainingUsd);
        item.result = 'applied';
      } catch {
        item.result = 'manual_review';
        if (item.action !== 'pause') {
          try {
            await adapters[key].pauseAll();
            item.result = 'paused_after_error';
          } catch {
            /* manual review */
          }
        }
      }
    })
  );
  return actions;
}

function decisionFor(settings, history, row, day, now = Date.now()) {
  // Outstanding amounts may settle or be released. Billed gross cost cannot disappear.
  const spent = Object.values(row.spendByChannel ?? {}).reduce((n, amount) => n + money(amount), 0);
  const spendMismatch =
    spent + money(row.priorLifetimeSpendUsd ?? 0) < money(history.lifetimeSpendUsd ?? 0) ||
    (history.spendDate === day && spent < money(history.todaySpendUsd ?? 0));
  const input = {
    ...row,
    spendMismatch,
    creditMismatch: row.creditMismatch === true || creditRegression(history.credits, row.credits),
  };
  const result = budgetStatus(
    { ...settings, positiveNetSeen: history.positiveNetSeen === true },
    [input],
    day,
    now
  );
  return { ...result, enforcement: planEnforcement(result) };
}

function historyUpdate(previous, decision, row) {
  const history = {
    positiveNetSeen: decision.positiveNetSeen || previous.positiveNetSeen === true,
    lifetimeSpendUsd: Math.max(previous.lifetimeSpendUsd ?? 0, decision.lifetimeSpendUsd),
    spendDate: decision.date,
    todaySpendUsd: Math.max(
      previous.spendDate === decision.date ? (previous.todaySpendUsd ?? 0) : 0,
      decision.todaySpendUsd
    ),
  };
  if (!row.creditMismatch && row.credits) history.credits = row.credits;
  else if (previous.credits) history.credits = previous.credits;
  return history;
}

async function readDecision(db, now = new Date()) {
  const day = now.toISOString().slice(0, 10),
    collection = db.collection('ads_guardrails');
  const [settingsDoc, historyDoc, rowDoc] = await db.getAll(
    collection.doc('settings'),
    collection.doc('history'),
    collection.doc(day)
  );
  const settings = settingsDoc.data() ?? {};
  const row = rowDoc.data() ?? { date: day };
  const guard = decisionFor(settings, historyDoc.data() ?? {}, row, day, +now);
  return {
    ...guard,
    hardCeiling: guard.hardCeilingUsd,
    configuredSplit: settings.channelSplit ?? null,
    today: rowDoc.exists
      ? { date: day, netUsd: guard.netUsd, net_usd: guard.netUsd, computed_at: guard.lastRun }
      : null,
    guard,
  };
}

// Never renew the advertising observation timestamp
// merely because the financial feed refreshed. On failure the report fails closed.
async function refreshFunding(db, list, now = new Date(), adapters = ADAPTERS) {
  const day = now.toISOString().slice(0, 10),
    collection = db.collection('ads_guardrails');
  const ref = collection.doc(day),
    historyRef = collection.doc('history'),
    settingsRef = collection.doc('settings');
  const initial = await ref.get();
  const row = initial.data();
  if (!row?.reportVerified || row.reportVersion !== 2 || !fresh(row.observedAt, day, +now)) {
    if (Object.keys(adapters).length) await enforce(await readDecision(db, now), adapters);
    return { status: 'no_current_report' };
  }
  let earnings;
  try {
    earnings = await loadEarnings(
      day,
      row.taxByDate,
      list,
      row.attribution,
      Object.keys(row.platformCosts)
    );
  } catch {
    earnings = null;
  }
  const decision = await db.runTransaction(async (tx) => {
    const [latest, settingsDoc, historyDoc] = await tx.getAll(ref, settingsRef, historyRef);
    const settings = settingsDoc.data() ?? {},
      history = historyDoc.data() ?? {};
    if (!latest.exists || !latest.updateTime.isEqual(initial.updateTime))
      return decisionFor(settings, history, latest.data() ?? { date: day }, day, +now);
    const next = { ...row, ...(earnings ?? {}), refreshFailed: !earnings };
    if (earnings) {
      next.net_usd = earnings.netUsd;
      next.computed_at = now.toISOString();
    }
    next.creditMismatch = creditRegression(history.credits, next.credits);
    const guard = decisionFor(settings, history, next, day, +now);
    const update = { ...next, ...guard, credits: next.credits, creditStatus: guard.credits };
    // Snapshot outputs never override a newer funding decision.
    tx.set(ref, update, { mergeFields: Object.keys(update) });
    tx.set(historyRef, historyUpdate(history, guard, next), { merge: true });
    return guard;
  });
  return {
    status: earnings ? 'refreshed' : 'financial_hold',
    actions: await enforce(decision, adapters),
  };
}

// Authenticated dashboard reads refresh income at most once per 15 minutes.
// No background spending, extra cron or extension of the one-hour reporting window.
async function currentStatus(db, list, now = new Date()) {
  const status = await readDecision(db, now);
  if (
    !fresh(status.observedAt, status.date, +now) ||
    !status.lastRun ||
    +now - Date.parse(status.lastRun) < 900000
  )
    return status;
  await refreshFunding(db, list, now);
  return readDecision(db, now);
}

function conflict() {
  const error = new Error('Use a fresh, complete advertising report.');
  error.statusCode = 409;
  throw error;
}

async function reportDecision(db, raw, apply, list, now = new Date(), adapters = ADAPTERS) {
  const date = now.toISOString().slice(0, 10);
  const collection = db.collection('ads_guardrails');
  const refs = [collection.doc('settings'), collection.doc('history'), collection.doc(date)];
  const original = await db.getAll(...refs);
  const settings = original[0].data() ?? {},
    history = original[1].data() ?? {},
    previous = original[2].data() ?? {};
  let report;
  try {
    report = normalizeReport(raw, date, settings);
  } catch {
    invalid();
  }
  if (
    !fresh(report.observedAt, date, +now) ||
    Date.parse(previous.observedAt) > Date.parse(report.observedAt)
  )
    conflict();
  let earnings;
  try {
    earnings = await loadEarnings(
      date,
      report.taxByDate,
      list,
      report.attribution,
      platformKeys(settings)
    );
  } catch {
    if (!apply) conflict();
    // A failed import cannot leave a previous positive authorization available.
    earnings = null;
  }
  const row = {
    date,
    ...report,
    ...(earnings ?? {}),
    net_usd: earnings?.netUsd ?? null,
    computed_at: now.toISOString(),
    refreshFailed: !earnings,
    positiveNetSeen: previous.positiveNetSeen === true,
    creditMismatch: creditRegression(history.credits, report.credits),
  };
  const decision = decisionFor(settings, history, row, date, +now);
  if (!apply) return decision;
  const snapshot = {
    ...decision,
    ...row,
    positiveNetSeen: decision.positiveNetSeen,
    creditStatus: decision.credits,
  };
  if (!earnings) {
    // Clear computed source fields on financial failure, including legacy values.
    snapshot.netByDate = {};
    snapshot.attributed = {};
    snapshot.netUsd = null;
  }
  await db.runTransaction(async (tx) => {
    const latest = await tx.getAll(...refs);
    if (
      latest.some(
        (doc, i) =>
          doc.exists !== original[i].exists ||
          (doc.exists && !doc.updateTime.isEqual(original[i].updateTime))
      )
    )
      conflict();
    tx.set(refs[2], snapshot, { mergeFields: Object.keys(snapshot) });
    tx.set(refs[1], historyUpdate(history, decision, row), { merge: true });
  });
  return { ...decision, enforcement: await enforce(decision, adapters) };
}

function invalid() {
  const err = new Error('Check the funding mode, limits, platform minimums and startup approval.');
  err.statusCode = 400;
  throw err;
}

function ownerPatch(body, current, history, day) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid();
  const patch = {};
  if (body.fundingMode !== undefined) {
    if (!['net20', 'owner_funded'].includes(body.fundingMode)) invalid();
    patch.fundingMode = body.fundingMode;
  }
  for (const key of ['hardCeilingUsd', 'externalDailyBudgetUsd', 'lifetimeCeilingUsd']) {
    if (body[key] === undefined) continue;
    const amount = body[key];
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1000000) invalid();
    patch[key] = amount;
  }
  for (const key of [
    'paused',
    'linkedinEnabled',
    'tiktokEnabled',
    'tiktokApproved',
    'tiktokProfileLive',
  ]) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== 'boolean') invalid();
    patch[key] = body[key];
  }
  try {
    if (body.channelSplit !== undefined) patch.channelSplit = validateSplit(body.channelSplit);
    if (body.additionalChannels !== undefined)
      patch.additionalChannels = additionalChannels(body.additionalChannels);
    if (body.platformMinimumsUsd !== undefined)
      patch.platformMinimumsUsd = validateMinimums(body.platformMinimumsUsd, {
        ...current,
        ...patch,
      });
  } catch {
    invalid();
  }
  if (!Object.keys(patch).length) invalid();
  if (patch.paused === true && Object.keys(patch).length === 1) return patch;
  const next = { ...current, ...patch };
  if (next.fundingMode === 'owner_funded') {
    if (
      history.positiveNetSeen ||
      !next.lifetimeCeilingUsd ||
      !next.externalDailyBudgetUsd ||
      !next.hardCeilingUsd ||
      !Object.keys(next.platformMinimumsUsd ?? {}).length
    )
      invalid();
    if (!current.ownerFundedSince) patch.ownerFundedSince = day;
    if (
      current.ownerFundedSince &&
      Date.parse(day) - Date.parse(current.ownerFundedSince) >= 30 * 86400000
    )
      invalid();
  }
  return patch;
}

module.exports = {
  currentStatus,
  reportDecision,
  ownerPatch,
  planEnforcement,
  enforce,
  readDecision,
  decisionFor,
  historyUpdate,
  refreshFunding,
};

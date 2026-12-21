'use strict';

// All amounts are USD. Keep cents through aggregation and floor only at allocation.
const HARD_CEILING_USD = 10;
const FUNDING_MODES = Object.freeze(['net20', 'owner_funded']);
const CHANNELS = Object.freeze(['google', 'meta', 'linkedin', 'tiktok']);
const TWO_CHANNEL_SHARES = Object.freeze({ google: 0.6, meta: 0.4 });
const THREE_CHANNEL_SHARES = Object.freeze({ google: 0.4, meta: 0.35, linkedin: 0.25 });
const DEFAULT_SPLIT = Object.freeze({ ...THREE_CHANNEL_SHARES, tiktok: 0 });
const PRICES = Object.freeze({ basic: 23.2, pro: 39.2, business: 63.2 });
const CREDITS = Object.freeze({ google: 500, meta: 10 });
const DAY_MS = 86400000;
const {
  META,
  bucket,
  platformKeys,
  additionalChannels,
  validateMinimums,
  fresh,
  dayOffset,
} = require('./adsFunding');

function cents(value) {
  const n = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(n)) throw new RangeError('Invalid USD amount');
  return n;
}

function nonnegative(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError('Expected a non-negative amount');
  }
  return cents(value);
}

function floorUsd(value) {
  return Number.isSafeInteger(Math.floor(Number(value))) ? Math.max(0, Math.floor(value)) : 0;
}

function percent20(netUsd) {
  return floorUsd(cents(netUsd) / 500);
}

function normalizeFundingMode(mode) {
  return mode === 'owner_funded' ? 'owner_funded' : 'net20';
}

function computeNetEarnings(t = {}) {
  const { grossUsd = 0, feesUsd = 0, refundsUsd = 0, disputesUsd = 0, taxUsd = 0 } = t;
  const net =
    cents(grossUsd) - cents(feesUsd) - cents(refundsUsd) - cents(disputesUsd) - cents(taxUsd);
  return { grossUsd, feesUsd, refundsUsd, disputesUsd, taxUsd, netUsd: net / 100 };
}

function checkDate(day) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    throw new RangeError('Invalid UTC date');
  return day;
}

// Preserve the existing two- and three-way helpers for callers that want the raw split.
function computeChannelSplit(ceiling, googleShare = TWO_CHANNEL_SHARES.google) {
  const total = floorUsd(ceiling);
  const googleEffective = Math.floor(total * Math.min(1, Math.max(0, Number(googleShare) || 0)));
  return {
    googleEffective,
    metaEffective: total - googleEffective,
    linkedinEffective: 0,
    tiktokEffective: 0,
    total,
  };
}

function validateSplit(split) {
  if (!split || typeof split !== 'object' || Array.isArray(split))
    throw new RangeError('Invalid channelSplit');
  const keys = Object.keys(split);
  const onlyTikTok = keys.length === 1 && keys[0] === 'tiktok';
  if (
    (!onlyTikTok && keys.length !== 4) ||
    keys.some(
      (k) => !CHANNELS.includes(k) || !Number.isFinite(split[k]) || split[k] < 0 || split[k] > 1
    ) ||
    (!onlyTikTok && Math.abs(keys.reduce((a, k) => a + split[k], 0) - 1) > 1e-9)
  ) {
    throw new RangeError('Use four fractions summing to 1 or a single tiktok fraction');
  }
  return split;
}

function resolveSplit(input = {}) {
  const linkedinEnabled = input.linkedinEnabled !== false;
  const tiktokEnabled =
    input.tiktokEnabled === true &&
    input.tiktokApproved === true &&
    input.tiktokProfileLive === true;
  const configured = validateSplit(input.channelSplit ?? { tiktok: input.tiktokShare ?? 0.15 });
  const extra = additionalChannels(input.additionalChannels);
  if (!Object.keys(extra).length && !linkedinEnabled && input.tiktokEnabled === false) {
    return { ...TWO_CHANNEL_SHARES, linkedin: 0, tiktok: 0 };
  }
  // A single TikTok weight reduces the other shares proportionally. A closed gate
  // never turns into permission to spend on a different channel.
  const tiktok = tiktokEnabled ? configured.tiktok : 0;
  const shares =
    configured.google === undefined
      ? Object.fromEntries(
          Object.entries(THREE_CHANNEL_SHARES).map(([k, v]) => [k, v * (1 - tiktok)])
        )
      : configured;
  const scale = 1 - Object.values(extra).reduce((n, x) => n + x.share, 0);
  return {
    google: shares.google * scale,
    meta: shares.meta * scale,
    linkedin: linkedinEnabled ? shares.linkedin * scale : 0,
    tiktok: tiktok * scale,
    ...Object.fromEntries(Object.entries(extra).map(([k, c]) => [k, c.share])),
  };
}

// Largest remainders, stable ties in CHANNELS order. Disabled shares stay unused.
function allocate(ceiling, shares) {
  const cap = floorUsd(ceiling);
  const keys = Object.keys(shares);
  const parts = keys.map((channel) => {
    const raw = cap * shares[channel];
    const base = Math.floor(raw);
    return { channel, base, remainder: Math.round((raw - base) * 1e9) };
  });
  const weight = keys.reduce((sum, k) => sum + shares[k], 0);
  const total = Math.min(cap, Math.floor(cap * weight + 1e-8));
  const left = total - parts.reduce((sum, p) => sum + p.base, 0);
  const ordered = parts.slice().sort((a, b) => b.remainder - a.remainder);
  for (const part of ordered.slice(0, left)) part.base++;
  return Object.fromEntries(parts.map((p) => [p.channel, p.base]));
}

function computeThreeChannelSplit(ceiling) {
  const { google, meta, linkedin } = allocate(ceiling, DEFAULT_SPLIT);
  return {
    googleEffective: google,
    metaEffective: meta,
    linkedinEffective: linkedin,
    tiktokEffective: 0,
    total: floorUsd(ceiling),
  };
}

function computeKillRules(m = {}) {
  const reasons = [];
  const spend = nonnegative(m.spendUsd ?? 0) / 100;
  const buys = m.purchases ?? 0;
  const plan = String(m.plan ?? 'pro').toLowerCase();
  const price = m.planPriceUsd ?? PRICES[plan];
  const cpa = m.cpa7dUsd ?? m.cpaUsd;
  if (
    !Number.isSafeInteger(buys) ||
    buys < 0 ||
    !Number.isFinite(price) ||
    price <= 0 ||
    (cpa != null && (!Number.isFinite(cpa) || cpa < 0)) ||
    (m.roas != null && !Number.isFinite(m.roas))
  )
    throw new RangeError('Invalid performance data');
  if (buys === 0 && spend >= 70) reasons.push('no_purchases_after_$70');
  if (cpa != null && cpa > price) reasons.push('seven_day_cpa_above_plan');
  if (m.roas != null && m.roas < 2.5 && (spend > 0 || buys > 0)) reasons.push('roas_below_2.5');
  if (m.paused === true || m.exhausted === true) reasons.push('paused_or_exhausted');
  return { pause: reasons.length > 0, reasons };
}

function creditStatus(channel, credit, day, spent, proposed, pending, now) {
  // A listed offer is not a balance. Only count confirmed, applied credit.
  const offer = CREDITS[channel];
  const used = nonnegative(credit?.usedUsd ?? 0);
  const applied = nonnegative(credit?.todayUsd ?? 0);
  if (used > offer * 100 || applied > used || applied > spent)
    throw new RangeError('Invalid credit usage');
  const active = credit?.active === true;
  const eligible = credit?.eligible === true;
  const verified =
    active &&
    eligible &&
    fresh(credit.verifiedAt, day, now) &&
    Boolean(credit.expiresOn) &&
    checkDate(credit.expiresOn) > day;
  const remaining = verified ? offer * 100 - used : 0;
  const review =
    used >= offer * 100 ||
    (used > 0 && !active) ||
    (active &&
      (!verified ||
        remaining <= proposed * 100 + pending ||
        credit.expiresOn <= dayOffset(day, 1)));
  return {
    eligible,
    verified,
    expiresOn: credit?.expiresOn ?? null,
    offerUsd: offer,
    active,
    usedUsd: used / 100,
    todayUsd: applied / 100,
    cashTodayUsd: (spent - applied) / 100,
    remainingUsd: remaining / 100,
    review,
  };
}

function computeGuardrail(input = {}) {
  const day = checkDate(input.date ?? new Date().toISOString().slice(0, 10));
  const mode = normalizeFundingMode(input.fundingMode);
  const netUsd = cents(input.netUsd ?? 0) / 100;
  const weeklyNetUsd = cents(input.weeklyNetUsd ?? netUsd) / 100;
  const monthlyNetUsd = cents(input.monthlyNetUsd ?? netUsd) / 100;
  const dailyCap = percent20(netUsd);
  const weeklyCap = percent20(weeklyNetUsd);
  const monthlyCap = percent20(monthlyNetUsd);
  const hardCeiling = floorUsd(input.hardCeilingUsd ?? HARD_CEILING_USD);
  const external = floorUsd(input.externalDailyBudgetUsd ?? 0);
  const channelSplit = resolveSplit(input),
    groups = Object.keys(channelSplit);
  const keys = platformKeys(input);
  const sum = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);
  const amounts = (src) => Object.fromEntries(groups.map((k) => [k, nonnegative(src?.[k] ?? 0)]));
  const spent = amounts(input.spendByChannel),
    reserved = amounts(input.committedByChannel);
  const committed = sum(reserved);
  const lifetime = input.lifetimeCeilingUsd == null ? null : floorUsd(input.lifetimeCeilingUsd);
  const priorLifetime = nonnegative(input.priorLifetimeSpendUsd ?? 0);
  const today = Object.values(spent).reduce((a, b) => a + b, 0);
  const priorSix = nonnegative(input.priorSixSpendUsd ?? 0);
  const priorMonth = nonnegative(input.priorMonthSpendUsd ?? 0);
  const guardrailCap = Math.min(
    dailyCap,
    floorUsd(weeklyCap - priorSix / 100),
    floorUsd(monthlyCap - priorMonth / 100)
  );
  const start = input.ownerFundedSince && checkDate(input.ownerFundedSince);
  const inWindow = !start || (start <= day && day < dayOffset(start, 30));
  const bootstrap =
    mode === 'owner_funded' &&
    inWindow &&
    !input.positiveNetSeen &&
    netUsd <= 0 &&
    monthlyNetUsd <= 0 &&
    weeklyNetUsd <= 0;
  const ceiling = Math.min(
    hardCeiling,
    lifetime === null ? Infinity : floorUsd((100 * lifetime - priorLifetime) / 100),
    mode === 'owner_funded' ? external : Infinity,
    bootstrap ? Infinity : guardrailCap
  );
  const exposure = today + committed;
  const explicitPause = input.explicitPause === true || input.paused === true;
  const pauseReasons = [];
  if (explicitPause) pauseReasons.push('owner_pause');
  if (input.incomplete) pauseReasons.push('incomplete_or_stale_report');
  if (input.refreshFailed) pauseReasons.push('earnings_refresh_failed');
  if (input.creditMismatch) pauseReasons.push('credit_balance_needs_review');
  if (input.spendMismatch) pauseReasons.push('settled_spend_needs_review');
  const performanceRows = groups.flatMap((k) => input.metrics?.[k] ?? []);
  if (
    performanceRows.every((m) => !m.purchases) &&
    performanceRows.reduce((n, m) => n + nonnegative(m.spendUsd ?? 0), 0) >= 7000
  )
    pauseReasons.push('pooled_no_purchases_after_$70');
  if (lifetime !== null && priorLifetime + exposure >= lifetime * 100)
    pauseReasons.push('lifetime_exhausted');
  if (ceiling <= 0 || exposure >= ceiling * 100 || input.exhausted === true)
    pauseReasons.push('no_budget');

  const allocation = allocate(ceiling, channelSplit);
  if (groups.length === 4 && input.linkedinEnabled === false && input.tiktokEnabled === false) {
    // Preserve the legacy convention of assigning the final dollar to Meta.
    allocation.google = Math.floor(ceiling * TWO_CHANNEL_SHARES.google);
    allocation.meta = ceiling - allocation.google;
  }
  const channels = {};
  const channelReasons = {};
  const credits = {};
  const metaRegions = { canada: 0, franceSpain: 0 };
  const metaCap =
    allocation.meta < 5
      ? 0
      : allocation.meta < 10
        ? Math.min(allocation.meta, 7)
        : Math.min(allocation.meta, 14);
  const canadaCap = metaCap < 10 ? metaCap : Math.ceil(metaCap / 2);
  const regionalCaps = { canada: canadaCap, franceSpain: metaCap - canadaCap };
  const used = input.metaSpendByRegion,
    held = input.metaCommittedByRegion;
  for (const [map, value] of [
    [used, spent.meta],
    [held, reserved.meta],
  ]) {
    if (map && nonnegative(map.canada) + nonnegative(map.franceSpain) !== value)
      throw new RangeError('Meta regional totals differ');
  }
  if (spent.meta + reserved.meta > metaCap * 100) pauseReasons.push('meta_overspend');
  for (const [region, cap] of Object.entries(regionalCaps)) {
    const left = cap * 100 - nonnegative(used?.[region] ?? 0) - nonnegative(held?.[region] ?? 0);
    if (left < 0 && !pauseReasons.includes('meta_overspend')) pauseReasons.push('meta_overspend');
    metaRegions[region] = left >= 500 ? Math.floor(left / 100) : 0;
  }
  if (groups.some((k) => spent[k] + reserved[k] > allocation[k] * 100))
    pauseReasons.push('channel_overspend');
  const minimums = validateMinimums(input.platformMinimumsUsd ?? {}, input);
  const startup = bootstrap && input.platformMinimumsUsd !== undefined;
  const platforms = {};
  const metaShares = Object.fromEntries(META.map((p) => [p, 1 / META.length]));
  const metaRemaining = allocate(sum(metaRegions), metaShares);
  const metaNominal = allocate(metaCap, metaShares);
  for (const k of groups) {
    const reasons = [];
    const reports = input.metrics?.[k] ?? [];
    for (const m of Array.isArray(reports) ? reports : [reports])
      reasons.push(...computeKillRules(m).reasons);
    if (!channelSplit[k]) reasons.push('disabled');
    if (k === 'linkedin' && (ceiling * channelSplit[k] < 10 || allocation[k] < 10))
      reasons.push('below_linkedin_minimum');
    let available = floorUsd((allocation[k] * 100 - spent[k] - reserved[k]) / 100);
    if (k === 'linkedin' && available < 10) reasons.push('insufficient_for_new_ad_set');
    if (k === 'meta') {
      if ((spent.meta && !used) || (reserved.meta && !held)) reasons.push('missing_meta_breakdown');
      available = sum(metaRegions);
      if (!available) reasons.push('below_meta_minimum');
    }
    if (!available) reasons.push('no_remaining_allocation');
    const names = keys.filter((p) => bucket(p) === k);
    for (const p of names) {
      const cost = input.platformCosts?.[p];
      const actual = k === 'meta' ? (cost?.today ?? 0) : spent[k] / 100;
      const pending = k === 'meta' ? (cost?.pending ?? 0) : reserved[k] / 100;
      const performance = input.attributed?.[p];
      const minimum =
        minimums[p] ?? input.additionalChannels?.[p]?.minimumUsd ?? (p === 'linkedin' ? 10 : 1);
      let amount = k === 'meta' ? metaRemaining[p] : available;
      const flags = [];
      if (startup) {
        if (!minimums[p]) flags.push('startup_not_selected');
        else
          amount = Math.min(
            available,
            floorUsd((minimum * 100 - cents(actual) - cents(pending)) / 100)
          );
      }
      if (amount < minimum) flags.push('below_platform_minimum');
      const purchases = performance?.purchases ?? null;
      const cpa = performance?.weeklyPurchases
        ? (cost?.week ?? 0) / performance.weeklyPurchases
        : null;
      const roas = performance && actual > 0 ? performance.gross / actual : null;
      const round = (value) => (value === null ? null : Math.round(value * 100) / 100);
      platforms[p] = {
        pool: k,
        allocationUsd: k === 'meta' ? metaNominal[p] : allocation[k],
        spentUsd: actual,
        outstandingUsd: pending,
        marketingUsd: cost?.marketing ?? 0,
        adSpendUsd: round(actual - (cost?.marketing ?? 0)),
        minimumUsd: minimum,
        availableUsd: flags.length ? 0 : amount,
        purchases,
        cpa7dUsd: round(cpa),
        roas: round(roas),
        attributedNetUsd: performance?.net ?? null,
        profitUsd: performance ? round(performance.net - actual) : null,
        reasons: flags,
        enforcement: 'manual',
      };
    }
    const requested = () => names.reduce((n, p) => n + platforms[p].availableUsd, 0);
    if (requested() > available) reasons.push('minimums_exceed_share');
    if (k === 'meta' && requested() > 0 && requested() < 5) reasons.push('below_meta_minimum');
    if (Object.hasOwn(CREDITS, k)) {
      const p = k === 'google' ? 'google' : 'whatsapp';
      const credited = platforms[p];
      const credit = creditStatus(
        k,
        input.credits?.[k],
        day,
        k === 'meta' && !input.platformCosts ? spent.meta : cents(credited.spentUsd),
        credited.availableUsd,
        cents(credited.outstandingUsd),
        input.now ?? Date.now()
      );
      credits[k] = credit;
      if (credit.review) reasons.push('credit_review');
    }
    if (!requested()) reasons.push('no_eligible_platform');
    channelReasons[k] = [...new Set([...pauseReasons, ...reasons])];
    for (const p of names) {
      platforms[p].reasons = [...new Set([...channelReasons[k], ...platforms[p].reasons])];
      if (platforms[p].reasons.length) platforms[p].availableUsd = 0;
    }
    channels[k] = requested();
  }
  if (channels.meta !== sum(metaRegions)) {
    const amount = channels.meta;
    const one = Object.keys(metaRegions).find((r) => metaRegions[r] >= amount);
    if (one) {
      for (const r of Object.keys(metaRegions)) metaRegions[r] = r === one ? amount : 0;
    } else if (amount >= 10 && amount <= sum(metaRegions)) {
      metaRegions.canada = Math.min(metaRegions.canada, amount - 5);
      metaRegions.franceSpain = amount - metaRegions.canada;
    } else {
      channelReasons.meta.push('regional_minimum');
      channels.meta = metaRegions.canada = metaRegions.franceSpain = 0;
      for (const p of META) {
        platforms[p].availableUsd = 0;
        platforms[p].reasons.push('regional_minimum');
      }
    }
  }
  const totalEffective = Object.values(channels).reduce((a, b) => a + b, 0);
  if (totalEffective > 0 && exposure + totalEffective * 100 > ceiling * 100)
    throw new Error('Budget invariant violated');
  const retained = (income, prior) => (cents(income) - prior - exposure) / 100;
  return {
    date: day,
    configuredFundingMode: mode,
    fundingMode: bootstrap ? 'owner_funded' : 'net20',
    lifetimeCeilingUsd: lifetime,
    platformMinimumsUsd: minimums,
    lifetimeSpendUsd: (priorLifetime + today) / 100,
    outstandingUsd: committed / 100,
    lifetimeRemainingUsd:
      lifetime === null ? null : Math.max(0, lifetime * 100 - priorLifetime - exposure) / 100,
    retainedTodayUsd: retained(netUsd, 0),
    retainedWeekUsd: retained(weeklyNetUsd, priorSix),
    retainedMonthUsd: retained(monthlyNetUsd, priorMonth),
    retainedMinimumUsd: (cents(netUsd) - dailyCap * 100) / 100,
    availableBeforeMinimumsUsd: Math.max(0, ceiling * 100 - exposure) / 100,
    platforms,
    unassignedNetUsd: input.attributed?.unassigned?.net ?? null,
    organicSpendUsd: 0,
    facebookEffective: platforms.facebook.availableUsd,
    instagramEffective: platforms.instagram.availableUsd,
    whatsappEffective: platforms.whatsapp.availableUsd,
    bootstrap,
    externalDailyBudgetUsd: external,
    hardCeilingUsd: hardCeiling,
    netUsd,
    weeklyNetUsd,
    monthlyNetUsd,
    dailyCap,
    weeklyCap,
    monthlyCap,
    guardrailCap,
    ceiling,
    todaySpendUsd: today / 100,
    weeklySpendUsd: (priorSix + today) / 100,
    monthlySpendUsd: (priorMonth + today) / 100,
    allocation,
    channelSplit,
    channels,
    metaRegions,
    googleEffective: channels.google,
    metaEffective: channels.meta,
    linkedinEffective: channels.linkedin,
    tiktokEffective: channels.tiktok,
    totalEffective,
    paused: !totalEffective,
    explicitPause,
    linkedinEnabled: channelSplit.linkedin > 0,
    tiktokEnabled: channelSplit.tiktok > 0,
    pauseReasons,
    channelReasons,
    credits,
  };
}

// Recompute from the same dated observations for the CLI and the admin API.
// Read legacy net_usd records, but never authorize spending from missing/stale reports.
function budgetStatus(
  settings,
  days,
  asOf = new Date().toISOString().slice(0, 10),
  now = Date.now()
) {
  const today = days.find((d) => d.date === asOf) || { date: asOf };
  // A new snapshot already contains the complete source window. Older documents
  // only fill legacy reports without this map, never holes in a new snapshot.
  const netByDate = new Map(
    today.netByDate
      ? []
      : days
          .filter((d) => d.date && d.date <= asOf && (d.netUsd != null || d.net_usd != null))
          .map((d) => [d.date, cents(d.netUsd ?? d.net_usd)])
  );
  for (const [date, net] of Object.entries(today.netByDate ?? {})) {
    if (date <= asOf) netByDate.set(checkDate(date), cents(net));
  }
  const netUsd = today.netUsd ?? today.net_usd ?? 0;
  netByDate.set(asOf, cents(netUsd));
  const sumSince = (first) =>
    [...netByDate].reduce((n, [date, value]) => (date >= first ? n + value : n), 0) / 100;
  const monthStart = asOf.slice(0, 7) + '-01';
  const weekStart = dayOffset(asOf, -6);
  const windowStart = weekStart < monthStart ? weekStart : monthStart;
  const windowLength = 1 + (Date.parse(asOf) - Date.parse(windowStart)) / DAY_MS;
  const complete = Array.from({ length: windowLength }, (_, i) => dayOffset(asOf, -i)).every((d) =>
    netByDate.has(d)
  );
  const positiveNetSeen =
    settings.positiveNetSeen === true ||
    days.some((d) => d.positiveNetSeen === true) ||
    [...netByDate.values()].some((v) => v > 0);
  const keys = platformKeys(settings),
    groups = [...new Set(keys.map(bucket))];
  const completeCosts =
    keys.every((p) => {
      const cost = today.platformCosts?.[p];
      return (
        cost &&
        ['today', 'pending', 'week', 'marketing'].every(
          (k) => Number.isFinite(cost[k]) && cost[k] >= 0
        ) &&
        today.attributed?.[p] &&
        (!(cost.today || cost.pending) || today.metrics?.[bucket(p)]?.some((m) => m.platform === p))
      );
    }) &&
    groups.every((k) => {
      const names = keys.filter((p) => bucket(p) === k);
      return [
        ['spendByChannel', 'today'],
        ['committedByChannel', 'pending'],
      ].every(
        ([field, amount]) =>
          Number.isFinite(today[field]?.[k]) &&
          cents(today[field][k]) ===
            names.reduce((sum, p) => sum + cents(today.platformCosts[p][amount]), 0)
      );
    }) &&
    Object.keys(today.platformCosts ?? {}).every((k) => keys.includes(k));
  const stale = !fresh(today.observedAt, asOf, now) || !fresh(today.computed_at, asOf, now);
  const incomplete =
    !complete ||
    today.reportVersion !== 2 ||
    !completeCosts ||
    stale ||
    today.reportVerified !== true ||
    !today.credits?.google ||
    !today.credits?.meta ||
    !Number.isFinite(today.netUsd ?? today.net_usd) ||
    ![today.priorLifetimeSpendUsd, today.priorSixSpendUsd, today.priorMonthSpendUsd].every(
      (n) => Number.isFinite(n) && n >= 0
    ) ||
    (settings.fundingMode === 'owner_funded' &&
      !positiveNetSeen &&
      (!settings.ownerFundedSince ||
        !settings.lifetimeCeilingUsd ||
        !Object.keys(settings.platformMinimumsUsd ?? {}).length));
  const guard = computeGuardrail({
    now,
    platformCosts: today.platformCosts,
    attributed: today.attributed,
    committedByChannel: today.committedByChannel,
    metaCommittedByRegion: today.metaCommittedByRegion,
    priorLifetimeSpendUsd: today.priorLifetimeSpendUsd,
    refreshFailed: today.refreshFailed,
    creditMismatch: today.creditMismatch,
    spendMismatch: today.spendMismatch,
    platformMinimumsUsd: settings.platformMinimumsUsd ?? {},
    lifetimeCeilingUsd: settings.lifetimeCeilingUsd,
    additionalChannels: settings.additionalChannels,
    fundingMode: settings.fundingMode,
    externalDailyBudgetUsd: settings.externalDailyBudgetUsd,
    hardCeilingUsd: settings.hardCeilingUsd,
    explicitPause: settings.paused,
    ownerFundedSince: settings.ownerFundedSince,
    linkedinEnabled: settings.linkedinEnabled,
    tiktokEnabled: settings.tiktokEnabled,
    tiktokProfileLive: settings.tiktokProfileLive,
    tiktokApproved: settings.tiktokApproved,
    channelSplit: settings.channelSplit,
    date: asOf,
    netUsd,
    positiveNetSeen,
    incomplete,
    weeklyNetUsd: sumSince(weekStart),
    monthlyNetUsd: sumSince(monthStart),
    spendByChannel: today.spendByChannel,
    metaSpendByRegion: today.metaSpendByRegion,
    priorSixSpendUsd: today.priorSixSpendUsd,
    priorMonthSpendUsd: today.priorMonthSpendUsd,
    credits: today.credits,
    metrics: today.metrics,
    exhausted: today.exhausted,
  });
  return {
    ...guard,
    positiveNetSeen,
    incomplete,
    stale,
    observedAt: today.observedAt ?? null,
    lastRun: today.computed_at ?? null,
    additionalChannels: settings.additionalChannels ?? {},
    ownerFundedSince: settings.ownerFundedSince ?? null,
  };
}

module.exports = {
  HARD_CEILING_USD,
  FUNDING_MODES,
  CHANNELS,
  TWO_CHANNEL_SHARES,
  THREE_CHANNEL_SHARES,
  DEFAULT_SPLIT,
  PRICES,
  floorUsd,
  percent20,
  normalizeFundingMode,
  computeNetEarnings,
  computeChannelSplit,
  computeThreeChannelSplit,
  computeGuardrail,
  computeKillRules,
  validateSplit,
  resolveSplit,
  allocate,
  checkDate,
  dayOffset,
  budgetStatus,
};

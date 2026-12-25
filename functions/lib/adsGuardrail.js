'use strict';

// All shared-channel amounts are USD. Keep cents through aggregation and floor
// only at allocation. HARD_CEILING_USD is the shared DAILY ceiling across the
// combined Google + Meta + LinkedIn + TikTok net20 allocation. It is NOT a Meta
// lifetime authorization and is never the source of a Meta-specific budget: the
// Meta lifetime spend limit is a fixed CAD ceiling (see metaStartupFunding.js
// MAX_INITIAL_META_DEPOSIT_CAD / metaEligibility.js), never US$10.
const HARD_CEILING_USD = 10;
const HARD_CEILING_CURRENCY = 'USD';
const HARD_CEILING_SCOPE = 'shared_daily_all_channels';
const META_LIFETIME_CEILING_CAD = 10;
const COMBINED_DAILY_BUDGET_TARGET_CAD = 2;
const COMBINED_MONTHLY_CEILING_CAD = 61;
const FUNDING_MODES = Object.freeze(['net20', 'owner_funded']);
const CHANNELS = Object.freeze(['google', 'meta', 'linkedin', 'tiktok']);
const TWO_CHANNEL_SHARES = Object.freeze({ google: 0.6, meta: 0.4 });
const THREE_CHANNEL_SHARES = Object.freeze({ google: 0.4, meta: 0.35, linkedin: 0.25 });
const DEFAULT_SPLIT = Object.freeze({ ...THREE_CHANNEL_SHARES, tiktok: 0 });
const PRICES = Object.freeze({ basic: 23.2, pro: 39.2, business: 63.2 });
const CREDITS = Object.freeze({ google: 500, meta: 10 });
const DAY_MS = 86400000;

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

function dayOffset(day, delta) {
  return new Date(Date.parse(checkDate(day)) + delta * DAY_MS).toISOString().slice(0, 10);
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
  if (!linkedinEnabled && input.tiktokEnabled === false) {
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
  return {
    google: shares.google,
    meta: shares.meta,
    linkedin: linkedinEnabled ? shares.linkedin : 0,
    tiktok,
  };
}

// Largest remainders, stable ties in CHANNELS order. Disabled shares stay unused.
function allocate(ceiling, shares) {
  const cap = floorUsd(ceiling);
  const parts = CHANNELS.map((channel) => {
    const raw = cap * shares[channel];
    const base = Math.floor(raw);
    return { channel, base, remainder: Math.round((raw - base) * 1e9) };
  });
  const weight = CHANNELS.reduce((sum, k) => sum + shares[k], 0);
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

function creditStatus(channel, credit, day, spent, proposed) {
  // A listed offer is not a balance. Only count confirmed, applied credit.
  const offer = CREDITS[channel];
  const used = nonnegative(credit?.usedUsd ?? 0);
  const applied = nonnegative(credit?.todayUsd ?? 0);
  if (used > offer * 100 || applied > used || applied > spent)
    throw new RangeError('Invalid credit usage');
  const active = credit?.active === true;
  const remaining = active ? offer * 100 - used : 0;
  const review =
    active &&
    (remaining <= proposed * 100 ||
      !credit.expiresOn ||
      checkDate(credit.expiresOn) <= dayOffset(day, 1));
  return {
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
  const spent = Object.fromEntries(
    CHANNELS.map((k) => [k, nonnegative(input.spendByChannel?.[k] ?? 0)])
  );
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
  const ceiling =
    mode === 'owner_funded'
      ? Math.min(external, hardCeiling, bootstrap ? Infinity : guardrailCap)
      : Math.min(hardCeiling, guardrailCap);
  const explicitPause = input.explicitPause === true || input.paused === true;
  const pauseReasons = [];
  if (explicitPause) pauseReasons.push('owner_pause');
  if (input.incomplete) pauseReasons.push('incomplete_or_stale_report');
  if (ceiling <= 0 || today >= ceiling * 100 || input.exhausted === true)
    pauseReasons.push('no_budget');

  const channelSplit = resolveSplit(input);
  const allocation = allocate(ceiling, channelSplit);
  if (input.linkedinEnabled === false && input.tiktokEnabled === false) {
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
  const regionalSpend = input.metaSpendByRegion;
  if (
    regionalSpend &&
    nonnegative(regionalSpend.canada) + nonnegative(regionalSpend.franceSpain) !== spent.meta
  ) {
    throw new RangeError('Meta regional spend must reconcile to total Meta spend');
  }
  if (
    spent.meta > metaCap * 100 ||
    (regionalSpend &&
      Object.keys(regionalCaps).some((k) => nonnegative(regionalSpend[k]) > regionalCaps[k] * 100))
  ) {
    pauseReasons.push('meta_overspend');
  }
  // Hold an overrun for review instead of quietly taking it from other channels.
  if (CHANNELS.some((k) => spent[k] > 100 * allocation[k])) pauseReasons.push('channel_overspend');
  for (const k of CHANNELS) {
    const reasons = [];
    const metrics = input.metrics?.[k] ?? [];
    for (const report of Array.isArray(metrics) ? metrics : [metrics]) {
      reasons.push(...computeKillRules(report).reasons);
    }
    if (!channelSplit[k]) reasons.push('disabled');
    if (k === 'linkedin' && (ceiling * channelSplit[k] < 10 || allocation[k] < 10)) {
      reasons.push('below_linkedin_minimum');
    }
    let available = floorUsd((100 * allocation[k] - spent[k]) / 100);
    if (k === 'linkedin' && available < 10) reasons.push('insufficient_for_new_ad_set');
    if (k === 'meta') {
      if (spent.meta && !regionalSpend) reasons.push('missing_meta_breakdown');
      for (const region of Object.keys(regionalCaps)) {
        const remaining = regionalCaps[region] - nonnegative(regionalSpend?.[region] ?? 0) / 100;
        metaRegions[region] = remaining >= 5 ? floorUsd(remaining) : 0;
      }
      available = metaRegions.canada + metaRegions.franceSpain;
      if (available === 0) reasons.push('below_meta_minimum');
    }
    if (Object.hasOwn(CREDITS, k)) {
      credits[k] = creditStatus(k, input.credits?.[k], day, spent[k], available);
      if (credits[k].review) reasons.push('credit_review');
    }
    if (available === 0) reasons.push('no_remaining_allocation');
    channelReasons[k] = [...new Set([...pauseReasons, ...reasons])];
    channels[k] = channelReasons[k].length ? 0 : available;
  }
  if (!channels.meta) metaRegions.canada = metaRegions.franceSpain = 0;
  const totalEffective = Object.values(channels).reduce((a, b) => a + b, 0);
  return {
    date: day,
    fundingMode: mode,
    bootstrap,
    externalDailyBudgetUsd: external,
    hardCeilingUsd: hardCeiling,
    hardCeilingCurrency: HARD_CEILING_CURRENCY,
    hardCeilingScope: HARD_CEILING_SCOPE,
    metaLifetimeCeilingCad: META_LIFETIME_CEILING_CAD,
    combinedDailyBudgetTargetCad: COMBINED_DAILY_BUDGET_TARGET_CAD,
    combinedMonthlyCeilingCad: COMBINED_MONTHLY_CEILING_CAD,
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
function budgetStatus(settings, days, asOf = new Date().toISOString().slice(0, 10)) {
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
  const incomplete =
    !complete ||
    today.reportVerified !== true ||
    (today.netUsd == null && today.net_usd == null) ||
    !CHANNELS.every((k) => Number.isFinite(today.spendByChannel?.[k])) ||
    !Number.isFinite(today.priorSixSpendUsd) ||
    !Number.isFinite(today.priorMonthSpendUsd) ||
    (settings.fundingMode === 'owner_funded' && !settings.ownerFundedSince);
  const positiveNetSeen =
    today.positiveNetSeen === true || [...netByDate.values()].some((v) => v > 0);
  const guard = computeGuardrail({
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
  return { ...guard, positiveNetSeen, incomplete };
}

// ---------------------------------------------------------------------------
// Google Ads Canada (CAD) funding controls — extension layer (preserves the
// existing USD 4-channel shared net-income guardrail above).
// ---------------------------------------------------------------------------
const GOOGLE_ADS_FINANCE = Object.freeze({
  currency: 'CAD',
  dailyAverageBudgetCad: 2,
  monthlyCeilingCad: 61,
  revenueAllocationPct: 0.2,
  safetyReservePct: 0.15,
  taxReservePct: 0.13,
  minCampaignDailyBudgetCad: 1,
  languages: Object.freeze(['EN', 'FR', 'ES']),
});
const GOOGLE_ADS_PROMO_STATUSES = Object.freeze([
  'unverified',
  'pending',
  'available',
  'expired',
  'suspended',
]);

function round2(value) {
  const n = Number(value) || 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function toCents(value) {
  return Math.max(0, Math.round((Number(value) || 0) * 100));
}

function convertUsdToCad(amountUsd, usdCadRate) {
  const rate = Number(usdCadRate);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error('A valid positive USD/CAD rate is required');
  }
  return round2((Number(amountUsd) || 0) * rate);
}

function convertCadToUsd(amountCad, usdCadRate) {
  const rate = Number(usdCadRate);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error('A valid positive USD/CAD rate is required');
  }
  return round2((Number(amountCad) || 0) / rate);
}

function evaluatePromoCredit(raw, nowMs = Date.now(), usdCadRate = 0) {
  const base = {
    verified: false,
    status: 'unverified',
    currency: 'CAD',
    remainingAmountCad: 0,
    availableCad: 0,
    expiresAt: null,
    source: null,
    counted: false,
    reason: 'unverified',
  };
  if (!raw || typeof raw !== 'object') return base;

  const verified = raw.verified === true;
  const status = String(raw.status || 'unverified').toLowerCase();
  const currency = String(raw.currency || 'CAD').toUpperCase();
  const remainingRaw = Number(raw.remainingAmount ?? raw.remainingCad ?? 0);
  let remaining = Number.isFinite(remainingRaw) ? Math.max(0, round2(remainingRaw)) : 0;
  const expiresRaw = raw.expiresAt || null;
  const expiresMs = expiresRaw ? Date.parse(String(expiresRaw)) : NaN;
  const hasExpiry = Number.isFinite(expiresMs);
  const expired = hasExpiry && expiresMs <= nowMs;
  const effectiveStatus = expired ? 'expired' : status;

  let converted = remaining;
  let conversionOk = true;
  if (currency !== 'CAD') {
    if (currency === 'USD') {
      const rate = Number(usdCadRate);
      if (Number.isFinite(rate) && rate > 0) converted = round2(remaining * rate);
      else conversionOk = false;
    } else {
      conversionOk = false;
    }
  }

  const canCount = verified && effectiveStatus === 'available' && converted > 0 && conversionOk;
  let reason = 'verified_available';
  if (!verified) reason = 'unverified';
  else if (expired) reason = 'expired';
  else if (effectiveStatus !== 'available') reason = `status_${effectiveStatus}`;
  else if (!conversionOk) reason = 'currency_not_convertible';
  else if (converted <= 0) reason = 'zero_remaining';

  return {
    verified,
    status: effectiveStatus,
    currency,
    remainingAmountCad: converted,
    availableCad: canCount ? converted : 0,
    expiresAt: expiresRaw,
    source: raw.source || null,
    counted: canCount,
    reason,
  };
}

function dayNumberFromKey(dayKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey || ''));
  if (!m) return 0;
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
}

function splitCentsEvenly(totalCents, items) {
  const n = items.length;
  if (n === 0 || totalCents <= 0) return items.map(() => 0);
  const base = Math.floor(totalCents / n);
  let remainder = totalCents - base * n;
  return items.map(() => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return base + extra;
  });
}

function computeLanguageRotation({
  dailyBudgetCad = 0,
  languages = GOOGLE_ADS_FINANCE.languages,
  minCampaignDailyBudgetCad = GOOGLE_ADS_FINANCE.minCampaignDailyBudgetCad,
  dayKey = new Date().toISOString().slice(0, 10),
} = {}) {
  const list = [...new Set((languages || []).map((l) => String(l).toUpperCase()).filter(Boolean))];
  const totalCents = toCents(dailyBudgetCad);
  const minCents = Math.max(0, Math.ceil((Number(minCampaignDailyBudgetCad) || 0) * 100 - 1e-9));
  const emptyBudget = (lang, active = false) => ({
    language: lang,
    active,
    dailyBudgetCad: 0,
  });

  if (list.length === 0 || totalCents <= 0) {
    return {
      dayKey,
      mode: 'paused',
      reason: totalCents <= 0 ? 'no_daily_budget' : 'no_languages',
      dailyBudgetCad: 0,
      totalAllocatedCad: 0,
      activeLanguages: [],
      pausedLanguages: list,
      budgets: list.map((l) => emptyBudget(l, false)),
    };
  }

  const maxSimultaneous = minCents > 0 ? Math.floor(totalCents / minCents) : list.length;
  if (maxSimultaneous <= 0) {
    return {
      dayKey,
      mode: 'paused',
      reason: 'below_min_campaign_daily_budget',
      dailyBudgetCad: 0,
      totalAllocatedCad: 0,
      activeLanguages: [],
      pausedLanguages: list,
      budgets: list.map((l) => emptyBudget(l, false)),
    };
  }

  let activeLanguages;
  let mode;
  if (maxSimultaneous >= list.length) {
    activeLanguages = [...list];
    mode = 'simultaneous';
  } else {
    const startIndex = ((dayNumberFromKey(dayKey) % list.length) + list.length) % list.length;
    activeLanguages = [];
    for (let i = 0; i < maxSimultaneous; i += 1) {
      activeLanguages.push(list[(startIndex + i) % list.length]);
    }
    mode = 'rotation';
  }

  const allocations = splitCentsEvenly(totalCents, activeLanguages);
  const byLang = new Map();
  activeLanguages.forEach((lang, idx) => byLang.set(lang, allocations[idx] / 100));
  const budgets = list.map((lang) =>
    byLang.has(lang)
      ? { language: lang, active: true, dailyBudgetCad: round2(byLang.get(lang)) }
      : emptyBudget(lang, false)
  );
  return {
    dayKey,
    mode,
    reason: mode === 'rotation' ? 'min_budget_rotation' : 'combined_budget_fits_all',
    dailyBudgetCad: round2(totalCents / 100),
    totalAllocatedCad: round2(
      budgets.reduce((sum, b) => sum + (b.active ? b.dailyBudgetCad : 0), 0)
    ),
    activeLanguages,
    pausedLanguages: list.filter((l) => !byLang.has(l)),
    budgets,
  };
}

function computeGoogleAdsFinance({
  netUsd = 0,
  usdCadRate = 0,
  promoCredit = null,
  monthSpendCad = 0,
  todaySpendCad = 0,
  outstandingLiabilitiesCad = 0,
  sharedGoogleEffectiveUsd,
  dayKey = new Date().toISOString().slice(0, 10),
  explicitPause = false,
  settings = {},
  nowMs = Date.now(),
} = {}) {
  const dailyAverageBudgetCad =
    settings.dailyAverageBudgetCad !== undefined
      ? Math.max(0, Number(settings.dailyAverageBudgetCad) || 0)
      : GOOGLE_ADS_FINANCE.dailyAverageBudgetCad;
  const monthlyCeilingCad =
    settings.monthlyCeilingCad !== undefined
      ? Math.max(0, Number(settings.monthlyCeilingCad) || 0)
      : GOOGLE_ADS_FINANCE.monthlyCeilingCad;
  const allocationPct = Math.min(
    GOOGLE_ADS_FINANCE.revenueAllocationPct,
    Math.max(
      0,
      Number(settings.revenueAllocationPct ?? GOOGLE_ADS_FINANCE.revenueAllocationPct) || 0
    )
  );
  const safetyReservePct = Math.max(
    0,
    Number(settings.safetyReservePct ?? GOOGLE_ADS_FINANCE.safetyReservePct) || 0
  );
  const taxReservePct = Math.max(
    0,
    Number(settings.taxReservePct ?? GOOGLE_ADS_FINANCE.taxReservePct) || 0
  );
  const reservePct = Math.min(0.6, safetyReservePct + taxReservePct);
  const minCampaignDailyBudgetCad =
    settings.minCampaignDailyBudgetCad !== undefined
      ? Math.max(0, Number(settings.minCampaignDailyBudgetCad) || 0)
      : GOOGLE_ADS_FINANCE.minCampaignDailyBudgetCad;

  const eligibleNetUsd = Math.max(0, Number(netUsd) || 0);
  const rate = Number(usdCadRate);
  const fxOk = Number.isFinite(rate) && rate > 0;
  let eligibleNetCad = 0;
  let fxError = null;
  if (eligibleNetUsd > 0) {
    if (fxOk) eligibleNetCad = convertUsdToCad(eligibleNetUsd, rate);
    else fxError = 'usd_cad_rate_unavailable';
  }
  const rawRevenueFundingCad = round2(eligibleNetCad * allocationPct);
  // Shared 3/4-channel guardrail cap: Google revenue funding can never exceed
  // the shared guardrail's googleEffective allocation (converted to CAD). This
  // prevents a second independent 20% allocation to Google Ads.
  const sharedCapProvided =
    sharedGoogleEffectiveUsd !== undefined && sharedGoogleEffectiveUsd !== null;
  const sharedGoogleCapUsd = sharedCapProvided
    ? Math.max(0, Number(sharedGoogleEffectiveUsd) || 0)
    : null;
  const sharedGoogleCapCad =
    sharedCapProvided && fxOk ? convertUsdToCad(sharedGoogleCapUsd, rate) : 0;
  const revenueFundingCad = sharedCapProvided
    ? round2(Math.min(rawRevenueFundingCad, sharedGoogleCapCad))
    : rawRevenueFundingCad;
  const promo = evaluatePromoCredit(promoCredit, nowMs, fxOk ? rate : 0);
  const promoCreditAvailableCad = promo.availableCad;
  const totalFundingCad = round2(revenueFundingCad + promoCreditAvailableCad);

  const reserveCad = round2(totalFundingCad * reservePct);
  const monthSpend = Math.max(0, round2(Number(monthSpendCad) || 0));
  const todaySpend = Math.max(0, round2(Number(todaySpendCad) || 0));
  const liabilities = Math.max(0, round2(Number(outstandingLiabilitiesCad) || 0));

  const availableFundingCad = Math.max(
    0,
    round2(totalFundingCad - monthSpend - liabilities - reserveCad)
  );
  const monthlyRemainingCad = Math.max(0, round2(monthlyCeilingCad - monthSpend - liabilities));
  const dailyAllowanceFromCaps = Math.max(0, round2(dailyAverageBudgetCad - todaySpend));
  const dailyBudgetBeforePause = Math.min(
    dailyAllowanceFromCaps,
    monthlyRemainingCad,
    availableFundingCad
  );

  let pauseReason = null;
  if (explicitPause === true) pauseReason = 'explicit_pause';
  else if (fxError) pauseReason = fxError;
  else if (totalFundingCad <= 0) pauseReason = 'zero_available_funding';
  else if (monthlyRemainingCad <= 0) pauseReason = 'monthly_ceiling_reached';
  else if (availableFundingCad <= 0) pauseReason = 'insufficient_available_funding';
  else if (dailyAllowanceFromCaps <= 0) pauseReason = 'daily_cap_reached';
  else if (dailyBudgetBeforePause <= 0) pauseReason = 'no_daily_budget';

  let paused = pauseReason !== null;
  let effectiveDailyBudgetCad = paused ? 0 : round2(dailyBudgetBeforePause);
  let remainingTodayCad = paused
    ? 0
    : Math.max(0, round2(Math.min(dailyAllowanceFromCaps, availableFundingCad)));

  let languageRotation = computeLanguageRotation({
    dailyBudgetCad: effectiveDailyBudgetCad,
    languages: GOOGLE_ADS_FINANCE.languages,
    minCampaignDailyBudgetCad,
    dayKey,
  });
  // If funding exists but is below the minimum usable campaign budget, pause
  // rather than leaving ads marked active with $0 usable language budgets.
  if (!paused && languageRotation.activeLanguages.length === 0) {
    paused = true;
    pauseReason = 'below_min_campaign_budget';
    effectiveDailyBudgetCad = 0;
    remainingTodayCad = 0;
    languageRotation = computeLanguageRotation({
      dailyBudgetCad: 0,
      languages: GOOGLE_ADS_FINANCE.languages,
      minCampaignDailyBudgetCad,
      dayKey,
    });
  }

  return {
    currency: 'CAD',
    dayKey,
    allocationId: `google_ads_${dayKey}`,
    fundingMode: 'net20',
    usdCadRate: fxOk ? round2(rate * 10000) / 10000 : null,
    fxError,
    eligibleNetUsd: round2(eligibleNetUsd),
    eligibleNetCad,
    revenueAllocationPct: allocationPct,
    rawRevenueFundingCad,
    sharedGoogleEffectiveUsd: sharedGoogleCapUsd,
    sharedGoogleEffectiveCad: sharedCapProvided ? sharedGoogleCapCad : null,
    revenueFundingCad,
    promoCredit: promo,
    promoCreditAvailableCad,
    totalFundingCad,
    safetyReservePct,
    taxReservePct,
    reservePct,
    reserveCad,
    monthSpendCad: monthSpend,
    todaySpendCad: todaySpend,
    outstandingLiabilitiesCad: liabilities,
    monthlyCeilingCad,
    monthlyRemainingCad,
    dailyAverageBudgetCad,
    dailyAllowanceFromCaps,
    dailyBudgetBeforePause: round2(dailyBudgetBeforePause),
    effectiveDailyBudgetCad,
    remainingTodayCad,
    availableFundingCad,
    paused,
    pauseReason,
    explicitPause: explicitPause === true,
    languageRotation,
    campaignControls: {
      pause: paused,
      resume: !paused && effectiveDailyBudgetCad > 0,
      dailyBudgetByLanguage: Object.fromEntries(
        languageRotation.budgets.map((b) => [b.language, b.dailyBudgetCad])
      ),
    },
  };
}

function isDuplicateAllocation(existingAllocation, candidateAllocation) {
  if (!existingAllocation || !candidateAllocation) return false;
  const existingId = String(existingAllocation.allocationId || '');
  const candidateId = String(candidateAllocation.allocationId || '');
  return Boolean(existingId && existingId === candidateId);
}

module.exports = {
  HARD_CEILING_USD,
  HARD_CEILING_CURRENCY,
  HARD_CEILING_SCOPE,
  META_LIFETIME_CEILING_CAD,
  COMBINED_DAILY_BUDGET_TARGET_CAD,
  COMBINED_MONTHLY_CEILING_CAD,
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
  GOOGLE_ADS_FINANCE,
  GOOGLE_ADS_PROMO_STATUSES,
  round2,
  toCents,
  convertUsdToCad,
  convertCadToUsd,
  evaluatePromoCredit,
  computeLanguageRotation,
  computeGoogleAdsFinance,
  isDuplicateAllocation,
};

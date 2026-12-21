/**
 * Google Ads REST API client — API v26 (latest stable major version).
 * OAuth refresh token credentials are read from environment variables injected
 * from Secret Manager (never logged or returned). The obsolete developer token
 * requirement was sunset by Google (September 9, 2026) and is never required or
 * sent. Safe to import when credentials are absent.
 */
'use strict';

const TARGET_CUSTOMER_ID = '9753489156';
const DEFAULT_API_VERSION = 'v26';
const REQUIRED_ENV = Object.freeze([
  'GOOGLE_ADS_CLIENT_ID',
  'GOOGLE_ADS_CLIENT_SECRET',
  'GOOGLE_ADS_REFRESH_TOKEN',
]);
const OPTIONAL_ENV = Object.freeze([
  'GOOGLE_ADS_CUSTOMER_ID',
  'GOOGLE_ADS_LOGIN_CUSTOMER_ID',
  'GOOGLE_ADS_API_VERSION',
]);

let tokenCache = { key: '', token: '', expiresAt: 0 };

function digitsOnly(v) {
  return String(v || '').replace(/\D/g, '');
}

function truncatedMessage(err) {
  const msg = err && err.message ? String(err.message) : String(err || 'unknown');
  return msg
    .replace(
      /(refresh_token|client_secret|access_token|authorization|developer[-_ ]?token)\s*[=:]\s*\S+/gi,
      '$1=***'
    )
    .slice(0, 240);
}

function getGoogleAdsConfig(env = process.env) {
  const raw = Object.fromEntries(
    REQUIRED_ENV.concat(OPTIONAL_ENV).map((k) => [k, String(env[k] || '').trim()])
  );
  const missing = REQUIRED_ENV.filter((k) => !raw[k]);
  const customerId = digitsOnly(raw.GOOGLE_ADS_CUSTOMER_ID) || TARGET_CUSTOMER_ID;
  const loginCustomerId = digitsOnly(raw.GOOGLE_ADS_LOGIN_CUSTOMER_ID);
  const apiVersion = /^v\d+$/.test(raw.GOOGLE_ADS_API_VERSION)
    ? raw.GOOGLE_ADS_API_VERSION
    : DEFAULT_API_VERSION;
  const customerIdValid =
    !raw.GOOGLE_ADS_CUSTOMER_ID || digitsOnly(raw.GOOGLE_ADS_CUSTOMER_ID) === TARGET_CUSTOMER_ID;
  return {
    configured: missing.length === 0 && customerIdValid && customerId.length === 10,
    missing,
    customerId,
    customerIdEnvPresent: Boolean(raw.GOOGLE_ADS_CUSTOMER_ID),
    customerIdValid,
    loginCustomerId,
    clientId: raw.GOOGLE_ADS_CLIENT_ID,
    clientSecret: raw.GOOGLE_ADS_CLIENT_SECRET,
    refreshToken: raw.GOOGLE_ADS_REFRESH_TOKEN,
    apiVersion,
    developerTokenRequired: false,
  };
}

async function getAccessToken(config, fetchImpl = fetch, nowMs = Date.now()) {
  if (!config.clientId || !config.clientSecret || !config.refreshToken) {
    throw new Error('Google Ads OAuth credentials missing');
  }
  const cacheKey = `${config.clientId}:${config.apiVersion}:${config.refreshToken.slice(-8)}`;
  if (tokenCache.key === cacheKey && tokenCache.token && tokenCache.expiresAt > nowMs + 30_000) {
    return tokenCache.token;
  }
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: config.refreshToken,
  });
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`Google Ads OAuth failed (${res.status})`);
  }
  const expiresIn = Number(data.expires_in) || 3600;
  tokenCache = { key: cacheKey, token: data.access_token, expiresAt: nowMs + expiresIn * 1000 };
  return data.access_token;
}

function _resetTokenCacheForTests() {
  tokenCache = { key: '', token: '', expiresAt: 0 };
}

function apiBase(config) {
  return `https://googleads.googleapis.com/${config.apiVersion}/customers/${config.customerId}`;
}

async function apiPost(config, path, body, fetchImpl = fetch, nowMs = Date.now()) {
  if (!config.configured) throw new Error('Google Ads API credentials not configured');
  const accessToken = await getAccessToken(config, fetchImpl, nowMs);
  // No developer-token header: developer tokens were sunset September 9, 2026.
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };
  if (config.loginCustomerId) headers['login-customer-id'] = config.loginCustomerId;
  const res = await fetchImpl(`${apiBase(config)}/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || 'request failed';
    throw new Error(`Google Ads API HTTP ${res.status}: ${String(msg).slice(0, 240)}`);
  }
  return data;
}

async function search(config, query, fetchImpl = fetch, nowMs = Date.now()) {
  const results = [];
  let pageToken = '';
  for (let page = 0; page < 50; page += 1) {
    const body = { query, pageSize: 1000 };
    if (pageToken) body.pageToken = pageToken;
    const data = await apiPost(config, 'googleAds:search', body, fetchImpl, nowMs);
    if (Array.isArray(data.results)) results.push(...data.results);
    pageToken = data.nextPageToken || '';
    if (!pageToken) break;
    if (page === 49) throw new Error('Google Ads search pagination limit exceeded');
  }
  return results;
}

function escapeGaqlString(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function getTimeZoneParts(ms, timeZone = 'America/Toronto') {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'America/Toronto',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date(ms));
    const get = (type) => parts.find((p) => p.type === type)?.value || '';
    const hourRaw = Number(get('hour'));
    return {
      year: Number(get('year')),
      month: Number(get('month')),
      day: Number(get('day')),
      hour: hourRaw === 24 ? 0 : hourRaw,
      minute: Number(get('minute')),
      second: Number(get('second')),
    };
  } catch {
    const d = new Date(ms);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
    };
  }
}

function dateKeyInTimeZone(ms, timeZone = 'America/Toronto') {
  const p = getTimeZoneParts(ms, timeZone);
  const pad = (n) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

function addDaysToDateKey(dateKey, delta) {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + delta * 86400000).toISOString().slice(0, 10);
}

function timeZoneOffsetMs(ms, timeZone = 'America/Toronto') {
  const p = getTimeZoneParts(ms, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** UTC instant when the given local calendar day begins in the account time zone. */
function zonedMidnightMs(dateKey, timeZone = 'America/Toronto') {
  const utcMidnight = Date.parse(`${dateKey}T00:00:00Z`);
  const offset1 = timeZoneOffsetMs(utcMidnight, timeZone);
  const guess = utcMidnight - offset1;
  const offset2 = timeZoneOffsetMs(guess, timeZone);
  return utcMidnight - offset2;
}

async function readAccountInfo(config, fetchImpl = fetch, nowMs = Date.now()) {
  const rows = await search(
    config,
    'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer',
    fetchImpl,
    nowMs
  );
  const c = (rows[0] && rows[0].customer) || {};
  return {
    id: String(c.id || config.customerId),
    descriptiveName: String(c.descriptiveName || c.descriptive_name || ''),
    currencyCode: String(c.currencyCode || c.currency_code || ''),
    timeZone: String(c.timeZone || c.time_zone || ''),
  };
}

function parseCampaignRow(row) {
  const c = (row && row.campaign) || {};
  const b = (row && row.campaignBudget) || row?.campaign_budget || {};
  const budgetMicros = Number(b.amountMicros ?? b.amount_micros ?? 0) || 0;
  const statusRaw = String(c.status || '');
  return {
    id: String(c.id || ''),
    resourceName: String(
      c.resourceName ||
        c.resource_name ||
        (c.id ? `customers/${TARGET_CUSTOMER_ID}/campaigns/${c.id}` : '')
    ),
    name: String(c.name || ''),
    status:
      statusRaw.toUpperCase() === 'ENABLED'
        ? 'ENABLED'
        : statusRaw.toUpperCase() === 'PAUSED'
          ? 'PAUSED'
          : statusRaw.toUpperCase() || 'UNKNOWN',
    advertisingChannelType: String(c.advertisingChannelType || c.advertising_channel_type || ''),
    budgetResourceName: String(
      c.campaignBudget || c.campaign_budget || b.resourceName || b.resource_name || ''
    ),
    budgetAmountCad: budgetMicros / 1_000_000,
    budgetAmountMicros: budgetMicros,
    currencyCode: String(b.currencyCode || b.currency_code || 'CAD'),
  };
}

async function readCampaignState(
  config,
  { campaignName = 'Power Resume Builder' } = {},
  fetchImpl = fetch,
  nowMs = Date.now()
) {
  const query =
    'SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, ' +
    'campaign.campaign_budget, campaign_budget.amount_micros, campaign_budget.currency_code ' +
    `FROM campaign WHERE campaign.name = '${escapeGaqlString(campaignName)}'`;
  const rows = await search(config, query, fetchImpl, nowMs);
  if (!rows.length) return { found: false, campaignName };
  const campaigns = rows.map(parseCampaignRow).filter((c) => c.name === campaignName);
  if (!campaigns.length) return { found: false, campaignName };
  return { found: true, campaignName, campaign: campaigns[0], matches: campaigns.length };
}

/**
 * Read daily campaign spend using the advertising account's time zone so that
 * "today" includes today's actual expenditure in that zone (not UTC yesterday).
 * Missing today is returned as null (unreported), never fabricated as zero.
 */
async function readCampaignSpend(
  config,
  { campaignName = 'Power Resume Builder', nowMs = Date.now(), timeZone = 'America/Toronto' } = {},
  fetchImpl = fetch
) {
  const tz = timeZone || 'America/Toronto';
  const todayKey = dateKeyInTimeZone(nowMs, tz);
  const startDate = addDaysToDateKey(todayKey, -29);
  const query =
    'SELECT campaign.id, campaign.name, metrics.cost_micros, segments.date ' +
    `FROM campaign WHERE segments.date BETWEEN '${startDate}' AND '${todayKey}' ` +
    `AND campaign.name = '${escapeGaqlString(campaignName)}'`;
  const rows = await search(config, query, fetchImpl, nowMs);
  const monthKey = todayKey.slice(0, 7);
  const byDate = {};
  for (const row of rows) {
    const date = String(row?.segments?.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const micros = Number(row?.metrics?.costMicros ?? row?.metrics?.cost_micros ?? 0) || 0;
    byDate[date] = Math.round(((byDate[date] || 0) + micros / 1_000_000) * 100) / 100;
  }
  const dates = Object.keys(byDate).sort();
  const latestReportDate = dates.length ? dates[dates.length - 1] : '';
  const todayReported = Object.prototype.hasOwnProperty.call(byDate, todayKey);
  const sumRange = (from) =>
    Math.round(
      Object.entries(byDate)
        .filter(([d]) => d >= from && d <= todayKey)
        .reduce((s, [, v]) => s + v, 0) * 100
    ) / 100;
  const monthStart = `${monthKey}-01`;
  const weekStart = addDaysToDateKey(todayKey, -6);
  let staleHours = null;
  if (latestReportDate) {
    if (latestReportDate >= todayKey) staleHours = 0;
    else {
      const nextDayStartMs = zonedMidnightMs(addDaysToDateKey(latestReportDate, 1), tz);
      staleHours = Math.max(0, Math.round(((nowMs - nextDayStartMs) / 3600000) * 10) / 10);
    }
  }
  return {
    campaignName,
    timeZone: tz,
    todayKey,
    byDate,
    todayReported,
    todayCad: todayReported ? byDate[todayKey] : null,
    monthCad: sumRange(monthStart),
    last7Cad: sumRange(weekStart),
    latestReportDate,
    staleHours,
    dataComplete: Boolean(latestReportDate) && staleHours !== null && staleHours <= 72,
  };
}

async function readConversionActions(config, { fetchImpl = fetch, nowMs = Date.now() } = {}) {
  const rows = await search(
    config,
    'SELECT conversion_action.id, conversion_action.name, conversion_action.status, ' +
      'conversion_action.type, conversion_action.category FROM conversion_action',
    fetchImpl,
    nowMs
  );
  return rows.map((r) => {
    const a = r?.conversionAction || r?.conversion_action || {};
    return {
      id: String(a.id || ''),
      name: String(a.name || ''),
      status: String(a.status || ''),
      type: String(a.type || ''),
      category: String(a.category || ''),
    };
  });
}

/**
 * Best-effort read-only billing/account-budget visibility. Explorer access
 * restricts some billing/payment services, and manual payment history/promo
 * offer eligibility may not be exposed by the API. Errors are returned for
 * honest "not accessible" reporting and never fail the main sync.
 */
async function readBillingInfo(config, { fetchImpl = fetch, nowMs = Date.now() } = {}) {
  const result = {
    accessible: false,
    billingSetups: [],
    accountBudgets: [],
    paymentHistoryAccessible: false,
    promoOfferEligibilityAccessible: false,
    errors: [],
  };
  if (!config.configured) {
    result.errors.push('not_configured');
    return result;
  }
  try {
    const rows = await search(
      config,
      'SELECT billing_setup.id, billing_setup.status, billing_setup.payments_account FROM billing_setup',
      fetchImpl,
      nowMs
    );
    result.billingSetups = rows.map((r) => {
      const b = r?.billingSetup || r?.billing_setup || {};
      return {
        id: String(b.id || ''),
        status: String(b.status || ''),
        paymentsAccount: String(b.paymentsAccount || b.payments_account || ''),
      };
    });
    result.accessible = true;
  } catch (err) {
    result.errors.push(`billing_setup:${truncatedMessage(err)}`);
  }
  try {
    const rows = await search(
      config,
      'SELECT account_budget.id, account_budget.status, ' +
        'account_budget.approved_spending_limit_micros, ' +
        'account_budget.approved_spending_limit_type, account_budget.amount_served_micros, ' +
        'account_budget.pending_amount_served_micros FROM account_budget',
      fetchImpl,
      nowMs
    );
    result.accountBudgets = rows.map((r) => {
      const b = r?.accountBudget || r?.account_budget || {};
      const micros = (v) => (Number.isFinite(Number(v)) ? Number(v) / 1_000_000 : null);
      return {
        id: String(b.id || ''),
        status: String(b.status || ''),
        approvedSpendingLimitCad: micros(
          b.approvedSpendingLimitMicros ?? b.approved_spending_limit_micros
        ),
        approvedSpendingLimitType: String(
          b.approvedSpendingLimitType ?? b.approved_spending_limit_type ?? ''
        ),
        amountServedCad: micros(b.amountServedMicros ?? b.amount_served_micros),
        pendingAmountServedCad: micros(
          b.pendingAmountServedMicros ?? b.pending_amount_served_micros
        ),
      };
    });
    result.accessible = true;
  } catch (err) {
    result.errors.push(`account_budget:${truncatedMessage(err)}`);
  }
  return result;
}

async function listAccessibleCustomers(config, { fetchImpl = fetch, nowMs = Date.now() } = {}) {
  if (!config.configured) throw new Error('Google Ads API credentials not configured');
  const accessToken = await getAccessToken(config, fetchImpl, nowMs);
  const res = await fetchImpl(
    `https://googleads.googleapis.com/${config.apiVersion}/customers:listAccessibleCustomers`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || 'request failed';
    throw new Error(`Google Ads API HTTP ${res.status}: ${String(msg).slice(0, 240)}`);
  }
  return Array.isArray(data.resourceNames) ? data.resourceNames : [];
}

async function mutateCampaignStatus(
  config,
  resourceName,
  status,
  { validateOnly = false, fetchImpl = fetch, nowMs = Date.now() } = {}
) {
  const normalized = String(status || '').toUpperCase();
  if (!['ENABLED', 'PAUSED'].includes(normalized)) throw new Error('Invalid campaign status');
  const body = {
    operations: [{ update: { resourceName, status: normalized } }],
    validateOnly: Boolean(validateOnly),
  };
  return apiPost(config, 'campaigns:mutate', body, fetchImpl, nowMs);
}

async function mutateCampaignBudget(
  config,
  budgetResourceName,
  amountCad,
  { validateOnly = false, fetchImpl = fetch, nowMs = Date.now() } = {}
) {
  const n = Number(amountCad);
  if (!Number.isFinite(n) || n < 0) throw new Error('Invalid campaign budget');
  const amountMicros = String(Math.round(n * 1_000_000));
  const body = {
    operations: [
      {
        update: { resourceName: budgetResourceName, amountMicros },
      },
    ],
    validateOnly: Boolean(validateOnly),
  };
  return apiPost(config, 'campaignBudgets:mutate', body, fetchImpl, nowMs);
}

module.exports = {
  TARGET_CUSTOMER_ID,
  DEFAULT_API_VERSION,
  REQUIRED_ENV,
  OPTIONAL_ENV,
  getGoogleAdsConfig,
  getAccessToken,
  _resetTokenCacheForTests,
  search,
  readAccountInfo,
  readCampaignState,
  readCampaignSpend,
  readConversionActions,
  readBillingInfo,
  listAccessibleCustomers,
  mutateCampaignStatus,
  mutateCampaignBudget,
  parseCampaignRow,
  dateKeyInTimeZone,
  addDaysToDateKey,
  zonedMidnightMs,
  timeZoneOffsetMs,
};

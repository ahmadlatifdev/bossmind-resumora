/**
 * Meta Marketing API read-only-first client (Graph/Marketing API v27.0).
 * Access tokens are read from Secret Manager/env and never logged or returned.
 * Safe to import with missing credentials; no live calls or mutations occur.
 */
'use strict';

const { dateKeyInTimeZone, addDaysToDateKey, zonedMidnightMs } = require('./googleAdsClient');

const DEFAULT_META_API_VERSION = 'v27.0';
const REQUIRED_ENV = Object.freeze(['META_ADS_ACCESS_TOKEN', 'META_AD_ACCOUNT_ID']);
const OPTIONAL_ENV = Object.freeze([
  'META_API_VERSION',
  'META_PIXEL_ID',
  'META_APP_ID',
  'META_APP_SECRET',
]);

function digitsOnly(value) {
  return String(value || '').replace(/\D/g, '');
}

function safeMessage(err) {
  return String(err && err.message ? err.message : err || 'unknown')
    .replace(/(access_token|token|appsecret_proof|client_secret)\s*[=:]\s*\S+/gi, '$1=***')
    .slice(0, 240);
}

function getMetaAdsConfig(env = process.env) {
  const raw = Object.fromEntries(
    REQUIRED_ENV.concat(OPTIONAL_ENV).map((k) => [k, String(env[k] || '').trim()])
  );
  const missing = REQUIRED_ENV.filter((k) => !raw[k]);
  const adAccountId = digitsOnly(raw.META_AD_ACCOUNT_ID);
  const apiVersion = /^v\d+\.\d+$/.test(raw.META_API_VERSION)
    ? raw.META_API_VERSION
    : DEFAULT_META_API_VERSION;
  return {
    configured: missing.length === 0 && adAccountId.length > 0,
    missing,
    adAccountId,
    adAccountPath: adAccountId ? `act_${adAccountId}` : '',
    apiVersion,
    accessToken: raw.META_ADS_ACCESS_TOKEN,
    pixelId: digitsOnly(raw.META_PIXEL_ID),
    appId: raw.META_APP_ID,
    appSecret: raw.META_APP_SECRET,
  };
}

function baseUrl(config) {
  return `https://graph.facebook.com/${config.apiVersion}`;
}

async function graphGet(config, path, params = {}, fetchImpl = fetch) {
  if (!config.configured) throw new Error('Meta Ads API credentials not configured');
  const url = new URL(`${baseUrl(config)}/${String(path).replace(/^\/+/, '')}`);
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  url.searchParams.set('access_token', config.accessToken);
  const res = await fetchImpl(url.toString(), { method: 'GET' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) {
    const msg = String(data?.error?.message || 'request failed')
      .split(String(config.accessToken || '__no_token__'))
      .join('***')
      .slice(0, 220);
    throw new Error(`Meta Ads API HTTP ${res.status || 400}: ${msg}`);
  }
  return data;
}

async function graphPost(config, path, body = {}, fetchImpl = fetch) {
  if (!config.configured) throw new Error('Meta Ads API credentials not configured');
  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(body || {})) {
    if (value === undefined || value === null) continue;
    form.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  form.set('access_token', config.accessToken);
  const res = await fetchImpl(`${baseUrl(config)}/${String(path).replace(/^\/+/, '')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) {
    const msg = String(data?.error?.message || 'request failed')
      .split(String(config.accessToken || '__no_token__'))
      .join('***')
      .slice(0, 220);
    throw new Error(`Meta Ads API HTTP ${res.status || 400}: ${msg}`);
  }
  return data;
}

function minorToAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round((n / 100 + Number.EPSILON) * 100) / 100;
}

function normalizeCoupons(fundingSourceDetails) {
  const src =
    fundingSourceDetails && typeof fundingSourceDetails === 'object' ? fundingSourceDetails : {};
  const rawList = Array.isArray(src.COUPONS) ? src.COUPONS : src.COUPON ? [src.COUPON] : [];
  return rawList
    .filter((c) => c && typeof c === 'object')
    .map((c) => ({
      amount: c.AMOUNT !== undefined ? Number(c.AMOUNT) : null,
      currency: c.CURRENCY || null,
      expiration: c.EXPIRATION || null,
      displayAmount: c.DISPLAY_AMOUNT || null,
      displayString: c.DISPLAY_STRING || null,
      campaignIds: Array.isArray(c.CAMPAIGN_IDS) ? c.CAMPAIGN_IDS.map(String) : [],
    }));
}

async function readAccountSnapshot(config, fetchImpl = fetch) {
  const fields = [
    'id',
    'account_id',
    'name',
    'account_status',
    'currency',
    'timezone_name',
    'timezone_id',
    'min_daily_budget',
    'spend_cap',
    'amount_spent',
    'balance',
    'is_prepay_account',
    'tax_id_status',
    'is_personal',
    'business_country_code',
  ].join(',');
  const data = await graphGet(config, config.adAccountPath, { fields }, fetchImpl);
  return {
    id: String(data.id || config.adAccountPath),
    accountId: String(data.account_id || config.adAccountId),
    name: String(data.name || ''),
    accountStatus: data.account_status ?? null,
    currency: String(data.currency || '').toUpperCase(),
    timeZone: String(data.timezone_name || 'America/Toronto'),
    timezoneId: data.timezone_id ?? null,
    minDailyBudgetMinor: data.min_daily_budget !== undefined ? Number(data.min_daily_budget) : null,
    minDailyBudget: minorToAmount(data.min_daily_budget),
    spendCapMinor: data.spend_cap !== undefined ? Number(data.spend_cap) : null,
    spendCap: minorToAmount(data.spend_cap),
    amountSpentMinor: data.amount_spent !== undefined ? Number(data.amount_spent) : null,
    amountSpent: minorToAmount(data.amount_spent),
    balanceMinor: data.balance !== undefined ? Number(data.balance) : null,
    balance: minorToAmount(data.balance),
    isPrepayAccount: data.is_prepay_account === true,
    taxIdStatus: data.tax_id_status ?? null,
    isPersonal: data.is_personal ?? null,
    businessCountryCode: data.business_country_code || null,
  };
}

async function readFundingDetails(config, fetchImpl = fetch) {
  try {
    const data = await graphGet(
      config,
      config.adAccountPath,
      {
        fields:
          'funding_source_details,currency,is_prepay_account,balance,spend_cap,amount_spent,account_status',
      },
      fetchImpl
    );
    const details =
      data.funding_source_details && typeof data.funding_source_details === 'object'
        ? data.funding_source_details
        : null;
    return {
      accessible: true,
      currency: String(data.currency || '').toUpperCase(),
      isPrepayAccount: data.is_prepay_account === true,
      balance: minorToAmount(data.balance),
      spendCap: minorToAmount(data.spend_cap),
      amountSpent: minorToAmount(data.amount_spent),
      paymentMethodType: details ? (details.TYPE ?? null) : null,
      coupons: normalizeCoupons(details),
      availablePromotionalCredits: normalizeCoupons(details).reduce(
        (sum, c) => sum + (Number.isFinite(Number(c.amount)) ? Math.max(0, Number(c.amount)) : 0),
        0
      ),
      paymentHistoryAccessible: false,
      errors: [],
    };
  } catch (err) {
    return {
      accessible: false,
      currency: null,
      isPrepayAccount: null,
      balance: null,
      spendCap: null,
      amountSpent: null,
      paymentMethodType: null,
      coupons: [],
      availablePromotionalCredits: 0,
      paymentHistoryAccessible: false,
      errors: [safeMessage(err)],
    };
  }
}

async function readMinimumBudgets(config, fetchImpl = fetch) {
  const data = await graphGet(config, `${config.adAccountPath}/minimum_budgets`, {}, fetchImpl);
  const rows = Array.isArray(data.data) ? data.data : Array.isArray(data) ? data : [];
  return rows.map((row) => ({
    currency: String(row.currency || '').toUpperCase(),
    minDailyBudgetImpMinor: row.min_daily_budget_imp,
    minDailyBudgetHighFreqMinor: row.min_daily_budget_high_freq,
    minDailyBudgetLowFreqMinor: row.min_daily_budget_low_freq,
    minDailyBudgetVideoViewsMinor: row.min_daily_budget_video_views,
    minDailyBudgetImp: minorToAmount(row.min_daily_budget_imp),
    minDailyBudgetHighFreq: minorToAmount(row.min_daily_budget_high_freq),
    minDailyBudgetLowFreq: minorToAmount(row.min_daily_budget_low_freq),
    minDailyBudgetVideoViews: minorToAmount(row.min_daily_budget_video_views),
  }));
}

async function discoverAdAccount({
  accessToken,
  apiVersion = DEFAULT_META_API_VERSION,
  fetchImpl = fetch,
} = {}) {
  if (!String(accessToken || '').trim()) throw new Error('Meta Ads access token missing');
  const version = /^v\d+\.\d+$/.test(String(apiVersion || ''))
    ? apiVersion
    : DEFAULT_META_API_VERSION;
  const url = new URL(`https://graph.facebook.com/${version}/me/adaccounts`);
  url.searchParams.set(
    'fields',
    'id,account_id,name,account_status,currency,timezone_name,min_daily_budget'
  );
  url.searchParams.set('limit', '100');
  url.searchParams.set('access_token', accessToken);
  const res = await fetchImpl(url.toString(), { method: 'GET' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) {
    const msg = String(data?.error?.message || 'request failed')
      .split(String(accessToken))
      .join('***')
      .slice(0, 220);
    throw new Error(`Meta Ads API HTTP ${res.status || 400}: ${msg}`);
  }
  const rows = Array.isArray(data.data) ? data.data : [];
  const accounts = rows.map((row) => ({
    id: String(row.id || ''),
    accountId: String(row.account_id || digitsOnly(row.id)),
    name: String(row.name || ''),
    accountStatus: row.account_status ?? null,
    currency: String(row.currency || '').toUpperCase(),
    timeZone: row.timezone_name || null,
    minDailyBudget: minorToAmount(row.min_daily_budget),
  }));
  const active = accounts.filter(
    (a) => a.accountStatus === 1 || String(a.accountStatus || '').toUpperCase() === 'ACTIVE'
  );
  return {
    accounts,
    selectedAccountId: active.length === 1 ? active[0].accountId : '',
    ambiguous: active.length > 1,
  };
}

async function createCampaign(config, payload = {}, { fetchImpl = fetch } = {}) {
  if (!config.configured) throw new Error('Meta Ads API credentials not configured');
  const status = String(payload.status || '').toUpperCase();
  if (status !== 'PAUSED')
    throw new Error('Meta campaign submission is restricted to PAUSED status');
  const body = {
    name: String(payload.name || ''),
    objective: String(payload.objective || 'OUTCOME_SALES'),
    buying_type: String(payload.buying_type || 'AUCTION'),
    special_ad_categories: Array.isArray(payload.special_ad_categories)
      ? payload.special_ad_categories
      : [],
    status: 'PAUSED',
  };
  if (!body.name) throw new Error('Meta campaign name required');
  if (payload.lifetimeBudget !== undefined && Number(payload.lifetimeBudget) > 0) {
    body.lifetime_budget = Math.round(Number(payload.lifetimeBudget) * 100);
  }
  if (payload.startTime) body.start_time = payload.startTime;
  if (payload.stopTime) body.stop_time = payload.stopTime;
  return graphPost(config, `${config.adAccountPath}/campaigns`, body, fetchImpl);
}

async function listAdAccounts(config, fetchImpl = fetch) {
  const data = await graphGet(
    config,
    'me/adaccounts',
    {
      fields: 'id,account_id,name,account_status,currency,timezone_name,min_daily_budget',
      limit: 100,
    },
    fetchImpl
  );
  const rows = Array.isArray(data.data) ? data.data : [];
  return rows.map((row) => ({
    id: String(row.id || ''),
    accountId: String(row.account_id || ''),
    name: String(row.name || ''),
    accountStatus: row.account_status ?? null,
    currency: String(row.currency || '').toUpperCase(),
    timeZone: row.timezone_name || null,
    minDailyBudget: minorToAmount(row.min_daily_budget),
  }));
}

function normalizeCampaignRow(row) {
  const r = row && typeof row === 'object' ? row : {};
  return {
    id: String(r.id || ''),
    name: String(r.name || ''),
    status: String(r.status || 'UNKNOWN').toUpperCase(),
    effectiveStatus: String(r.effective_status || 'UNKNOWN').toUpperCase(),
    objective: String(r.objective || ''),
    dailyBudgetMinor: r.daily_budget !== undefined ? Number(r.daily_budget) : null,
    dailyBudget: minorToAmount(r.daily_budget),
    lifetimeBudgetMinor: r.lifetime_budget !== undefined ? Number(r.lifetime_budget) : null,
    lifetimeBudget: minorToAmount(r.lifetime_budget),
    budgetRemainingMinor: r.budget_remaining !== undefined ? Number(r.budget_remaining) : null,
    budgetRemaining: minorToAmount(r.budget_remaining),
    startTime: r.start_time || null,
    stopTime: r.stop_time || null,
    createdTime: r.created_time || null,
    updatedTime: r.updated_time || null,
  };
}

async function readCampaignState(
  config,
  { campaignName = 'Resumora_Launch_Meta_Conversions' } = {},
  fetchImpl = fetch
) {
  const data = await graphGet(
    config,
    `${config.adAccountPath}/campaigns`,
    {
      fields:
        'id,name,status,effective_status,objective,daily_budget,lifetime_budget,budget_remaining,start_time,stop_time,created_time,updated_time',
      limit: 200,
    },
    fetchImpl
  );
  const rows = Array.isArray(data.data) ? data.data : [];
  const campaigns = rows.map(normalizeCampaignRow).filter((c) => c.name === campaignName);
  if (!campaigns.length) return { found: false, campaignName, campaign: null, matches: 0 };
  return { found: true, campaignName, campaign: campaigns[0], matches: campaigns.length };
}

async function readCampaignSpend(
  config,
  { campaignId, nowMs = Date.now(), timeZone = 'America/Toronto', days = 30 } = {},
  fetchImpl = fetch
) {
  if (!campaignId) throw new Error('Meta campaignId required for spend read');
  const tz = timeZone || 'America/Toronto';
  const todayKey = dateKeyInTimeZone(nowMs, tz);
  const sinceKey = addDaysToDateKey(todayKey, -(Math.max(1, Number(days) || 30) - 1));
  const data = await graphGet(
    config,
    `${campaignId}/insights`,
    {
      fields: 'spend,account_currency,date_start,date_stop',
      time_range: JSON.stringify({ since: sinceKey, until: todayKey }),
      time_increment: 1,
      limit: 500,
    },
    fetchImpl
  );
  const rows = Array.isArray(data.data) ? data.data : [];
  const byDate = {};
  let accountCurrency = null;
  for (const row of rows) {
    const date = String(row.date_start || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (row.account_currency) accountCurrency = String(row.account_currency).toUpperCase();
    const spend = Math.max(0, Number(row.spend) || 0);
    byDate[date] = Math.round(((byDate[date] || 0) + spend) * 100) / 100;
  }
  const dates = Object.keys(byDate).sort();
  const latestReportDate = dates.length ? dates[dates.length - 1] : '';
  const todayReported = Object.prototype.hasOwnProperty.call(byDate, todayKey);
  const sumRange = (from) =>
    Math.round(
      Object.entries(byDate)
        .filter(([d]) => d >= from && d <= todayKey)
        .reduce((sum, [, value]) => sum + value, 0) * 100
    ) / 100;
  const monthStart = `${todayKey.slice(0, 7)}-01`;
  const weekStart = addDaysToDateKey(todayKey, -6);
  let staleHours = null;
  if (latestReportDate) {
    if (latestReportDate >= todayKey) staleHours = 0;
    else {
      const nextStart = zonedMidnightMs(addDaysToDateKey(latestReportDate, 1), tz);
      staleHours = Math.max(0, Math.round(((nowMs - nextStart) / 3600000) * 10) / 10);
    }
  }
  return {
    campaignId,
    timeZone: tz,
    todayKey,
    byDate,
    accountCurrency,
    todayReported,
    todaySpend: todayReported ? byDate[todayKey] : null,
    monthSpend: sumRange(monthStart),
    last7Spend: sumRange(weekStart),
    latestReportDate,
    staleHours,
    dataComplete: Boolean(latestReportDate) && staleHours !== null && staleHours <= 72,
  };
}

async function readTokenMetadata(config, { fetchImpl = fetch } = {}) {
  if (!String((config && config.accessToken) || '').trim()) {
    throw new Error('Meta Ads access token missing');
  }
  const appToken =
    config.appId && config.appSecret ? `${config.appId}|${config.appSecret}` : config.accessToken;
  const url = new URL(`${baseUrl(config)}/debug_token`);
  url.searchParams.set('input_token', config.accessToken);
  const res = await fetchImpl(url.toString(), {
    method: 'GET',
    headers: { Authorization: `Bearer ${appToken}` },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.error) {
    const msg = String(json?.error?.message || 'request failed')
      .split(String(config.accessToken))
      .join('***')
      .split(String(config.appSecret || '__none__'))
      .join('***')
      .slice(0, 200);
    throw new Error(`Meta Ads token debug failed: ${msg}`);
  }
  const d = json && json.data && typeof json.data === 'object' ? json.data : {};
  return {
    checked: true,
    is_valid: d.is_valid === true,
    app_id: d.app_id ? String(d.app_id) : null,
    type: d.type || null,
    application: d.application || null,
    expires_at: Number.isFinite(Number(d.expires_at)) ? Number(d.expires_at) : null,
    data_access_expires_at: Number.isFinite(Number(d.data_access_expires_at))
      ? Number(d.data_access_expires_at)
      : null,
    scopes: Array.isArray(d.scopes) ? d.scopes.map(String) : [],
    user_id: d.user_id ? String(d.user_id) : null,
  };
}

function evaluateMetaTokenHealth(
  tokenMetadata = null,
  { nowMs = Date.now(), warnDays = 14, criticalDays = 3 } = {}
) {
  const meta = tokenMetadata && typeof tokenMetadata === 'object' ? tokenMetadata : null;
  if (!meta || meta.checked !== true) {
    return {
      status: 'UNVERIFIED',
      healthy: false,
      valid: null,
      daysRemaining: null,
      expiresAt: null,
      requiresRotation: true,
      mustRotateBeforeActivation: true,
      warnings: ['meta_token_metadata_unavailable'],
    };
  }
  if (meta.is_valid !== true) {
    return {
      status: 'INVALID',
      healthy: false,
      valid: false,
      daysRemaining: null,
      expiresAt: null,
      requiresRotation: true,
      mustRotateBeforeActivation: true,
      warnings: ['meta_token_invalid'],
    };
  }
  const expiresAtMs = Number(meta.expires_at) > 0 ? Number(meta.expires_at) * 1000 : 0;
  if (!expiresAtMs) {
    return {
      status: 'VALID',
      healthy: true,
      valid: true,
      daysRemaining: null,
      expiresAt: null,
      nonExpiring: true,
      requiresRotation: false,
      mustRotateBeforeActivation: false,
      warnings: ['meta_system_user_token_non_expiring'],
    };
  }
  const daysRemaining = Math.floor((expiresAtMs - nowMs) / 86400000);
  let status = 'VALID';
  const warnings = [];
  if (daysRemaining <= 0) {
    status = 'EXPIRED';
    warnings.push('meta_token_expired');
  } else if (daysRemaining <= criticalDays) {
    status = 'CRITICAL';
    warnings.push('meta_token_expiring_critical');
  } else if (daysRemaining <= warnDays) {
    status = 'EXPIRING_SOON';
    warnings.push('meta_token_expiring_soon');
  }
  const requiresRotation = status !== 'VALID';
  return {
    status,
    healthy: status === 'VALID',
    valid: true,
    daysRemaining,
    expiresAt: new Date(expiresAtMs).toISOString(),
    nonExpiring: false,
    requiresRotation,
    mustRotateBeforeActivation: requiresRotation,
    warnings,
  };
}

async function mutateCampaignStatus(config, campaignId, status, { fetchImpl = fetch } = {}) {
  const normalized = String(status || '').toUpperCase();
  if (!['ACTIVE', 'PAUSED'].includes(normalized)) throw new Error('Invalid Meta campaign status');
  return graphPost(config, campaignId, { status: normalized }, fetchImpl);
}

async function mutateCampaignBudget(
  config,
  campaignId,
  { dailyBudget, lifetimeBudget, endTime } = {},
  { fetchImpl = fetch } = {}
) {
  const body = {};
  if (lifetimeBudget !== undefined && Number(lifetimeBudget) > 0) {
    body.lifetime_budget = Math.round(Number(lifetimeBudget) * 100);
  } else if (dailyBudget !== undefined && Number(dailyBudget) > 0) {
    body.daily_budget = Math.round(Number(dailyBudget) * 100);
  } else {
    throw new Error('Valid Meta campaign budget required');
  }
  if (endTime) body.end_time = endTime;
  return graphPost(config, campaignId, body, fetchImpl);
}

function normalizeAdSetRow(row) {
  const r = row && typeof row === 'object' ? row : {};
  return {
    id: String(r.id || ''),
    name: String(r.name || ''),
    campaignId: r.campaign_id ? String(r.campaign_id) : '',
    status: String(r.status || 'UNKNOWN').toUpperCase(),
    effectiveStatus: String(r.effective_status || 'UNKNOWN').toUpperCase(),
    optimizationGoal: r.optimization_goal || null,
    billingEvent: r.billing_event || null,
    destinationType: r.destination_type || null,
    promotedObject: r.promoted_object || null,
    targeting: r.targeting || null,
    dailyBudget: minorToAmount(r.daily_budget),
    lifetimeBudget: minorToAmount(r.lifetime_budget),
    startTime: r.start_time || null,
    endTime: r.end_time || null,
  };
}

function normalizeAdRow(row) {
  const r = row && typeof row === 'object' ? row : {};
  const creative = r.creative && typeof r.creative === 'object' ? r.creative : null;
  return {
    id: String(r.id || ''),
    name: String(r.name || ''),
    adSetId: r.adset_id ? String(r.adset_id) : '',
    campaignId: r.campaign_id ? String(r.campaign_id) : '',
    status: String(r.status || 'UNKNOWN').toUpperCase(),
    effectiveStatus: String(r.effective_status || 'UNKNOWN').toUpperCase(),
    creativeId: creative && creative.id ? String(creative.id) : null,
  };
}

async function readAdSets(config, campaignId, fetchImpl = fetch) {
  if (!campaignId) throw new Error('Meta campaignId required');
  const data = await graphGet(
    config,
    `${campaignId}/adsets`,
    {
      fields:
        'id,name,campaign_id,status,effective_status,optimization_goal,billing_event,destination_type,promoted_object,targeting,daily_budget,lifetime_budget,start_time,end_time',
      limit: 200,
    },
    fetchImpl
  );
  const rows = Array.isArray(data.data) ? data.data : [];
  return rows.map(normalizeAdSetRow).filter((a) => a.id);
}

async function readAds(config, adSetId, fetchImpl = fetch) {
  if (!adSetId) throw new Error('Meta adSetId required');
  const data = await graphGet(
    config,
    `${adSetId}/ads`,
    {
      fields: 'id,name,adset_id,campaign_id,status,effective_status,creative{id,name}',
      limit: 200,
    },
    fetchImpl
  );
  const rows = Array.isArray(data.data) ? data.data : [];
  return rows.map(normalizeAdRow).filter((a) => a.id);
}

async function uploadAdImage(config, { url, name = 'resumora-creative' } = {}, fetchImpl = fetch) {
  if (!config || !config.configured) throw new Error('Meta Ads API credentials not configured');
  if (!String(url || '').startsWith('https://')) throw new Error('Meta ad image URL required');
  const res = await fetchImpl(url, { method: 'GET' });
  if (!res || !res.ok)
    throw new Error(`Meta ad image download failed HTTP ${res ? res.status : 0}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length) throw new Error('Meta ad image download empty');
  const base64 = buffer.toString('base64');
  const data = await graphPost(
    config,
    `${config.adAccountPath}/adimages`,
    { bytes: base64, name },
    fetchImpl
  );
  const images = data.images || (data.data && data.data.images) || {};
  const first = Object.values(images)[0] || {};
  const hash = String(first.hash || first.image_hash || data.hash || data.id || '');
  if (!hash) throw new Error('Meta ad image upload returned no hash');
  return { hash, url: first.url || null, name };
}

async function uploadAdVideo(config, { url, name = 'resumora-video' } = {}, fetchImpl = fetch) {
  if (!config || !config.configured) throw new Error('Meta Ads API credentials not configured');
  if (!String(url || '').startsWith('https://')) throw new Error('Meta ad video URL required');
  const data = await graphPost(
    config,
    `${config.adAccountPath}/advideos`,
    { file_url: url, name },
    fetchImpl
  );
  const id = String(data.id || (data.data && data.data.id) || '');
  if (!id) throw new Error('Meta ad video upload returned no id');
  return { id, name };
}

async function createAdSet(config, payload = {}, { fetchImpl = fetch } = {}) {
  if (!config || !config.configured) throw new Error('Meta Ads API credentials not configured');
  const status = String(payload.status || '').toUpperCase();
  if (status !== 'PAUSED') throw new Error('Meta ad set submission is restricted to PAUSED status');
  if (!payload.campaign_id) throw new Error('Meta campaign_id required for ad set');
  if (String(payload.optimization_goal || '') !== 'OFFSITE_CONVERSIONS') {
    throw new Error('Meta ad set must optimize for OFFSITE_CONVERSIONS');
  }
  if (String(payload.destination_type || '') !== 'WEBSITE') {
    throw new Error('Meta ad set destination_type must be WEBSITE');
  }
  const promoted = payload.promoted_object || {};
  if (String(promoted.custom_event_type || '').toUpperCase() !== 'PURCHASE') {
    throw new Error('Meta ad set custom_event_type must be PURCHASE');
  }
  if (!/^\d{10,20}$/.test(String(promoted.pixel_id || ''))) {
    throw new Error('Meta ad set requires verified website dataset/pixel_id');
  }
  const body = {
    name: String(payload.name || ''),
    campaign_id: String(payload.campaign_id),
    status: 'PAUSED',
    optimization_goal: 'OFFSITE_CONVERSIONS',
    billing_event: String(payload.billing_event || 'IMPRESSIONS'),
    destination_type: 'WEBSITE',
    promoted_object: {
      pixel_id: String(promoted.pixel_id),
      custom_event_type: 'PURCHASE',
    },
    targeting: payload.targeting || {},
  };
  if (!body.name) throw new Error('Meta ad set name required');
  if (!body.targeting || !body.targeting.geo_locations) {
    throw new Error('Meta ad set targeting required');
  }
  if (payload.start_time) body.start_time = payload.start_time;
  if (payload.end_time) body.end_time = payload.end_time;
  // Never send independent ad-set budgets; lifetime/daily caps stay at the
  // shared campaign level so the CA$10 enforcement is centralized.
  return graphPost(config, `${config.adAccountPath}/adsets`, body, fetchImpl);
}

async function createAdCreative(config, payload = {}, { fetchImpl = fetch } = {}) {
  if (!config || !config.configured) throw new Error('Meta Ads API credentials not configured');
  const name = String(payload.name || '').trim();
  const spec = payload.object_story_spec || payload.objectStorySpec || null;
  if (!name) throw new Error('Meta ad creative name required');
  if (!spec || !spec.page_id || String(spec.page_id).includes('<')) {
    throw new Error('Meta ad creative requires a real page_id');
  }
  return graphPost(
    config,
    `${config.adAccountPath}/adcreatives`,
    { name, object_story_spec: spec },
    fetchImpl
  );
}

async function createAd(config, payload = {}, { fetchImpl = fetch } = {}) {
  if (!config || !config.configured) throw new Error('Meta Ads API credentials not configured');
  const status = String(payload.status || '').toUpperCase();
  if (status !== 'PAUSED') throw new Error('Meta ad submission is restricted to PAUSED status');
  const name = String(payload.name || '').trim();
  const adSetId = String(payload.adset_id || payload.adSetId || '').trim();
  const creativeId = String(payload.creative_id || payload.creativeId || '').trim();
  if (!name) throw new Error('Meta ad name required');
  if (!adSetId) throw new Error('Meta adset_id required');
  if (!creativeId) throw new Error('Meta creative_id required');
  return graphPost(
    config,
    `${config.adAccountPath}/ads`,
    {
      name,
      adset_id: adSetId,
      creative: { creative_id: creativeId },
      status: 'PAUSED',
    },
    fetchImpl
  );
}

module.exports = {
  DEFAULT_META_API_VERSION,
  REQUIRED_ENV,
  OPTIONAL_ENV,
  getMetaAdsConfig,
  safeMessage,
  readAccountSnapshot,
  readFundingDetails,
  readMinimumBudgets,
  discoverAdAccount,
  listAdAccounts,
  createCampaign,
  readCampaignState,
  readCampaignSpend,
  readTokenMetadata,
  evaluateMetaTokenHealth,
  mutateCampaignStatus,
  mutateCampaignBudget,
  normalizeCampaignRow,
  normalizeAdSetRow,
  normalizeAdRow,
  readAdSets,
  readAds,
  uploadAdImage,
  uploadAdVideo,
  createAdSet,
  createAdCreative,
  createAd,
};

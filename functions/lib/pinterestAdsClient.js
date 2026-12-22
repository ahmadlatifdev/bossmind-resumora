/**
 * Pinterest Ads API v5 read-only-first client.
 * Credentials come from Secret Manager/env and are never logged or returned.
 * Safe to import with missing credentials; no live calls or mutations occur.
 * Supports account snapshot, campaign/tag discovery and duplicate checks.
 * Campaign creation is intentionally disabled until account/tracking
 * verification and owner approval exist.
 */
'use strict';

const DEFAULT_PINTEREST_API_VERSION = 'v5';
const REQUIRED_ENV = Object.freeze(['PINTEREST_ACCESS_TOKEN', 'PINTEREST_AD_ACCOUNT_ID']);
const OPTIONAL_ENV = Object.freeze([
  'PINTEREST_API_VERSION',
  'PINTEREST_TAG_ID',
  'PINTEREST_CAPI_TOKEN',
  'PINTEREST_API_BASE',
]);
const MUTATION_SUPPORTED = false;
const MUTATION_BLOCK_REASON =
  'pinterest_paused_creation_requires_verified_account_and_owner_approval';

function safeMessage(err) {
  return String(err && err.message ? err.message : err || 'unknown')
    .replace(
      /(access_token|token|client_secret|authorization|refresh_token)\s*[=:]\s*\S+/gi,
      '$1=***'
    )
    .slice(0, 240);
}

function digitsOnly(value) {
  return String(value || '').replace(/\D/g, '');
}

function getPinterestAdsConfig(env = process.env) {
  const raw = Object.fromEntries(
    REQUIRED_ENV.concat(OPTIONAL_ENV).map((k) => [k, String(env[k] || '').trim()])
  );
  const missing = REQUIRED_ENV.filter((k) => !raw[k]);
  const apiVersion = /^v\d+$/.test(raw.PINTEREST_API_VERSION)
    ? raw.PINTEREST_API_VERSION
    : DEFAULT_PINTEREST_API_VERSION;
  return {
    configured: missing.length === 0,
    missing,
    accessToken: raw.PINTEREST_ACCESS_TOKEN,
    adAccountId: digitsOnly(raw.PINTEREST_AD_ACCOUNT_ID),
    tagId: digitsOnly(raw.PINTEREST_TAG_ID),
    capiToken: raw.PINTEREST_CAPI_TOKEN,
    apiVersion,
    apiBase: raw.PINTEREST_API_BASE || `https://api.pinterest.com/${apiVersion}`,
    mutationSupported: MUTATION_SUPPORTED,
  };
}

async function pinterestRequest(
  config,
  method,
  path,
  { body = null, query = null, fetchImpl = fetch } = {}
) {
  if (!config || !config.configured)
    throw new Error('Pinterest Ads API credentials not configured');
  const url = new URL(`${config.apiBase}/${String(path).replace(/^\/+/, '')}`);
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== '')
      url.searchParams.set(key, String(value));
  }
  const res = await fetchImpl(url.toString(), {
    method,
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body === null ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = String((data && (data.message || data.error || data.details)) || 'request_failed')
      .split(String(config.accessToken || '__no_token__'))
      .join('***')
      .slice(0, 180);
    throw new Error(`Pinterest Ads API HTTP ${res.status || 400}: ${msg}`);
  }
  return data;
}

function normalizeAccount(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || raw.ad_account_id || '');
  return {
    id,
    accountId: id,
    name: String(raw.name || ''),
    currency: String(raw.currency || '').toUpperCase(),
    country: String(raw.country || '').toUpperCase(),
    owner:
      raw.owner && typeof raw.owner === 'object'
        ? { id: raw.owner.id ? String(raw.owner.id) : null }
        : null,
    permissions: Array.isArray(raw.permissions) ? raw.permissions.map(String) : [],
    accountStatus: raw.account_status || raw.status || null,
    createdAt: raw.created_time || null,
    updatedAt: raw.updated_time || null,
  };
}

function normalizeCampaign(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: String(raw.id || ''),
    name: String(raw.name || ''),
    status: String(raw.status || 'UNKNOWN').toUpperCase(),
    objectiveType: String(raw.objective_type || raw.objectiveType || ''),
    budgetOptimizationGoal: raw.budget_optimization_goal || null,
    dailySpendCapMicros: raw.daily_spend_cap ?? null,
    lifetimeSpendCapMicros: raw.lifetime_spend_cap ?? null,
    startTime: raw.start_time ?? null,
    endTime: raw.end_time ?? null,
  };
}

async function readAdAccountSnapshot(config, fetchImpl = fetch) {
  const data = await pinterestRequest(config, 'GET', `ad_accounts/${config.adAccountId}`, {
    fetchImpl,
  });
  return normalizeAccount(data);
}

async function readCampaigns(config, fetchImpl = fetch) {
  const data = await pinterestRequest(
    config,
    'GET',
    `ad_accounts/${config.adAccountId}/campaigns`,
    {
      query: { page_size: 100 },
      fetchImpl,
    }
  );
  const items = Array.isArray(data.items) ? data.items : Array.isArray(data) ? data : [];
  return items.map(normalizeCampaign).filter((c) => c && c.id);
}

async function readConversionTags(config, fetchImpl = fetch) {
  try {
    const data = await pinterestRequest(
      config,
      'GET',
      `ad_accounts/${config.adAccountId}/conversion_tags`,
      { query: { page_size: 100 }, fetchImpl }
    );
    const items = Array.isArray(data.items) ? data.items : Array.isArray(data) ? data : [];
    return items.map((t) => ({
      id: String(t.id || ''),
      name: String(t.name || ''),
      status: t.status || null,
      configs: t.configs || null,
    }));
  } catch {
    return [];
  }
}

async function readLiveState(
  config,
  { campaignName = '', nowMs = Date.now(), fetchImpl = fetch } = {}
) {
  if (!config || !config.configured) {
    return {
      connected: false,
      configured: false,
      connectionStatus: 'NOT_CONFIGURED',
      tokenHealth: evaluatePinterestTokenHealth({ configured: false }),
      account: null,
      campaigns: [],
      conversionTags: [],
      campaignFound: false,
      campaign: null,
      matches: 0,
    };
  }
  try {
    const account = await readAdAccountSnapshot(config, fetchImpl);
    const campaigns = await readCampaigns(config, fetchImpl);
    const conversionTags = await readConversionTags(config, fetchImpl);
    const matches = campaignName ? campaigns.filter((c) => c.name === campaignName) : [];
    return {
      connected: true,
      configured: true,
      connectionStatus: 'CONNECTED_UNVERIFIED',
      tokenHealth: evaluatePinterestTokenHealth({ configured: true, tokenValid: true, nowMs }),
      account,
      campaigns,
      conversionTags,
      campaignFound: matches.length > 0,
      campaign: matches[0] || null,
      matches: matches.length,
      readOnly: true,
      mutationSupported: MUTATION_SUPPORTED,
      checkedAt: new Date(nowMs).toISOString(),
    };
  } catch (err) {
    const message = safeMessage(err);
    return {
      connected: false,
      configured: true,
      connectionStatus: 'CONNECTION_FAILED',
      error: message,
      tokenHealth: evaluatePinterestTokenHealth({
        configured: true,
        tokenValid: false,
        nowMs,
        error: message,
      }),
      account: null,
      campaigns: [],
      conversionTags: [],
      campaignFound: false,
      campaign: null,
      matches: 0,
      checkedAt: new Date(nowMs).toISOString(),
    };
  }
}

function evaluatePinterestTokenHealth({
  configured = false,
  tokenValid = null,
  nowMs = Date.now(),
  error = null,
} = {}) {
  if (!configured) {
    return {
      status: 'UNVERIFIED',
      valid: null,
      healthy: false,
      warnings: ['pinterest_token_not_configured'],
      checkedAt: new Date(nowMs).toISOString(),
      error: null,
    };
  }
  if (tokenValid === true) {
    return {
      status: 'VALID',
      valid: true,
      healthy: true,
      warnings: [],
      checkedAt: new Date(nowMs).toISOString(),
      error: null,
    };
  }
  return {
    status: tokenValid === false ? 'INVALID' : 'UNVERIFIED',
    valid: tokenValid === false ? false : null,
    healthy: false,
    warnings:
      tokenValid === false
        ? ['pinterest_api_auth_failed']
        : ['pinterest_token_metadata_unavailable'],
    checkedAt: new Date(nowMs).toISOString(),
    error: error || null,
  };
}

module.exports = {
  DEFAULT_PINTEREST_API_VERSION,
  REQUIRED_ENV,
  OPTIONAL_ENV,
  MUTATION_SUPPORTED,
  MUTATION_BLOCK_REASON,
  safeMessage,
  getPinterestAdsConfig,
  normalizeAccount,
  normalizeCampaign,
  readAdAccountSnapshot,
  readCampaigns,
  readConversionTags,
  readLiveState,
  evaluatePinterestTokenHealth,
};

/**
 * Microsoft Advertising (Bing Ads) API v13 read-only-first client.
 * Credentials come from Secret Manager/env and are never logged or returned.
 * Safe to import with missing credentials; no live calls or mutations occur.
 * Supports OAuth refresh-token exchange, active account lookup, read-only
 * campaign discovery and duplicate checks. Campaign creation is intentionally
 * disabled until account/tracking verification and owner approval exist.
 */
'use strict';

const DEFAULT_BING_API_VERSION = 'v13';
const REQUIRED_ENV = Object.freeze([
  'BING_ADS_CLIENT_ID',
  'BING_ADS_CLIENT_SECRET',
  'BING_ADS_REFRESH_TOKEN',
  'BING_ADS_DEVELOPER_TOKEN',
  'BING_ADS_CUSTOMER_ID',
  'BING_ADS_ACCOUNT_ID',
]);
const OPTIONAL_ENV = Object.freeze([
  'BING_UET_TAG_ID',
  'BING_ADS_API_VERSION',
  'BING_ADS_TOKEN_URL',
]);
const MUTATION_SUPPORTED = false;
const MUTATION_BLOCK_REASON = 'bing_paused_creation_requires_verified_account_and_owner_approval';

function safeMessage(err) {
  return String(err && err.message ? err.message : err || 'unknown')
    .replace(
      /(access_token|token|refresh_token|client_secret|developer_token|authorization)\s*[=:]\s*\S+/gi,
      '$1=***'
    )
    .slice(0, 240);
}

function getBingAdsConfig(env = process.env) {
  const raw = Object.fromEntries(
    REQUIRED_ENV.concat(OPTIONAL_ENV).map((k) => [k, String(env[k] || '').trim()])
  );
  const missing = REQUIRED_ENV.filter((k) => !raw[k]);
  const apiVersion = /^v\d+$/.test(raw.BING_ADS_API_VERSION)
    ? raw.BING_ADS_API_VERSION
    : DEFAULT_BING_API_VERSION;
  return {
    configured: missing.length === 0,
    missing,
    clientId: raw.BING_ADS_CLIENT_ID,
    clientSecret: raw.BING_ADS_CLIENT_SECRET,
    refreshToken: raw.BING_ADS_REFRESH_TOKEN,
    developerToken: raw.BING_ADS_DEVELOPER_TOKEN,
    customerId: raw.BING_ADS_CUSTOMER_ID,
    accountId: raw.BING_ADS_ACCOUNT_ID,
    uetTagId: raw.BING_UET_TAG_ID,
    apiVersion,
    tokenUrl:
      raw.BING_ADS_TOKEN_URL || 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    mutationSupported: MUTATION_SUPPORTED,
  };
}

async function exchangeRefreshToken(config, fetchImpl = fetch) {
  if (!config || !config.configured) throw new Error('Bing Ads API credentials not configured');
  const form = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: config.refreshToken,
    grant_type: 'refresh_token',
    scope: 'https://ads.microsoft.com/msads.manage offline_access',
  });
  const res = await fetchImpl(config.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const code = String(data.error || 'token_request_failed').slice(0, 80);
    throw new Error(`Bing OAuth token request failed HTTP ${res.status || 400}: ${code}`);
  }
  return {
    accessToken: String(data.access_token),
    expiresInSeconds: Number(data.expires_in) || null,
    tokenType: data.token_type || 'Bearer',
    scope: data.scope || null,
    refreshTokenRotated: Boolean(data.refresh_token),
  };
}

async function bingRestPost(config, url, body, accessToken, extraHeaders = {}, fetchImpl = fetch) {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      DeveloperToken: config.developerToken,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...extraHeaders,
    },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      data && (data.Message || data.message || data.error || data.Error)
        ? String(data.Message || data.message || data.error || data.Error)
        : 'request_failed';
    throw new Error(
      `Bing Ads API HTTP ${res.status || 400}: ${msg
        .split(String(config.developerToken || '__no_dev__'))
        .join('***')
        .split(String(accessToken || '__no_token__'))
        .join('***')
        .slice(0, 180)}`
    );
  }
  return data;
}

function normalizeAccount(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: String(raw.Id ?? raw.id ?? ''),
    name: String(raw.Name ?? raw.name ?? ''),
    number: String(raw.Number ?? raw.number ?? ''),
    currency: String(raw.CurrencyCode ?? raw.currencyCode ?? '').toUpperCase(),
    status: String(raw.AccountLifeCycleStatus ?? raw.accountLifeCycleStatus ?? 'UNKNOWN'),
    financialStatus: String(raw.AccountFinancialStatus ?? raw.accountFinancialStatus ?? 'UNKNOWN'),
    timeZone: String(raw.TimeZone ?? raw.timeZone ?? ''),
    countryCode: String(
      (raw.BusinessAddress &&
        (raw.BusinessAddress.CountryCode || raw.BusinessAddress.countryCode)) ||
        raw.CountryCode ||
        ''
    ).toUpperCase(),
    paymentMethodType: raw.PaymentMethodType ?? raw.paymentMethodType ?? null,
  };
}

async function readActiveAccounts(config, accessToken, fetchImpl = fetch) {
  const url = `https://clientcenter.api.bingads.microsoft.com/CustomerManagement/${config.apiVersion}/Accounts/Search`;
  const data = await bingRestPost(
    config,
    url,
    {
      Predicates: [{ Field: 'AccountLifeCycleStatus', Operator: 'Equals', Value: 'Active' }],
      PageInfo: { Index: 0, Size: 100 },
    },
    accessToken,
    {},
    fetchImpl
  );
  const rows = Array.isArray(data.Accounts) ? data.Accounts : [];
  return rows.map(normalizeAccount).filter((a) => a && a.id);
}

async function readCampaigns(config, accessToken, accountId, fetchImpl = fetch) {
  const url = `https://campaign.api.bingads.microsoft.com/CampaignManagement/${config.apiVersion}/Campaigns/QueryByAccountId`;
  const data = await bingRestPost(
    config,
    url,
    {
      AccountId: Number(accountId),
      CampaignType: 'Search',
      ReturnAdditionalFields: 'None',
    },
    accessToken,
    {
      CustomerId: String(config.customerId),
      CustomerAccountId: String(accountId),
    },
    fetchImpl
  );
  const rows = Array.isArray(data.Campaigns) ? data.Campaigns : [];
  return rows.map((c) => ({
    id: String(c.Id ?? c.id ?? ''),
    name: String(c.Name ?? c.name ?? ''),
    status: String(c.Status ?? c.status ?? 'UNKNOWN').toUpperCase(),
    campaignType: String(c.CampaignType ?? c.campaignType ?? 'Search'),
    dailyBudget: c.DailyBudget ?? c.dailyBudget ?? null,
    budgetType: c.BudgetType ?? c.budgetType ?? null,
    startDate: c.StartDate ?? c.startDate ?? null,
    endDate: c.EndDate ?? c.endDate ?? null,
    languages: Array.isArray(c.Languages) ? c.Languages : [],
    trackingUrlTemplate: c.TrackingUrlTemplate ?? c.trackingUrlTemplate ?? null,
  }));
}

/**
 * Read-only live snapshot: OAuth refresh -> accounts -> campaigns.
 * Throws safe errors; never returns tokens.
 */
async function readLiveState(
  config,
  { campaignName = '', nowMs = Date.now(), fetchImpl = fetch } = {}
) {
  if (!config || !config.configured) {
    return {
      connected: false,
      configured: false,
      connectionStatus: 'NOT_CONFIGURED',
      tokenHealth: evaluateBingTokenHealth({ configured: false }),
      account: null,
      campaigns: [],
      campaignFound: false,
      campaign: null,
      matches: 0,
    };
  }
  let token;
  try {
    token = await exchangeRefreshToken(config, fetchImpl);
  } catch (err) {
    return {
      connected: false,
      configured: true,
      connectionStatus: 'CONNECTION_FAILED',
      error: safeMessage(err),
      tokenHealth: evaluateBingTokenHealth({
        configured: true,
        tokenValid: false,
        error: safeMessage(err),
      }),
      account: null,
      campaigns: [],
      campaignFound: false,
      campaign: null,
      matches: 0,
    };
  }
  const tokenHealth = evaluateBingTokenHealth({
    configured: true,
    tokenValid: true,
    expiresInSeconds: token.expiresInSeconds,
    nowMs,
  });
  try {
    const accounts = await readActiveAccounts(config, token.accessToken, fetchImpl);
    const targetId = String(config.accountId || '').replace(/\D/g, '');
    const account =
      accounts.find((a) => String(a.id).replace(/\D/g, '') === targetId) ||
      (accounts.length === 1 ? accounts[0] : null);
    const campaigns = account
      ? await readCampaigns(config, token.accessToken, account.id, fetchImpl)
      : [];
    const matches = campaignName ? campaigns.filter((c) => c.name === campaignName) : [];
    return {
      connected: true,
      configured: true,
      connectionStatus: 'CONNECTED_UNVERIFIED',
      tokenHealth,
      account,
      accountsDiscovered: accounts.length,
      campaigns,
      campaignFound: matches.length > 0,
      campaign: matches[0] || null,
      matches: matches.length,
      readOnly: true,
      mutationSupported: MUTATION_SUPPORTED,
      checkedAt: new Date(nowMs).toISOString(),
    };
  } catch (err) {
    return {
      connected: false,
      configured: true,
      connectionStatus: 'CONNECTION_FAILED',
      error: safeMessage(err),
      tokenHealth,
      account: null,
      campaigns: [],
      campaignFound: false,
      campaign: null,
      matches: 0,
      checkedAt: new Date(nowMs).toISOString(),
    };
  }
}

function evaluateBingTokenHealth({
  configured = false,
  tokenValid = null,
  expiresInSeconds = null,
  nowMs = Date.now(),
  error = null,
} = {}) {
  if (!configured) {
    return {
      status: 'UNVERIFIED',
      valid: null,
      healthy: false,
      expiresAt: null,
      expiresInSeconds: null,
      warnings: ['bing_token_not_configured'],
      error: null,
    };
  }
  if (tokenValid === true) {
    const seconds = Number(expiresInSeconds);
    return {
      status: 'VALID',
      valid: true,
      healthy: true,
      expiresAt:
        Number.isFinite(seconds) && seconds > 0
          ? new Date(nowMs + seconds * 1000).toISOString()
          : null,
      expiresInSeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null,
      warnings: [],
      error: null,
    };
  }
  return {
    status: tokenValid === false ? 'INVALID' : 'UNVERIFIED',
    valid: tokenValid === false ? false : null,
    healthy: false,
    expiresAt: null,
    expiresInSeconds: null,
    warnings:
      tokenValid === false ? ['bing_oauth_refresh_failed'] : ['bing_token_metadata_unavailable'],
    error: error || null,
  };
}

module.exports = {
  DEFAULT_BING_API_VERSION,
  REQUIRED_ENV,
  OPTIONAL_ENV,
  MUTATION_SUPPORTED,
  MUTATION_BLOCK_REASON,
  safeMessage,
  getBingAdsConfig,
  exchangeRefreshToken,
  normalizeAccount,
  readActiveAccounts,
  readCampaigns,
  readLiveState,
  evaluateBingTokenHealth,
};

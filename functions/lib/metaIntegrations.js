/**
 * Meta integration readiness: token permission verification, Page/Instagram/
 * WhatsApp/Threads asset discovery, dedicated website dataset (Pixel) recovery/
 * creation without duplication, and CAPI configuration checks.
 *
 * Read-only by default. Website dataset creation is only performed when the
 * caller explicitly passes allowCreate:true after account verification. Tokens
 * are read from Secret Manager/env and are never returned, logged or included
 * in errors/status payloads.
 */
'use strict';

const DEFAULT_GRAPH_VERSION = 'v27.0';
const DEFAULT_THREADS_BASE = 'https://graph.threads.net/v1.0';
const ADS_SCOPES = Object.freeze(['ads_management', 'ads_read']);
const MESSAGING_SCOPES = Object.freeze([
  'business_management',
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_metadata',
  'pages_messaging',
  'instagram_basic',
  'instagram_manage_messages',
  'whatsapp_business_messaging',
  'whatsapp_business_management',
]);
const WEBSITE_DATASET_NAME = 'Resumora Website';

const REQUIRED_SECRET_NAMES = Object.freeze([
  'META_ADS_ACCESS_TOKEN',
  'META_AD_ACCOUNT_ID',
  'META_PIXEL_ID',
  'META_CAPI_TOKEN',
  'WHATSAPP_BUSINESS_ACCOUNT_ID',
  'WHATSAPP_ACCESS_TOKEN',
  'THREADS_ACCESS_TOKEN',
]);

function digitsOnly(value) {
  return String(value || '').replace(/\D/g, '');
}

function firstNonEmpty(env, keys) {
  for (const key of keys) {
    const value = String((env && env[key]) || '').trim();
    if (value) return value;
  }
  return '';
}

function safeMessage(err, tokens = []) {
  let text = String(err && err.message ? err.message : err || 'unknown');
  for (const token of tokens) {
    const value = String(token || '');
    if (value) text = text.split(value).join('***');
  }
  return text
    .replace(
      /(access_token|token|client_secret|appsecret_proof|authorization)\s*[=:]\s*\S+/gi,
      '$1=***'
    )
    .slice(0, 260);
}

function getMetaIntegrationConfig(env = process.env) {
  const graphVersion = /^v\d+\.\d+$/.test(String(env.META_API_VERSION || '').trim())
    ? String(env.META_API_VERSION).trim()
    : DEFAULT_GRAPH_VERSION;
  const adsToken = firstNonEmpty(env, ['META_ADS_ACCESS_TOKEN']);
  return {
    graphVersion,
    graphBase: `https://graph.facebook.com/${graphVersion}`,
    adsToken,
    adAccountId: digitsOnly(firstNonEmpty(env, ['META_AD_ACCOUNT_ID'])),
    appId: firstNonEmpty(env, ['META_APP_ID']),
    appSecret: firstNonEmpty(env, ['META_APP_SECRET']),
    businessId: firstNonEmpty(env, ['META_BUSINESS_ID', 'META_BUSINESS_PORTFOLIO_ID']),
    pageId: firstNonEmpty(env, ['META_PAGE_ID', 'FACEBOOK_PAGE_ID']),
    pageAccessToken: firstNonEmpty(env, ['META_PAGE_ACCESS_TOKEN', 'FACEBOOK_PAGE_ACCESS_TOKEN']),
    pixelId: digitsOnly(
      firstNonEmpty(env, ['META_PIXEL_ID', 'META_DATASET_ID', 'VITE_META_PIXEL_ID'])
    ),
    datasetId: digitsOnly(
      firstNonEmpty(env, ['META_DATASET_ID', 'META_PIXEL_ID', 'VITE_META_PIXEL_ID'])
    ),
    capiToken: firstNonEmpty(env, ['META_CAPI_TOKEN']),
    whatsappBusinessAccountId: digitsOnly(
      firstNonEmpty(env, ['WHATSAPP_BUSINESS_ACCOUNT_ID', 'META_WHATSAPP_BUSINESS_ACCOUNT_ID'])
    ),
    whatsappPhoneNumberId: digitsOnly(
      firstNonEmpty(env, ['WHATSAPP_PHONE_NUMBER_ID', 'META_WHATSAPP_PHONE_NUMBER_ID'])
    ),
    whatsappToken:
      firstNonEmpty(env, ['WHATSAPP_ACCESS_TOKEN', 'META_WHATSAPP_ACCESS_TOKEN']) || adsToken,
    whatsappVerifyToken: firstNonEmpty(env, ['WHATSAPP_VERIFY_TOKEN']),
    threadsUserId: firstNonEmpty(env, ['THREADS_USER_ID', 'META_THREADS_USER_ID']),
    threadsToken: firstNonEmpty(env, ['THREADS_ACCESS_TOKEN', 'META_THREADS_ACCESS_TOKEN']),
    threadsApiBase: firstNonEmpty(env, ['THREADS_API_BASE']) || DEFAULT_THREADS_BASE,
  };
}

async function graphRequest({
  baseUrl,
  path,
  token,
  method = 'GET',
  query = null,
  body = null,
  authMode = 'query',
  fetchImpl = fetch,
  tokensToRedact = [],
} = {}) {
  const url = new URL(`${String(baseUrl).replace(/\/+$/, '')}/${String(path).replace(/^\/+/, '')}`);
  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  const headers = { Accept: 'application/json' };
  let requestBody;
  if (method === 'GET') {
    if (token && authMode === 'query') url.searchParams.set('access_token', token);
    if (token && authMode === 'bearer') headers.Authorization = `Bearer ${token}`;
  } else {
    const form = new URLSearchParams();
    for (const [key, value] of Object.entries(body || {})) {
      if (value === undefined || value === null) continue;
      form.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
    }
    if (token && authMode === 'query') form.set('access_token', token);
    if (token && authMode === 'bearer') headers.Authorization = `Bearer ${token}`;
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    requestBody = form.toString();
  }
  const res = await fetchImpl(url.toString(), { method, headers, body: requestBody });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data && data.error)) {
    const raw = data && data.error ? data.error.message || 'request failed' : 'request failed';
    const code = data && data.error && data.error.code ? ` code=${data.error.code}` : '';
    throw new Error(
      `Meta Graph HTTP ${res.status || 400}${code}: ${safeMessage(raw, [token, ...tokensToRedact])}`
    );
  }
  return data;
}

async function debugTokenValue({ config = {}, token, fetchImpl = fetch } = {}) {
  const target = String(token || config.adsToken || '').trim();
  if (!target) {
    return {
      available: false,
      valid: false,
      reason: 'token_missing',
      scopes: [],
      adsPermissionsGranted: false,
    };
  }
  if (!config.appId || !config.appSecret) {
    return {
      available: false,
      valid: null,
      reason: 'app_credentials_missing',
      scopes: [],
      adsPermissionsGranted: false,
    };
  }
  try {
    const data = await graphRequest({
      baseUrl: config.graphBase,
      path: 'debug_token',
      token: `${config.appId}|${config.appSecret}`,
      query: { input_token: target },
      fetchImpl,
      tokensToRedact: [target, config.appSecret],
    });
    const d = data.data && typeof data.data === 'object' ? data.data : {};
    const scopes = Array.isArray(d.scopes) ? d.scopes.map(String) : [];
    const granular = Array.isArray(d.granular_scopes) ? d.granular_scopes : [];
    const granularByScope = {};
    for (const entry of granular) {
      if (!entry || !entry.scope) continue;
      granularByScope[String(entry.scope)] = Array.isArray(entry.target_ids)
        ? entry.target_ids.map(String)
        : [];
    }
    const adsPermissionsGranted = ADS_SCOPES.every((s) => scopes.includes(s));
    const accountKey = config.adAccountId ? `act_${config.adAccountId}` : '';
    const isSystemUser = String(d.type || '').toUpperCase() === 'SYSTEM_USER';
    const adsManagementEntry = granularByScope.ads_management;
    const adsManagementTargets = Array.isArray(adsManagementEntry) ? adsManagementEntry : null;
    // Meta returns system-user granular scopes without target_ids; access is
    // still proven separately by the live ad account read. For user tokens keep
    // the strict target check and treat explicit empty target lists as failure.
    let adAccountInGranular;
    if (!accountKey || !adsManagementTargets) adAccountInGranular = null;
    else if (isSystemUser && adsManagementTargets.length === 0) adAccountInGranular = null;
    else {
      adAccountInGranular = adsManagementTargets.some(
        (id) => id === accountKey || digitsOnly(id) === config.adAccountId
      );
    }
    return {
      available: true,
      valid: d.is_valid === true,
      type: d.type || null,
      isSystemUser,
      appId: d.app_id ? String(d.app_id) : null,
      userId: d.user_id ? String(d.user_id) : null,
      expiresAt: d.expires_at ? Number(d.expires_at) : null,
      dataAccessExpiresAt: d.data_access_expires_at ? Number(d.data_access_expires_at) : null,
      scopes,
      granularScopes: granularByScope,
      adsPermissionsGranted,
      adAccountInGranular,
      messagingScopes: MESSAGING_SCOPES.filter((s) => scopes.includes(s)),
      sufficientForOwnAccount:
        d.is_valid === true && adsPermissionsGranted && adAccountInGranular !== false,
      error: null,
    };
  } catch (err) {
    return {
      available: false,
      valid: false,
      reason: 'debug_token_failed',
      scopes: [],
      adsPermissionsGranted: false,
      sufficientForOwnAccount: false,
      error: safeMessage(err, [target, config.appSecret]),
    };
  }
}

async function readAdAccountAccess(config, { fetchImpl = fetch } = {}) {
  if (!config.adsToken || !config.adAccountId) {
    return { ok: false, blocked: 'meta_ads_credentials_missing', account: null };
  }
  try {
    const data = await graphRequest({
      baseUrl: config.graphBase,
      path: `act_${config.adAccountId}`,
      token: config.adsToken,
      query: {
        fields:
          'id,account_id,name,currency,account_status,timezone_name,min_daily_budget,spend_cap,amount_spent,balance,is_prepay_account,tax_id_status,business_country_code',
      },
      fetchImpl,
    });
    return {
      ok: true,
      blocked: null,
      account: {
        id: String(data.id || `act_${config.adAccountId}`),
        accountId: String(data.account_id || config.adAccountId),
        name: String(data.name || ''),
        currency: String(data.currency || '').toUpperCase(),
        accountStatus: data.account_status ?? null,
        timeZone: data.timezone_name || null,
        minDailyBudgetMinor:
          data.min_daily_budget !== undefined ? Number(data.min_daily_budget) : null,
        minDailyBudget:
          data.min_daily_budget !== undefined
            ? Math.round((Number(data.min_daily_budget) / 100) * 100) / 100
            : null,
        spendCap:
          data.spend_cap !== undefined
            ? Math.round((Number(data.spend_cap) / 100) * 100) / 100
            : null,
        amountSpent:
          data.amount_spent !== undefined
            ? Math.round((Number(data.amount_spent) / 100) * 100) / 100
            : null,
        balance:
          data.balance !== undefined ? Math.round((Number(data.balance) / 100) * 100) / 100 : null,
        isPrepayAccount: data.is_prepay_account === true,
        taxIdStatus: data.tax_id_status ?? null,
        businessCountryCode: data.business_country_code || null,
      },
    };
  } catch (err) {
    return {
      ok: false,
      blocked: 'meta_ad_account_access_unverified',
      account: null,
      error: safeMessage(err, [config.adsToken]),
    };
  }
}

function normalizePixel(row) {
  const r = row && typeof row === 'object' ? row : {};
  return {
    id: String(r.id || ''),
    name: String(r.name || ''),
    code: r.code ? String(r.code) : null,
    creationTime: r.creation_time || null,
    lastFiredTime: r.last_fired_time || null,
    isCreatedByBusiness: r.is_created_by_business === true,
  };
}

async function listWebsiteDatasets(config, { fetchImpl = fetch } = {}) {
  if (!config.adsToken || !config.adAccountId) {
    return { ok: false, blocked: 'meta_ads_credentials_missing', datasets: [] };
  }
  try {
    const data = await graphRequest({
      baseUrl: config.graphBase,
      path: `act_${config.adAccountId}/adspixels`,
      token: config.adsToken,
      query: {
        fields: 'id,name,code,creation_time,last_fired_time,is_created_by_business',
        limit: 100,
      },
      fetchImpl,
    });
    const rows = Array.isArray(data.data) ? data.data : [];
    return {
      ok: true,
      blocked: null,
      datasets: rows.map(normalizePixel).filter((p) => p.id),
    };
  } catch (err) {
    return {
      ok: false,
      blocked: 'meta_dataset_lookup_failed',
      datasets: [],
      error: safeMessage(err, [config.adsToken]),
    };
  }
}

/**
 * Recover the dedicated Resumora Website dataset if it exists. Never creates a
 * duplicate. Creation only when allowCreate:true and no same-name dataset exists.
 */
async function ensureWebsiteDataset({
  config,
  allowCreate = false,
  datasetName = WEBSITE_DATASET_NAME,
  fetchImpl = fetch,
} = {}) {
  const listed = await listWebsiteDatasets(config, { fetchImpl });
  if (!listed.ok) {
    return {
      ok: false,
      action: 'blocked',
      blocked: listed.blocked,
      error: listed.error || null,
      datasetId: config.adsToken && config.pixelId ? config.pixelId : null,
      datasetName,
      existingDatasets: listed.datasets || [],
    };
  }
  const targetLower = String(datasetName).toLowerCase();
  const matches = listed.datasets.filter((d) => d.name.toLowerCase() === targetLower);
  if (matches.length === 1) {
    return {
      ok: true,
      action: 'recovered',
      blocked: null,
      datasetId: matches[0].id,
      datasetName: matches[0].name,
      dataset: matches[0],
      duplicatePrevented: true,
      existingDatasets: listed.datasets,
    };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      action: 'ambiguous',
      blocked: 'multiple_resumora_website_datasets_found',
      datasetId: null,
      datasetName,
      matches,
      existingDatasets: listed.datasets,
    };
  }
  if (!allowCreate) {
    return {
      ok: false,
      action: 'not_created',
      blocked: 'meta_website_dataset_missing',
      datasetId: config.pixelId || null,
      datasetName,
      existingDatasets: listed.datasets,
    };
  }
  try {
    const created = await graphRequest({
      baseUrl: config.graphBase,
      path: `act_${config.adAccountId}/adspixels`,
      method: 'POST',
      token: config.adsToken,
      body: { name: datasetName },
      fetchImpl,
    });
    const createdId = String((created && (created.id || created.pixel_id)) || '');
    const after = await listWebsiteDatasets(config, { fetchImpl });
    const recovered = after.datasets
      ? after.datasets.find((d) => (createdId && d.id === createdId) || d.name === datasetName)
      : null;
    return {
      ok: Boolean(createdId || recovered),
      action: 'created',
      blocked: createdId || recovered ? null : 'meta_dataset_creation_readback_missing',
      datasetId: recovered ? recovered.id : createdId || null,
      datasetName,
      dataset: recovered || null,
      duplicatePrevented: true,
      existingDatasets: after.datasets || [],
    };
  } catch (err) {
    return {
      ok: false,
      action: 'creation_failed',
      blocked: 'meta_dataset_creation_failed',
      error: safeMessage(err, [config.adsToken]),
      datasetId: null,
      datasetName,
      existingDatasets: listed.datasets,
    };
  }
}

async function readPagesAndInstagram(config, { fetchImpl = fetch } = {}) {
  const token = config.adsToken || config.pageAccessToken;
  if (!token) {
    return { ok: false, blocked: 'meta_ads_credentials_missing', pages: [] };
  }
  const fields =
    'id,name,instagram_business_account{id,username,name},connected_whatsapp_business_account{id,name}';
  const rows = [];
  let source = 'me_accounts';
  let primaryError = null;
  try {
    const data = await graphRequest({
      baseUrl: config.graphBase,
      path: 'me/accounts',
      token,
      query: { fields, limit: 100 },
      fetchImpl,
    });
    if (Array.isArray(data.data)) rows.push(...data.data);
  } catch (err) {
    primaryError = err;
  }
  // System-user tokens commonly have no /me/accounts edge; business-owned
  // Pages are still discoverable with business_management via owned_pages.
  if (!rows.length && config.businessId) {
    try {
      const data = await graphRequest({
        baseUrl: config.graphBase,
        path: `${config.businessId}/owned_pages`,
        token,
        query: { fields, limit: 100 },
        fetchImpl,
      });
      if (Array.isArray(data.data) && data.data.length > 0) {
        rows.push(...data.data);
        source = 'business_owned_pages';
      }
    } catch (err) {
      if (!rows.length && primaryError) {
        return {
          ok: false,
          blocked: 'meta_pages_lookup_failed',
          pages: [],
          source: null,
          error: safeMessage(primaryError, [token]),
        };
      }
      if (!rows.length) {
        return {
          ok: false,
          blocked: 'meta_pages_lookup_failed',
          pages: [],
          source: null,
          error: safeMessage(err, [token]),
        };
      }
    }
  }
  if (!rows.length && primaryError) {
    return {
      ok: false,
      blocked: 'meta_pages_lookup_failed',
      pages: [],
      source: null,
      error: safeMessage(primaryError, [token]),
    };
  }
  const pages = rows.map((row) => ({
    id: String(row.id || ''),
    name: String(row.name || ''),
    instagramBusinessAccount:
      row.instagram_business_account && row.instagram_business_account.id
        ? {
            id: String(row.instagram_business_account.id),
            username: row.instagram_business_account.username || null,
            name: row.instagram_business_account.name || null,
          }
        : null,
    connectedWhatsAppBusinessAccount:
      row.connected_whatsapp_business_account && row.connected_whatsapp_business_account.id
        ? {
            id: String(row.connected_whatsapp_business_account.id),
            name: row.connected_whatsapp_business_account.name || null,
          }
        : null,
  }));
  return {
    ok: true,
    blocked: null,
    pages: pages.filter((p) => p.id),
    pageConfigured: pages.some((p) => p.id === String(config.pageId || '')),
    instagramConnected: pages.some((p) => Boolean(p.instagramBusinessAccount)),
    source,
  };
}

async function verifyWhatsAppMessaging(config, { fetchImpl = fetch } = {}) {
  const missing = [];
  if (!config.whatsappToken) missing.push('WHATSAPP_ACCESS_TOKEN');
  if (!config.whatsappBusinessAccountId) missing.push('WHATSAPP_BUSINESS_ACCOUNT_ID');
  if (missing.length) {
    return {
      configured: false,
      connected: false,
      verified: false,
      blocked: 'whatsapp_messaging_credentials_missing',
      missing,
      businessAccount: null,
      phoneNumbers: [],
      verifiedPhoneNumbers: [],
      error: null,
    };
  }
  try {
    const business = await graphRequest({
      baseUrl: config.graphBase,
      path: config.whatsappBusinessAccountId,
      token: config.whatsappToken,
      query: { fields: 'id,name,currency,account_review_status,message_template_namespace' },
      fetchImpl,
    });
    const phones = await graphRequest({
      baseUrl: config.graphBase,
      path: `${config.whatsappBusinessAccountId}/phone_numbers`,
      token: config.whatsappToken,
      query: {
        fields:
          'id,display_phone_number,verified_name,quality_rating,code_verification_status,platform_type,status',
        limit: 100,
      },
      fetchImpl,
    });
    const phoneNumbers = (Array.isArray(phones.data) ? phones.data : []).map((p) => ({
      id: String(p.id || ''),
      displayPhoneNumber: p.display_phone_number || null,
      verifiedName: p.verified_name || null,
      qualityRating: p.quality_rating || null,
      codeVerificationStatus: p.code_verification_status || null,
      platformType: p.platform_type || null,
      status: p.status || null,
    }));
    const verifiedPhoneNumbers = phoneNumbers.filter(
      (p) => String(p.codeVerificationStatus || '').toUpperCase() === 'VERIFIED'
    );
    return {
      configured: true,
      connected: true,
      verified: phoneNumbers.length > 0,
      blocked: phoneNumbers.length > 0 ? null : 'whatsapp_no_phone_numbers',
      missing: [],
      businessAccount: {
        id: String(business.id || config.whatsappBusinessAccountId),
        name: String(business.name || ''),
        currency: String(business.currency || '').toUpperCase() || null,
        accountReviewStatus: business.account_review_status || null,
        messageTemplateNamespace: business.message_template_namespace || null,
      },
      phoneNumbers,
      verifiedPhoneNumbers,
      tokenDebug: await debugTokenValue({
        config,
        token: config.whatsappToken,
        fetchImpl,
      }),
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      verified: false,
      blocked: 'whatsapp_messaging_api_unverified',
      missing: [],
      businessAccount: null,
      phoneNumbers: [],
      verifiedPhoneNumbers: [],
      error: safeMessage(err, [config.whatsappToken]),
    };
  }
}

async function verifyThreadsAccount(config, { fetchImpl = fetch } = {}) {
  if (!config.threadsToken) {
    return {
      configured: false,
      connected: false,
      verified: false,
      blocked: 'threads_credentials_missing',
      missing: ['THREADS_ACCESS_TOKEN'],
      profile: null,
      error: null,
    };
  }
  try {
    const data = await graphRequest({
      baseUrl: config.threadsApiBase,
      path: config.threadsUserId || 'me',
      token: config.threadsToken,
      authMode: 'bearer',
      query: {
        fields: 'id,username,threads_profile_picture_url,biography',
      },
      fetchImpl,
    });
    const id = String(data.id || '');
    const matched =
      !config.threadsUserId ||
      id === String(config.threadsUserId) ||
      String(data.username || '') === config.threadsUserId;
    return {
      configured: true,
      connected: Boolean(id && matched),
      verified: Boolean(id && matched),
      blocked: id && matched ? null : 'threads_account_mismatch',
      missing: [],
      profile: id
        ? {
            id,
            username: data.username || null,
            biography: data.biography || null,
            profilePictureUrl: data.threads_profile_picture_url || null,
          }
        : null,
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      verified: false,
      blocked: 'threads_api_unverified',
      missing: [],
      profile: null,
      error: safeMessage(err, [config.threadsToken]),
    };
  }
}

function missingSecretNames(env = process.env) {
  const config = getMetaIntegrationConfig(env);
  const missing = [];
  if (!config.adsToken) missing.push('META_ADS_ACCESS_TOKEN');
  if (!config.adAccountId) missing.push('META_AD_ACCOUNT_ID');
  if (!config.pixelId) missing.push('META_PIXEL_ID');
  if (!config.capiToken) missing.push('META_CAPI_TOKEN');
  if (!config.whatsappBusinessAccountId || !config.whatsappToken) {
    if (!config.whatsappBusinessAccountId) missing.push('WHATSAPP_BUSINESS_ACCOUNT_ID');
    if (!config.whatsappToken) missing.push('WHATSAPP_ACCESS_TOKEN');
  }
  if (!config.threadsToken) missing.push('THREADS_ACCESS_TOKEN');
  if (!config.pageId) missing.push('META_PAGE_ID');
  return [...new Set(missing)];
}

/**
 * Full read-only integration discovery used by the central sync/dashboard.
 * Never creates datasets or mutates any Meta asset.
 */
async function discoverMetaIntegrations({
  env = process.env,
  fetchImpl = fetch,
  nowMs = Date.now(),
} = {}) {
  const config = getMetaIntegrationConfig(env);
  const blockers = [];
  const tokenDebug = await debugTokenValue({ config, token: config.adsToken, fetchImpl });
  const adAccountAccess = await readAdAccountAccess(config, { fetchImpl });
  if (!config.adsToken || !config.adAccountId) blockers.push('meta_ads_credentials_missing');
  else {
    if (!tokenDebug.valid) blockers.push('meta_ads_token_invalid');
    else if (!tokenDebug.adsPermissionsGranted) blockers.push('meta_ads_permissions_insufficient');
    if (!adAccountAccess.ok) blockers.push('meta_ad_account_access_unverified');
  }
  const datasetListing = await ensureWebsiteDataset({
    config,
    allowCreate: false,
    fetchImpl,
  });
  let datasets = datasetListing.existingDatasets || [];
  let datasetId = datasetListing.datasetId || config.datasetId || null;
  let datasetAction = datasetListing.action || 'blocked';
  if (!datasetId && config.adsToken && config.adAccountId) {
    const listed = await listWebsiteDatasets(config, { fetchImpl });
    datasets = listed.datasets || [];
  }
  // If configured dataset ID exists in the account, keep it authoritative.
  const configuredPixelMatch = config.pixelId
    ? datasets.find((d) => d.id === config.pixelId)
    : null;
  if (configuredPixelMatch) datasetId = configuredPixelMatch.id;

  const pages = await readPagesAndInstagram(config, { fetchImpl });
  const whatsapp = await verifyWhatsAppMessaging(config, { fetchImpl });
  const threads = await verifyThreadsAccount(config, { fetchImpl });
  const pixelConfigured = Boolean(datasetId && /^\d{10,20}$/.test(String(datasetId)));
  const capiConfigured = Boolean(pixelConfigured && config.capiToken);

  if (!pixelConfigured) blockers.push('meta_pixel_not_configured');
  if (!capiConfigured) blockers.push('meta_capi_not_configured');
  if (!whatsapp.verified) blockers.push(whatsapp.blocked || 'whatsapp_messaging_not_verified');
  if (!threads.connected) blockers.push(threads.blocked || 'threads_not_connected');
  if (pages.ok) {
    if (!pages.pages.length) blockers.push('meta_page_not_linked');
    else if (config.pageId && !pages.pageConfigured) blockers.push('meta_page_id_mismatch');
    if (!pages.instagramConnected) blockers.push('instagram_business_account_not_linked');
  } else {
    blockers.push(pages.blocked || 'meta_pages_lookup_failed');
  }

  const missingSecrets = missingSecretNames(env);
  return {
    checkedAt: new Date(nowMs).toISOString(),
    configured: Boolean(config.adsToken && config.adAccountId),
    status: blockers.length === 0 ? 'VERIFIED' : 'BLOCKED',
    blockers: [...new Set(blockers)],
    missingSecrets,
    tokenPermissions: {
      valid: tokenDebug.valid,
      type: tokenDebug.type || null,
      systemUser: tokenDebug.isSystemUser === true,
      scopes: tokenDebug.scopes || [],
      adsPermissionsGranted: tokenDebug.adsPermissionsGranted === true,
      adAccountInGranular: tokenDebug.adAccountInGranular ?? null,
      sufficientForOwnAccount: tokenDebug.sufficientForOwnAccount === true,
      messagingScopes: tokenDebug.messagingScopes || [],
      expiresAt: tokenDebug.expiresAt || null,
      error: tokenDebug.error || null,
    },
    adAccount: adAccountAccess.account,
    adAccountAccessOk: adAccountAccess.ok,
    adAccountError: adAccountAccess.error || null,
    websiteDataset: {
      id: datasetId,
      name: WEBSITE_DATASET_NAME,
      action: datasetListing.action,
      configured: pixelConfigured,
      recoveredExisting: datasetListing.action === 'recovered',
      duplicatePrevented: datasetListing.duplicatePrevented === true,
      datasets,
    },
    pixels: datasets,
    capi: {
      configured: capiConfigured,
      datasetId: datasetId || null,
      tokenConfigured: Boolean(config.capiToken),
      endpointVersion: config.graphVersion,
    },
    pages: pages.pages,
    pagesOk: pages.ok,
    pagesError: pages.error || null,
    pagesSource: pages.source || null,
    pageConfigured: config.pageId || null,
    whatsapp,
    threads,
    secretsConfigured: {
      META_ADS_ACCESS_TOKEN: Boolean(config.adsToken),
      META_AD_ACCOUNT_ID: Boolean(config.adAccountId),
      META_PIXEL_ID: Boolean(config.pixelId),
      META_CAPI_TOKEN: Boolean(config.capiToken),
      WHATSAPP_BUSINESS_ACCOUNT_ID: Boolean(config.whatsappBusinessAccountId),
      WHATSAPP_ACCESS_TOKEN: Boolean(config.whatsappToken),
      THREADS_ACCESS_TOKEN: Boolean(config.threadsToken),
      META_PAGE_ID: Boolean(config.pageId),
    },
  };
}

module.exports = {
  DEFAULT_GRAPH_VERSION,
  DEFAULT_THREADS_BASE,
  ADS_SCOPES,
  MESSAGING_SCOPES,
  WEBSITE_DATASET_NAME,
  REQUIRED_SECRET_NAMES,
  digitsOnly,
  safeMessage,
  getMetaIntegrationConfig,
  graphRequest,
  debugTokenValue,
  readAdAccountAccess,
  listWebsiteDatasets,
  ensureWebsiteDataset,
  readPagesAndInstagram,
  verifyWhatsAppMessaging,
  verifyThreadsAccount,
  missingSecretNames,
  discoverMetaIntegrations,
};

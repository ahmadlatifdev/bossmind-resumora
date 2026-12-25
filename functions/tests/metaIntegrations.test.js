'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getMetaIntegrationConfig,
  debugTokenValue,
  ensureWebsiteDataset,
  readPagesAndInstagram,
  verifyWhatsAppMessaging,
  verifyThreadsAccount,
  discoverMetaIntegrations,
  safeMessage,
} = require('../lib/metaIntegrations');

const ENV = {
  META_ADS_ACCESS_TOKEN: 'ads-token-secret',
  META_AD_ACCOUNT_ID: '1362945322265533',
  META_APP_ID: '2667063943813628',
  META_APP_SECRET: 'app-secret',
  META_PIXEL_ID: '123456789012345',
  META_CAPI_TOKEN: 'capi-secret',
  META_PAGE_ID: '111222333',
  WHATSAPP_BUSINESS_ACCOUNT_ID: '999888777',
  WHATSAPP_ACCESS_TOKEN: 'wa-secret',
  THREADS_ACCESS_TOKEN: 'threads-secret',
  THREADS_USER_ID: '777666555',
};

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

test('Meta integration config reads required secrets and never exposes them in errors', () => {
  const cfg = getMetaIntegrationConfig(ENV);
  assert.equal(cfg.adAccountId, '1362945322265533');
  assert.equal(cfg.pixelId, '123456789012345');
  assert.equal(cfg.threadsUserId, '777666555');
  assert.equal(cfg.whatsappBusinessAccountId, '999888777');
  assert.equal(
    safeMessage(new Error('token ads-token-secret failed'), ['ads-token-secret']).includes(
      'ads-token-secret'
    ),
    false
  );
  assert.equal(safeMessage(new Error('access_token=abc')).includes('abc'), false);

  const missing = getMetaIntegrationConfig({});
  assert.equal(missing.adsToken, '');
  assert.equal(missing.adAccountId, '');
});

test('debug token verifies ads_management/ads_read scopes and own ad account granular target', async () => {
  const cfg = getMetaIntegrationConfig(ENV);
  const fetchImpl = async (url) => {
    assert.ok(String(url).includes('/debug_token'));
    assert.ok(String(url).includes('input_token=ads-token-secret'));
    return jsonResponse({
      data: {
        is_valid: true,
        type: 'USER',
        app_id: '2667063943813628',
        user_id: '555',
        expires_at: 1900000000,
        scopes: ['ads_management', 'ads_read', 'business_management', 'pages_messaging'],
        granular_scopes: [
          { scope: 'ads_management', target_ids: ['act_1362945322265533'] },
          { scope: 'ads_read', target_ids: ['act_1362945322265533'] },
        ],
      },
    });
  };
  const result = await debugTokenValue({ config: cfg, token: cfg.adsToken, fetchImpl });
  assert.equal(result.valid, true);
  assert.equal(result.adsPermissionsGranted, true);
  assert.equal(result.adAccountInGranular, true);
  assert.equal(result.sufficientForOwnAccount, true);
  assert.ok(result.messagingScopes.includes('pages_messaging'));
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('ads-token-secret'), false);
  assert.equal(serialized.includes('app-secret'), false);
});

test('debug token treats SYSTEM_USER granular scopes without target_ids as sufficient', async () => {
  const cfg = getMetaIntegrationConfig(ENV);
  const fetchImpl = async () =>
    jsonResponse({
      data: {
        is_valid: true,
        type: 'SYSTEM_USER',
        app_id: '2667063943813628',
        user_id: '122098472811595484',
        expires_at: 0,
        scopes: ['ads_management', 'ads_read', 'business_management', 'public_profile'],
        granular_scopes: [
          { scope: 'ads_management' },
          { scope: 'ads_read' },
          { scope: 'business_management' },
        ],
      },
    });
  const result = await debugTokenValue({ config: cfg, token: cfg.adsToken, fetchImpl });
  assert.equal(result.valid, true);
  assert.equal(result.type, 'SYSTEM_USER');
  assert.equal(result.isSystemUser, true);
  assert.equal(result.adsPermissionsGranted, true);
  assert.equal(result.adAccountInGranular, null);
  assert.equal(result.sufficientForOwnAccount, true);
});

test('pages discovery falls back to business owned_pages when me/accounts is empty', async () => {
  const cfg = getMetaIntegrationConfig({
    ...ENV,
    META_BUSINESS_ID: '1846537562512056',
    FACEBOOK_PAGE_ID: '111222333',
    META_PAGE_ID: '',
  });
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('/me/accounts')) return jsonResponse({ data: [] });
    if (u.includes('/1846537562512056/owned_pages')) {
      return jsonResponse({ data: [{ id: '111222333', name: 'Resumora' }] });
    }
    throw new Error('unexpected ' + u);
  };
  const result = await readPagesAndInstagram(cfg, { fetchImpl });
  assert.equal(result.ok, true);
  assert.equal(result.source, 'business_owned_pages');
  assert.equal(result.pages.length, 1);
  assert.equal(result.pages[0].id, '111222333');
  assert.equal(result.pageConfigured, true);
  assert.equal(result.instagramConnected, false);
});

test('debug token flags missing ads scopes or wrong account target', async () => {
  const cfg = getMetaIntegrationConfig(ENV);
  const fetchImpl = async () =>
    jsonResponse({
      data: {
        is_valid: true,
        scopes: ['ads_read'],
        granular_scopes: [{ scope: 'ads_read', target_ids: ['act_1'] }],
      },
    });
  const result = await debugTokenValue({ config: cfg, fetchImpl });
  assert.equal(result.valid, true);
  assert.equal(result.adsPermissionsGranted, false);
  assert.equal(result.sufficientForOwnAccount, false);
});

test('website dataset recovers existing Resumora Website pixel and prevents duplicates', async () => {
  const cfg = getMetaIntegrationConfig(ENV);
  let creates = 0;
  const fetchImpl = async (url, opts = {}) => {
    assert.ok(String(url).includes('/act_1362945322265533/adspixels'));
    if (opts.method === 'POST') {
      creates += 1;
      assert.ok(String(opts.body).includes('Resumora+Website'));
      return jsonResponse({ id: '555555555555555' });
    }
    return jsonResponse({
      data: [
        {
          id: '123456789012345',
          name: 'Resumora Website',
          code: 'abc',
          is_created_by_business: true,
        },
        { id: '999', name: 'Old Pixel', is_created_by_business: true },
      ],
    });
  };
  const recovered = await ensureWebsiteDataset({ config: cfg, fetchImpl });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.action, 'recovered');
  assert.equal(recovered.datasetId, '123456789012345');
  assert.equal(recovered.duplicatePrevented, true);
  assert.equal(creates, 0);
});

test('website dataset creation only when allowCreate and no same-name dataset exists', async () => {
  const cfg = getMetaIntegrationConfig({ ...ENV, META_PIXEL_ID: '' });
  let creates = 0;
  let rows = [{ id: '999', name: 'Other Pixel', is_created_by_business: true }];
  const fetchImpl = async (url, opts = {}) => {
    if (opts.method === 'POST') {
      creates += 1;
      rows = [...rows, { id: '555555555555555', name: 'Resumora Website' }];
      return jsonResponse({ id: '555555555555555' });
    }
    return jsonResponse({ data: rows });
  };
  const noCreate = await ensureWebsiteDataset({ config: cfg, fetchImpl, allowCreate: false });
  assert.equal(noCreate.ok, false);
  assert.equal(noCreate.action, 'not_created');
  assert.equal(creates, 0);

  const created = await ensureWebsiteDataset({ config: cfg, fetchImpl, allowCreate: true });
  assert.equal(created.ok, true);
  assert.equal(created.action, 'created');
  assert.equal(created.datasetId, '555555555555555');
  assert.equal(creates, 1);

  const second = await ensureWebsiteDataset({ config: cfg, fetchImpl, allowCreate: true });
  assert.equal(second.action, 'recovered');
  assert.equal(creates, 1);
});

test('WhatsApp messaging verification reads WABA and phone numbers without sending messages', async () => {
  const cfg = getMetaIntegrationConfig(ENV);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    assert.ok(String(url).includes('access_token=wa-secret'));
    if (String(url).includes('/phone_numbers')) {
      return jsonResponse({
        data: [
          {
            id: '444555666',
            display_phone_number: '+1 555 0100',
            verified_name: 'Resumora',
            quality_rating: 'GREEN',
            code_verification_status: 'VERIFIED',
            platform_type: 'CLOUD_API',
            status: 'CONNECTED',
          },
        ],
      });
    }
    if (String(url).includes('/debug_token')) {
      return jsonResponse({ data: { is_valid: true, scopes: ['whatsapp_business_messaging'] } });
    }
    return jsonResponse({
      id: '999888777',
      name: 'Resumora WhatsApp',
      currency: 'USD',
      account_review_status: 'APPROVED',
    });
  };
  const result = await verifyWhatsAppMessaging(cfg, { fetchImpl });
  assert.equal(result.configured, true);
  assert.equal(result.connected, true);
  assert.equal(result.verified, true);
  assert.equal(result.businessAccount.accountReviewStatus, 'APPROVED');
  assert.equal(result.verifiedPhoneNumbers.length, 1);
  assert.equal(calls.length, 3);
  assert.equal(JSON.stringify(result).includes('wa-secret'), false);
});

test('Threads account verification uses Threads API bearer token and detects id mismatch', async () => {
  const cfg = getMetaIntegrationConfig(ENV);
  const fetchImpl = async (url, opts) => {
    assert.ok(String(url).startsWith('https://graph.threads.net/v1.0/777666555'));
    assert.equal(opts.headers.Authorization, 'Bearer threads-secret');
    return jsonResponse({ id: '777666555', username: 'resumora', biography: 'Resume tools' });
  };
  const ok = await verifyThreadsAccount(cfg, { fetchImpl });
  assert.equal(ok.connected, true);
  assert.equal(ok.verified, true);
  assert.equal(ok.profile.username, 'resumora');

  const mismatch = await verifyThreadsAccount(cfg, {
    fetchImpl: async () => jsonResponse({ id: '111', username: 'other' }),
  });
  assert.equal(mismatch.connected, false);
  assert.equal(mismatch.blocked, 'threads_account_mismatch');
});

test('discoverMetaIntegrations reports blockers and assets with no secrets', async () => {
  const cfg = getMetaIntegrationConfig(ENV);
  const fetchImpl = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('/debug_token')) {
      return jsonResponse({
        data: {
          is_valid: true,
          scopes: ['ads_management', 'ads_read', 'pages_show_list', 'business_management'],
          granular_scopes: [
            { scope: 'ads_management', target_ids: ['act_1362945322265533'] },
            { scope: 'ads_read', target_ids: ['act_1362945322265533'] },
          ],
        },
      });
    }
    if (u.includes('/adspixels')) {
      return jsonResponse({
        data: [{ id: '123456789012345', name: 'Resumora Website', is_created_by_business: true }],
      });
    }
    if (u.includes('/me/accounts')) {
      return jsonResponse({
        data: [
          {
            id: '111222333',
            name: 'Resumora',
            instagram_business_account: { id: '222333444', username: 'resumora' },
          },
        ],
      });
    }
    if (u.includes('/phone_numbers')) {
      return jsonResponse({
        data: [
          {
            id: '444555666',
            code_verification_status: 'VERIFIED',
            display_phone_number: '+1 555 0100',
            verified_name: 'Resumora',
          },
        ],
      });
    }
    if (u.startsWith('https://graph.threads.net')) {
      return jsonResponse({ id: '777666555', username: 'resumora' });
    }
    if (u.includes('/act_1362945322265533')) {
      return jsonResponse({
        id: 'act_1362945322265533',
        account_id: '1362945322265533',
        name: 'Resumora Ads',
        currency: 'USD',
        account_status: 1,
        timezone_name: 'America/Toronto',
        min_daily_budget: 500,
      });
    }
    if (u.includes('/999888777')) {
      return jsonResponse({
        id: '999888777',
        name: 'Resumora WhatsApp',
        currency: 'USD',
        account_review_status: 'APPROVED',
      });
    }
    throw new Error('unexpected ' + u + ' token=' + cfg.adsToken);
  };
  const result = await discoverMetaIntegrations({ env: ENV, fetchImpl, nowMs: 1000 });
  assert.equal(result.status, 'VERIFIED');
  assert.deepEqual(result.blockers, []);
  assert.equal(result.adAccount.currency, 'USD');
  assert.equal(result.adAccount.accountId, '1362945322265533');
  assert.equal(result.websiteDataset.id, '123456789012345');
  assert.equal(result.websiteDataset.action, 'recovered');
  assert.equal(result.websiteDataset.recoveredExisting, true);
  assert.equal(result.capi.configured, true);
  assert.equal(result.whatsapp.verifiedPhoneNumbers.length, 1);
  assert.equal(result.threads.profile.username, 'resumora');
  assert.equal(result.tokenPermissions.sufficientForOwnAccount, true);
  const serialized = JSON.stringify(result);
  for (const secret of [
    'ads-token-secret',
    'app-secret',
    'capi-secret',
    'wa-secret',
    'threads-secret',
  ]) {
    assert.equal(serialized.includes(secret), false);
  }
});

test('discoverMetaIntegrations with missing secrets is blocked and never calls Meta', async () => {
  let calls = 0;
  const result = await discoverMetaIntegrations({
    env: {},
    fetchImpl: async () => {
      calls += 1;
      throw new Error('should not call');
    },
    nowMs: 1000,
  });
  assert.equal(calls, 0);
  assert.equal(result.status, 'BLOCKED');
  assert.ok(result.blockers.includes('meta_ads_credentials_missing'));
  assert.ok(result.blockers.includes('meta_pixel_not_configured'));
  assert.ok(result.blockers.includes('meta_capi_not_configured'));
  assert.ok(result.blockers.includes('whatsapp_messaging_credentials_missing'));
  assert.ok(result.blockers.includes('threads_credentials_missing'));
  assert.equal(result.missingSecrets.includes('META_ADS_ACCESS_TOKEN'), true);
});

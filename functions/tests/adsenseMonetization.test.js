'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const adsense = require('../lib/adsenseMonetization');

function makeFakeDb() {
  const store = new Map();
  return {
    store,
    collection(name) {
      return {
        doc(id) {
          const key = `${name}/${id}`;
          return {
            async get() {
              return { exists: store.has(key), data: () => store.get(key) };
            },
            async set(value, opts = {}) {
              store.set(key, opts.merge ? { ...(store.get(key) || {}), ...value } : { ...value });
              return {};
            },
          };
        },
      };
    },
  };
}

const READY_ELEGANCYART = {
  ownerApproved: true,
  siteVerified: true,
  adsTxtPresent: true,
  publisherCodePresent: true,
  consentManagementVerified: true,
};

test('AdSense status reuses existing publisher and never claims approval, delivery or revenue', () => {
  const status = adsense.getAdsenseMonetizationStatus();
  assert.equal(status.publisher.id, 'pub-4012521753139352');
  assert.equal(status.publisher.newAdSenseAccountAllowed, false);
  assert.equal(status.publisher.accountReuseOnly, true);
  assert.equal(status.approvalStatus, 'UNVERIFIED_GOOGLE_LOGIN_REQUIRED');
  assert.equal(status.reviewStatus, 'UNVERIFIED_GOOGLE_LOGIN_REQUIRED');
  assert.equal(status.publisherOwnershipStatus, 'UNVERIFIED_GOOGLE_LOGIN_REQUIRED');
  assert.equal(status.websiteConnectionStatus, 'NOT_SERVING_PUBLIC_HTTPS');
  assert.equal(status.publisherCodeStatus, 'NOT_FOUND_IN_ACCESSIBLE_SOURCES');
  assert.equal(status.adsTxtStatus, 'MISSING_OR_UNREACHABLE');
  assert.equal(status.adDeliveryStatus, 'NOT_OBSERVED_WEBSITE_UNREACHABLE');
  assert.equal(status.revenueReportingStatus, 'NOT_VERIFIED_NO_REPORT_IMPORTED');
  assert.equal(status.liveAdsEnabled, false);
  assert.equal(status.autoAdsEnabled, false);
  assert.equal(status.googleAdsPaidCampaignsTouched, false);
  assert.equal(
    status.financialClassification,
    'revenue_generating_service_separate_from_paid_google_ads'
  );
  assert.equal(adsense.ADS_TXT_LINE, 'google.com, pub-4012521753139352, DIRECT, f08c47fec0942fa0');
  assert.equal(adsense.ADS_TXT_CONTENT.includes(adsense.ADS_TXT_LINE), true);
  assert.equal(status.evidence.publicWebsite.apexDnsARecord, false);
  assert.equal(status.evidence.publicWebsite.wwwHttpStatus, 404);
  assert.equal(status.evidence.publicWebsite.wwwTlsCertificateValid, false);
  assert.equal(status.evidence.ownerReportedDashboard.independentlyVerified, false);
});

test('Per-project AdSense policies protect Resumora paid pages, children and investment divisions', () => {
  const policies = Object.fromEntries(
    adsense.PROJECT_ADSENSE_POLICIES.map((p) => [p.projectId, p])
  );
  assert.equal(policies.elegancyart.adsenseEligible, true);
  assert.equal(policies.elegancyart.ownerApproved, true);
  assert.equal(policies.elegancyart.revenueImportEnabled, true);
  assert.equal(policies.elegancyart.adsTxtPresent, false);
  assert.equal(policies.elegancyart.publisherCodePresent, false);
  assert.equal(policies.elegancyart.consentManagementVerified, false);
  assert.equal(policies.resumora.ownerApproved, false);
  assert.equal(policies.resumora.revenueImportEnabled, false);
  assert.ok(policies.resumora.prohibitedPathPatterns.includes('checkout'));
  assert.ok(policies.resumora.prohibitedPathPatterns.includes('studio'));
  assert.equal(policies['koki-dodi'].adsenseEligible, false);
  assert.equal(policies['koki-dodi'].personalizedAdsAllowed, false);
  assert.equal(policies['koki-dodi'].restriction, 'CHILD_DIRECTED_NO_PERSONALIZED_ADS');
  assert.equal(policies['koki-dodi'].childDirectedDefault, true);
  assert.equal(policies['bossmind-capital'].adsenseEligible, false);
  assert.equal(policies['global-stock'].adsenseEligible, false);
});

test('Placement evaluation is fail-closed until site, ads.txt, code, consent and CMP are ready', () => {
  const blocked = adsense.evaluateAdsensePlacement({
    projectId: 'elegancyart',
    path: '/blog/art-guide',
    consent: { advertising: true, personalizedAds: true },
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.injectAds, false);
  assert.equal(blocked.shouldLoadScript, false);
  assert.ok(blocked.reasons.includes('site_not_verified'));
  assert.ok(blocked.reasons.includes('ads_txt_required'));
  assert.ok(blocked.reasons.includes('publisher_code_required'));
  assert.ok(blocked.reasons.includes('consent_management_required'));

  const allowed = adsense.evaluateAdsensePlacement({
    projectId: 'elegancyart',
    path: '/blog/art-guide',
    config: READY_ELEGANCYART,
    consent: { advertising: true, personalizedAds: true },
  });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.injectAds, true);
  assert.equal(allowed.shouldLoadScript, true);
  assert.equal(allowed.personalizedAllowed, true);
  assert.equal(allowed.nonPersonalizedOnly, false);

  const nonPersonalized = adsense.evaluateAdsensePlacement({
    projectId: 'elegancyart',
    path: '/blog/art-guide',
    config: READY_ELEGANCYART,
    consent: { advertising: true, personalizedAds: false },
  });
  assert.equal(nonPersonalized.allowed, true);
  assert.equal(nonPersonalized.personalizedAllowed, false);
  assert.equal(nonPersonalized.nonPersonalizedOnly, true);

  const noConsent = adsense.evaluateAdsensePlacement({
    projectId: 'elegancyart',
    path: '/blog/art-guide',
    config: READY_ELEGANCYART,
    consent: { advertising: false },
  });
  assert.equal(noConsent.allowed, false);
  assert.equal(noConsent.shouldLoadScript, false);
  assert.ok(noConsent.reasons.includes('advertising_consent_required'));
});

test('Resumora checkout and paid/sensitive pages never receive ads; owner approval required for public pages', () => {
  for (const path of ['/checkout', '/checkout-success', '/studio', '/admin/master', '/account']) {
    const res = adsense.evaluateAdsensePlacement({
      projectId: 'resumora',
      path,
      config: {
        ownerApproved: true,
        siteVerified: true,
        adsTxtPresent: true,
        publisherCodePresent: true,
        consentManagementVerified: true,
      },
      consent: { advertising: true, personalizedAds: true },
    });
    assert.equal(res.allowed, false, path);
    assert.ok(res.reasons.includes('sensitive_or_paid_page_prohibited'), path);
  }

  const publicDefault = adsense.evaluateAdsensePlacement({
    projectId: 'resumora',
    path: '/blog/resume-tips',
    config: {
      siteVerified: true,
      adsTxtPresent: true,
      publisherCodePresent: true,
      consentManagementVerified: true,
    },
    consent: { advertising: true, personalizedAds: true },
  });
  assert.equal(publicDefault.allowed, false);
  assert.ok(publicDefault.reasons.includes('owner_approval_required'));

  const paidCustomer = adsense.evaluateAdsensePlacement({
    projectId: 'elegancyart',
    path: '/catalog',
    config: READY_ELEGANCYART,
    consent: { advertising: true, personalizedAds: true },
    isPaidCustomer: true,
  });
  assert.equal(paidCustomer.allowed, false);
  assert.ok(paidCustomer.reasons.includes('sensitive_or_paid_page_prohibited'));

  const sensitive = adsense.evaluateAdsensePlacement({
    projectId: 'elegancyart',
    path: '/catalog',
    config: READY_ELEGANCYART,
    consent: { advertising: true, personalizedAds: true },
    isSensitivePage: true,
  });
  assert.equal(sensitive.allowed, false);
});

test('Children-directed content forbids personalized ads and Koki & Dodi remains blocked pending child privacy controls', () => {
  const child = adsense.evaluateAdsensePlacement({
    projectId: 'koki-dodi',
    path: '/stories',
    config: READY_ELEGANCYART,
    consent: { advertising: true, personalizedAds: true },
    childDirected: true,
  });
  assert.equal(child.allowed, false);
  assert.equal(child.personalizedAllowed, false);
  assert.equal(child.nonPersonalizedOnly, true);
  assert.equal(child.tagForChildDirectedTreatment, true);
  assert.equal(child.tagForUnderAgeOfConsent, true);
  assert.ok(child.reasons.includes('CHILD_DIRECTED_NO_PERSONALIZED_ADS'));
  assert.ok(child.reasons.includes('child_directed_privacy_controls_required'));

  const flaggedOnOtherSite = adsense.evaluateAdsensePlacement({
    projectId: 'elegancyart',
    path: '/kids-activity',
    config: READY_ELEGANCYART,
    consent: { advertising: true, personalizedAds: true },
    childDirected: true,
  });
  assert.equal(flaggedOnOtherSite.allowed, true);
  assert.equal(flaggedOnOtherSite.personalizedAllowed, false);
  assert.equal(flaggedOnOtherSite.nonPersonalizedOnly, true);
});

test('Duplicate ads, rapid refresh, incentivized clicks and automated traffic are blocked', () => {
  const base = {
    projectId: 'elegancyart',
    path: '/blog/art-guide',
    config: READY_ELEGANCYART,
    consent: { advertising: true, personalizedAds: true },
  };
  const duplicateScript = adsense.evaluateAdsensePlacement({ ...base, alreadyLoadedScript: true });
  assert.equal(duplicateScript.allowed, false);
  assert.ok(duplicateScript.reasons.includes('duplicate_adsense_script_blocked'));

  const maxUnits = adsense.evaluateAdsensePlacement({ ...base, existingAdUnitsOnPage: 3 });
  assert.equal(maxUnits.allowed, false);
  assert.ok(maxUnits.reasons.includes('max_ad_units_per_page_exceeded'));

  const duplicateIds = adsense.evaluateAdsensePlacement({
    ...base,
    existingAdUnitIds: ['slot-1'],
    proposedAdUnitIds: ['slot-1', 'slot-1'],
  });
  assert.equal(duplicateIds.allowed, false);
  assert.ok(duplicateIds.reasons.includes('duplicate_ad_unit_ids_blocked'));

  const rapidRefresh = adsense.evaluateAdsensePlacement({ ...base, autoRefreshSeconds: 5 });
  assert.equal(rapidRefresh.allowed, false);
  assert.ok(rapidRefresh.reasons.includes('excessive_ad_refresh_blocked'));

  const incentive = adsense.evaluateAdsensePlacement({ ...base, incentivizedClicks: true });
  assert.equal(incentive.allowed, false);
  assert.ok(incentive.reasons.includes('invalid_traffic_prohibited'));

  const bot = adsense.evaluateAdsensePlacement({ ...base, automatedTraffic: true });
  assert.equal(bot.allowed, false);
  assert.ok(bot.reasons.includes('invalid_traffic_prohibited'));
});

test('Verified AdSense revenue imports only into independent ElegancyArt ledger with deterministic dedupe', async () => {
  const db = makeFakeDb();
  const result = await adsense.importAdsenseRevenue(db, {
    projectId: 'elegancyart',
    reportSource: 'adsense_management_api',
    verified: true,
    now: new Date('2026-12-24T12:00:00Z'),
    rows: [
      {
        date: '2026-12-20',
        domain: 'www.elegancyart.com',
        publisherId: 'ca-pub-4012521753139352',
        currency: 'USD',
        earnings: 1.2345,
        impressions: 100,
        clicks: 2,
        rowKey: 'row-1',
      },
      {
        date: '2026-12-20',
        domain: 'elegancyart.com',
        publisherId: 'pub-4012521753139352',
        currency: 'USD',
        earningsCents: 65,
        impressions: 50,
        clicks: 1,
        rowKey: 'row-2',
      },
      {
        date: '2026-12-21',
        domain: 'elegancyart.com',
        publisherId: 'pub-4012521753139352',
        currency: 'USD',
        earningsCents: 200,
      },
    ],
  });
  assert.equal(result.imported, true);
  assert.equal(result.projectId, 'elegancyart');
  assert.equal(result.daysWritten, 2);
  assert.equal(result.totalCents, 123 + 65 + 200);

  const key = 'financials/adsense-elegancyart-2026-12-20-usd';
  assert.ok(db.store.has(key));
  const row = db.store.get(key);
  assert.equal(row.projectId, 'elegancyart');
  assert.equal(row.type, 'revenue');
  assert.equal(row.category, 'adsense');
  assert.equal(row.amountCents, 188);
  assert.equal(row.currency, 'USD');
  assert.equal(row.impressions, 150);
  assert.equal(row.clicks, 3);
  assert.equal(row.verified, true);
  assert.equal(row.publisherId, 'pub-4012521753139352');
  assert.equal(row.monthKey, '2026-12');

  const sizeBefore = db.store.size;
  const repeat = await adsense.importAdsenseRevenue(db, {
    projectId: 'elegancyart',
    reportSource: 'owner_verified_export',
    verified: true,
    now: new Date('2026-12-24T13:00:00Z'),
    rows: [
      {
        date: '2026-12-20',
        domain: 'elegancyart.com',
        publisherId: 'pub-4012521753139352',
        currency: 'USD',
        earningsCents: 188,
      },
    ],
  });
  assert.equal(repeat.imported, true);
  assert.equal(db.store.size, sizeBefore);
  assert.equal(db.store.get(key).amountCents, 188);

  const summary = adsense.summarizeAdsenseRevenue([
    ...db.store
      .entries()
      .filter(([k]) => k.startsWith('financials/adsense-'))
      .map(([, v]) => v),
  ]);
  assert.equal(summary.projectId, 'elegancyart');
  assert.equal(summary.totalCents, 188 + 200);
  assert.equal(summary.verified, true);
  assert.equal(summary.byMonth['2026-12'], 388);
  assert.equal(summary.lastDate, '2026-12-21');

  const dashboard = adsense.buildAdsenseDashboard({
    rows: [db.store.get(key)],
    generatedAt: '2026-12-24T14:00:00.000Z',
  });
  assert.equal(dashboard.revenue.totalCents, 188);
  assert.equal(dashboard.integration.independentProjectLedger, true);
  assert.equal(dashboard.integration.consolidatedUnderUmbrella, 'BOSSMIND');
  assert.equal(dashboard.integration.paidGoogleAdsCampaignsTouched, false);
  assert.equal(dashboard.status.adDeliveryStatus, 'NOT_OBSERVED_WEBSITE_UNREACHABLE');
});

test('Revenue import rejects unverified, wrong publisher/domain/project, future dates and unverified FX', async () => {
  const db = makeFakeDb();
  const base = {
    projectId: 'elegancyart',
    reportSource: 'adsense_management_api',
    verified: true,
    now: new Date('2026-12-24T12:00:00Z'),
    rows: [
      {
        date: '2026-12-20',
        domain: 'elegancyart.com',
        publisherId: 'pub-4012521753139352',
        currency: 'USD',
        earningsCents: 100,
      },
    ],
  };
  await assert.rejects(
    () => adsense.importAdsenseRevenue(db, { ...base, verified: false }),
    /Verified AdSense report confirmation is required/
  );
  await assert.rejects(
    () => adsense.importAdsenseRevenue(db, { ...base, reportSource: 'random_scrape' }),
    /reportSource must be one of/
  );
  await assert.rejects(
    () => adsense.importAdsenseRevenue(db, { ...base, projectId: 'resumora' }),
    /not enabled for project/
  );
  await assert.rejects(
    () =>
      adsense.importAdsenseRevenue(db, {
        ...base,
        rows: [{ ...base.rows[0], publisherId: 'pub-9999999999999999' }],
      }),
    /publisherId must match existing/
  );
  await assert.rejects(
    () =>
      adsense.importAdsenseRevenue(db, {
        ...base,
        rows: [{ ...base.rows[0], domain: 'resumora.net' }],
      }),
    /is not allowed for elegancyart/
  );
  await assert.rejects(
    () =>
      adsense.importAdsenseRevenue(db, {
        ...base,
        rows: [{ ...base.rows[0], date: '2026-12-25' }],
      }),
    /Future report date not allowed/
  );
  await assert.rejects(
    () =>
      adsense.importAdsenseRevenue(db, {
        ...base,
        rows: [{ ...base.rows[0], earningsCents: -1 }],
      }),
    /non-negative range/
  );
  await assert.rejects(
    () =>
      adsense.importAdsenseRevenue(db, {
        ...base,
        rows: [{ ...base.rows[0], currency: 'CAD', earningsCents: 100 }],
      }),
    /requires verified fx/
  );
  await assert.rejects(
    () =>
      adsense.importAdsenseRevenue(db, {
        ...base,
        rows: [
          { ...base.rows[0], rowKey: 'dup' },
          { ...base.rows[0], rowKey: 'dup' },
        ],
      }),
    /Duplicate report rowKey/
  );

  const fxResult = await adsense.importAdsenseRevenue(db, {
    ...base,
    fx: { rateToUsd: 0.73, source: 'verified_owner_fx_rate', asOf: '2026-12-24' },
    rows: [{ ...base.rows[0], currency: 'CAD', earningsCents: 1000 }],
  });
  assert.equal(fxResult.totalCents, 730);
  const cadRow = db.store.get('financials/adsense-elegancyart-2026-12-20-cad');
  assert.equal(cadRow.originalCurrency, 'CAD');
  assert.equal(cadRow.originalAmountCents, 1000);
  assert.equal(cadRow.amountCents, 730);
  assert.equal(cadRow.fx.rateToUsd, 0.73);
});

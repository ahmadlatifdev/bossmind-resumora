'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const umbrella = require('../lib/bossmindUmbrella');
const {
  PROJECT_IDS,
  INVESTMENT_PROJECT_IDS,
  OPERATING_PROJECT_IDS,
  isInvestmentProject,
} = require('../lib/financeLedger');
const { runDailyStockAllocation, SOURCE_PROJECTS } = require('../lib/financeAllocation');
const { CANONICAL_PROJECTS } = require('../lib/projectRegistry');

function makeDb({ financeSettings = null } = {}) {
  const store = new Map();
  const db = {
    store,
    doc(id) {
      return {
        async get() {
          if (id === 'admin_settings/finance' && financeSettings) {
            return { exists: true, data: () => financeSettings };
          }
          return { exists: store.has(id), data: () => store.get(id) };
        },
        async set(value) {
          store.set(id, { ...(store.get(id) || {}), ...value });
        },
      };
    },
    collection(name) {
      return {
        doc(id) {
          const key = `${name}/${id}`;
          return {
            async get() {
              return { exists: store.has(key), data: () => store.get(key) };
            },
            async create(value) {
              if (store.has(key)) {
                const err = new Error('already exists');
                err.code = 6;
                throw err;
              }
              store.set(key, value);
              return {};
            },
            async set(value) {
              store.set(key, { ...(store.get(key) || {}), ...value });
            },
          };
        },
      };
    },
  };
  return db;
}

test('BOSSMIND umbrella is explicitly unregistered and never claims registered entity status', () => {
  const status = umbrella.getUmbrellaStatus();
  assert.equal(status.business.name, 'BOSSMIND');
  assert.equal(status.business.registered, false);
  assert.equal(status.business.registrationStatus, 'NOT_REGISTERED_PENDING_OWNER_ACTION');
  assert.equal(status.business.availabilityStatus, 'NOT_VERIFIED_OFFICIAL_SEARCH_CAPTCHA_REQUIRED');
  assert.equal(umbrella.hasUnverifiedRegisteredClaim('BossMind Inc.'), true);
  assert.equal(umbrella.hasUnverifiedRegisteredClaim('BossMind is a registered business'), true);
  assert.equal(umbrella.hasUnverifiedRegisteredClaim('Resumora — A product by BOSSMIND'), false);
  assert.equal(
    umbrella.hasUnverifiedRegisteredClaim('BossMind Capital — An investment division of BOSSMIND'),
    false
  );
});

test('Umbrella includes all divisions and required ownership identities', () => {
  const ids = umbrella.DIVISIONS.map((d) => d.id);
  for (const id of [
    'resumora',
    'koki-dodi',
    'elegancyart',
    'bossmind-capital',
    'tiktok',
    'future',
  ]) {
    assert.ok(ids.includes(id), `missing division ${id}`);
  }
  const labels = Object.fromEntries(umbrella.DIVISIONS.map((d) => [d.id, d.ownershipLabel]));
  assert.equal(labels.resumora, 'Resumora — A product by BOSSMIND');
  assert.equal(labels['koki-dodi'], 'Koki & Dodi — A production by BOSSMIND');
  assert.equal(labels.elegancyart, 'ElegancyArt — A brand by BOSSMIND');
  assert.equal(labels['bossmind-capital'], 'BossMind Capital — An investment division of BOSSMIND');
  assert.equal(labels.tiktok, 'TikTok operations — Managed by BOSSMIND');

  const disclosures = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, '..', '..', 'docs', 'business', 'ownership-disclosures.json'),
      'utf8'
    )
  );
  assert.equal(disclosures.business, 'BOSSMIND');
  assert.equal(disclosures.registrationStatus, 'NOT_REGISTERED_PENDING_OWNER_ACTION');
  assert.equal(disclosures.identities.length, 5);
  for (const identity of disclosures.identities) {
    assert.equal(umbrella.hasUnverifiedRegisteredClaim(identity.identity), false);
    assert.equal(identity.status.startsWith('DRAFT_'), true);
  }
});

test('Legal verification records CA$60 fee, 5-year validity and official sources without confirming name availability', () => {
  const reg = umbrella.REGISTRATION_ASSESSMENT;
  assert.equal(reg.mandatoryOntarioFeeCad, 60);
  assert.equal(reg.validityYears, 5);
  assert.match(reg.nameAvailability, /Not confirmed/i);
  assert.match(
    umbrella.LEGAL_SOURCES.ontarioBusinessRegistryAllServices.url,
    /^https:\/\/www\.ontario\.ca\//
  );
  assert.match(umbrella.LEGAL_SOURCES.craGstHst.url, /^https:\/\/www\.canada\.ca\//);
  assert.match(umbrella.LEGAL_SOURCES.oscGettingRegistered.url, /^https:\/\/www\.osc\.ca\//);
  assert.ok(umbrella.LEGAL_SOURCES.ontarioFees.verified.some((line) => line.includes('CA$60')));
  assert.ok(
    umbrella.LEGAL_SOURCES.ontarioBusinessRegistryAllServices.verified.some((line) =>
      line.includes('5 years')
    )
  );
  assert.ok(umbrella.LEGAL_SOURCES.craGstHst.verified.some((line) => line.includes('CA$30,000')));
});

test('Project advertising policy enforces 20% verified net revenue, owner approval and investment exclusion', () => {
  const resumoraApproved = umbrella.evaluateProjectAdvertisingPolicy({
    projectId: 'resumora',
    verifiedEligibleNetRevenueUsd: 100,
    requestedBudgetUsd: 15,
    explicitOwnerApproval: true,
  });
  assert.equal(resumoraApproved.decision, 'ELIGIBLE_OWNER_APPROVAL_PRESENT');
  assert.equal(resumoraApproved.maxBy20PctUsd, 20);
  assert.equal(resumoraApproved.allowedSpendUsd, 15);
  assert.equal(resumoraApproved.advertisingConfigured, true);
  assert.equal(resumoraApproved.crossProjectTransfersAllowed, false);
  assert.equal(resumoraApproved.autoRecharge, false);
  assert.equal(resumoraApproved.autoRenew, false);
  assert.equal(resumoraApproved.personalFundingAllowed, false);
  assert.equal(resumoraApproved.resumoraCapsCad.maxInitialLifetimeCad, 10);
  assert.equal(resumoraApproved.resumoraCapsCad.combinedDailyTargetCad, 2);
  assert.equal(resumoraApproved.resumoraCapsCad.combinedMonthlyCeilingCad, 61);

  const capped = umbrella.evaluateProjectAdvertisingPolicy({
    projectId: 'resumora',
    verifiedEligibleNetRevenueUsd: 100,
    requestedBudgetUsd: 35,
    explicitOwnerApproval: true,
  });
  assert.equal(capped.allowedSpendUsd, 20);

  const noApproval = umbrella.evaluateProjectAdvertisingPolicy({
    projectId: 'resumora',
    verifiedEligibleNetRevenueUsd: 100,
    requestedBudgetUsd: 15,
    explicitOwnerApproval: false,
  });
  assert.equal(noApproval.decision, 'BLOCKED');
  assert.equal(noApproval.reason, 'owner_approval_required_for_exact_expenditure');

  const zeroRevenue = umbrella.evaluateProjectAdvertisingPolicy({
    projectId: 'resumora',
    verifiedEligibleNetRevenueUsd: 0,
    requestedBudgetUsd: 10,
    explicitOwnerApproval: true,
  });
  assert.equal(zeroRevenue.allowedSpendUsd, 0);
  assert.equal(zeroRevenue.decision, 'BLOCKED');

  const investment = umbrella.evaluateProjectAdvertisingPolicy({
    projectId: 'bossmind-capital',
    verifiedEligibleNetRevenueUsd: 1000,
    requestedBudgetUsd: 10,
    explicitOwnerApproval: true,
  });
  assert.equal(investment.decision, 'BLOCKED');
  assert.equal(investment.reason, 'investment_division_excluded_from_advertising');
  assert.equal(investment.allowedSpendUsd, 0);

  const unconfigured = umbrella.evaluateProjectAdvertisingPolicy({
    projectId: 'elegancyart',
    verifiedEligibleNetRevenueUsd: 100,
    requestedBudgetUsd: 10,
    explicitOwnerApproval: true,
  });
  assert.equal(unconfigured.decision, 'BLOCKED');
  assert.equal(unconfigured.reason, 'project_advertising_not_configured');
});

test('Project registry and finance catalogs include Koki & Dodi and BossMind Capital; investment projects isolated', () => {
  const ids = CANONICAL_PROJECTS.map((p) => p.projectId);
  for (const id of [
    'resumora',
    'koki-dodi',
    'elegancyart',
    'ai-video',
    'tiktok-ai',
    'bossmind-capital',
    'global-stock',
  ]) {
    assert.ok(ids.includes(id), `missing canonical project ${id}`);
  }
  assert.ok(PROJECT_IDS.includes('koki-dodi'));
  assert.ok(PROJECT_IDS.includes('bossmind-capital'));
  assert.deepEqual([...INVESTMENT_PROJECT_IDS], ['bossmind-capital', 'global-stock']);
  assert.equal(OPERATING_PROJECT_IDS.includes('bossmind-capital'), false);
  assert.equal(OPERATING_PROJECT_IDS.includes('global-stock'), false);
  assert.equal(isInvestmentProject('global-stock'), true);
  assert.equal(isInvestmentProject('resumora'), false);
  assert.equal(SOURCE_PROJECTS.includes('bossmind-capital'), false);
  assert.equal(SOURCE_PROJECTS.includes('global-stock'), false);
  const registryMeta = umbrella.getProjectRegistryMetadata('bossmind-capital');
  assert.equal(registryMeta.investmentFundsIsolated, true);
  assert.equal(registryMeta.advertisingEligible, false);
});

test('Default finance allocation enforces investment isolation with no operating-to-investment transfers', async () => {
  const db = makeDb();
  const result = await runDailyStockAllocation(db);
  assert.equal(result.skipped, true);
  assert.equal(result.reason, 'investment_funds_isolated_no_transfer');
  assert.deepEqual(result.transfers, []);
  const lock = db.store.get(`financials/allocation-lock-${result.day}`);
  assert.ok(lock);
  assert.equal(lock.skipped, true);
  assert.equal(lock.reason, 'investment_funds_isolated_no_transfer');
  assert.deepEqual(lock.transfers, []);

  const second = await runDailyStockAllocation(db);
  assert.equal(second.skipped, true);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_INITIAL_META_DEPOSIT_CAD,
  buildMetaStartupProposal,
  evaluateStartupFunding,
  resolveMetaAccountBudget,
} = require('../lib/metaStartupFunding');

const NOW = Date.parse('2026-12-21T15:00:00Z');
const CAD_ACCOUNT = {
  active: true,
  accountStatus: 1,
  currency: 'CAD',
  minDailyBudgetCad: 5,
  isPrepayAccount: true,
  taxIdStatus: 1,
  taxesAndFeesVerified: true,
  taxesAndFeesCad: 0,
};

test('startup proposal defaults to CA$10 one-time with no auto renewal/recharge/approval', () => {
  const proposal = buildMetaStartupProposal(NOW);
  assert.equal(MAX_INITIAL_META_DEPOSIT_CAD, 10);
  assert.equal(proposal.proposedMaxDepositCad, 10);
  assert.equal(proposal.oneTime, true);
  assert.equal(proposal.autoRenew, false);
  assert.equal(proposal.autoRecharge, false);
  assert.equal(proposal.ownerApprovalRequired, true);
  assert.equal(proposal.approvedByOwner, false);
  assert.equal(proposal.personalFundingIsBusinessRevenue, false);
});

test('unapproved startup stays paused with zero available and does not count as revenue', () => {
  const result = evaluateStartupFunding({
    startup: {},
    metaAccount: CAD_ACCOUNT,
    fxUsdCad: 1.4,
    nowMs: NOW,
  });
  assert.equal(result.status, 'AWAITING_OWNER_APPROVAL');
  assert.equal(result.active, false);
  assert.equal(result.availableCad, 0);
  assert.equal(result.ownerApproved, false);
  assert.equal(result.ownerApprovalRequired, true);
  assert.equal(result.personalFundingIsBusinessRevenue, false);
  assert.equal(result.countsAsBusinessRevenue, false);
  assert.equal(result.nextPersonalPaymentAllowed, false);
  assert.equal(result.minimumViableCampaignCad, 10);
  assert.equal(result.fixedLifetimeSpendLimitCad, 10);
  assert.equal(result.durationDays, 2);
  assert.ok(result.reasons.includes('owner_approval_required_before_personal_payment'));
});

test('smallest financially enforceable test is derived from verified account minimum budget', () => {
  const seven = evaluateStartupFunding({
    startup: {},
    metaAccount: { ...CAD_ACCOUNT, minDailyBudgetCad: 7 },
    nowMs: NOW,
  });
  assert.equal(seven.minimumViableCampaignCad, 7);
  assert.equal(seven.fixedLifetimeSpendLimitCad, 7);
  assert.equal(seven.durationDays, 1);
  assert.equal(seven.minimumDailyBudgetCad, 7);

  const twelve = evaluateStartupFunding({
    startup: {},
    metaAccount: { ...CAD_ACCOUNT, minDailyBudgetCad: 12 },
    nowMs: NOW,
  });
  assert.equal(twelve.status, 'MINIMUM_EXCEEDS_DEPOSIT');
  assert.equal(twelve.minimumExceedsDeposit, true);
  assert.equal(twelve.requiredAdditionalApprovalCad, 12);
  assert.equal(twelve.minimumViableCampaignCad, 12);
  assert.equal(twelve.active, false);
  assert.equal(twelve.availableCad, 0);
  assert.ok(twelve.reasons.includes('minimum_meta_budget_exceeds_authorized_deposit'));
});

test('approved one-time startup activates only after payment verification and stays within CA$10', () => {
  const result = evaluateStartupFunding({
    startup: {
      approvedByOwner: true,
      paymentVerified: true,
      authorizedAmountCad: 10,
      approvedAt: new Date(NOW).toISOString(),
    },
    metaAccount: CAD_ACCOUNT,
    nowMs: NOW,
  });
  assert.equal(result.status, 'ACTIVE_APPROVED');
  assert.equal(result.active, true);
  assert.equal(result.availableCad, 10);
  assert.equal(result.fixedLifetimeSpendLimitCad, 10);
  assert.equal(result.durationDays, 2);
  assert.equal(result.endDate, new Date(NOW + 2 * 86400000).toISOString());
  assert.equal(result.autoRenew, false);
  assert.equal(result.autoRecharge, false);
  assert.equal(result.personalFundingIsBusinessRevenue, false);
  assert.equal(result.countsAsBusinessRevenue, false);
  assert.equal(result.fundingSource, 'STARTUP');
  assert.equal(result.taxesAndFeesVerified, true);
  assert.equal(result.taxesAndFeesCad, 0);
  assert.equal(result.totalCashRequiredCad, 10);
  assert.equal(result.taxesAndFeesWithinCap, true);

  const overCap = evaluateStartupFunding({
    startup: {
      approvedByOwner: true,
      paymentVerified: true,
      authorizedAmountCad: 50,
      approvedAt: new Date(NOW).toISOString(),
    },
    metaAccount: CAD_ACCOUNT,
    nowMs: NOW,
  });
  assert.equal(overCap.authorizedDepositCad, 10);
  assert.equal(overCap.fixedLifetimeSpendLimitCad, 10);
});

test('auto renewal/recharge/additional funding are blocked; manual approval required', () => {
  for (const bad of [
    { autoRenew: true },
    { autoRecharge: true },
    { additionalFundingRequested: true },
    { renewalCount: 1 },
  ]) {
    const result = evaluateStartupFunding({
      startup: {
        approvedByOwner: true,
        paymentVerified: true,
        authorizedAmountCad: 10,
        approvedAt: new Date(NOW).toISOString(),
        ...bad,
      },
      metaAccount: CAD_ACCOUNT,
      nowMs: NOW,
    });
    assert.equal(result.status, 'BLOCKED_POLICY');
    assert.equal(result.active, false);
    assert.equal(result.availableCad, 0);
    assert.equal(result.nextPersonalPaymentAllowed, false);
    assert.equal(result.requiresExplicitOwnerApprovalForAnyNewFunding, true);
  }
});

test('exhausted or expired startup transitions automatically to NET20 and cannot recharge', () => {
  const spent = evaluateStartupFunding({
    startup: {
      approvedByOwner: true,
      paymentVerified: true,
      authorizedAmountCad: 10,
      spentCad: 9,
      outstandingLiabilitiesCad: 1,
      approvedAt: new Date(NOW).toISOString(),
    },
    metaAccount: CAD_ACCOUNT,
    nowMs: NOW,
  });
  assert.equal(spent.status, 'EXHAUSTED_OR_EXPIRED');
  assert.equal(spent.active, false);
  assert.equal(spent.availableCad, 0);
  assert.equal(spent.transitionToNet20, true);
  assert.equal(spent.fundingSource, 'NET20');

  const expired = evaluateStartupFunding({
    startup: {
      approvedByOwner: true,
      paymentVerified: true,
      authorizedAmountCad: 10,
      approvedAt: new Date(NOW - 5 * 86400000).toISOString(),
      endDate: new Date(NOW - 1000).toISOString(),
    },
    metaAccount: CAD_ACCOUNT,
    nowMs: NOW,
  });
  assert.equal(expired.status, 'EXHAUSTED_OR_EXPIRED');
  assert.equal(expired.transitionToNet20, true);
  assert.ok(expired.reasons.includes('startup_period_ended_transition_to_net20'));
});

test('USD account budget uses verified FX; missing FX leaves account unverified', () => {
  const usdAccount = {
    ...CAD_ACCOUNT,
    currency: 'USD',
    minDailyBudgetCad: undefined,
    minDailyBudget: 5,
  };
  const converted = resolveMetaAccountBudget({ metaAccount: usdAccount, fxUsdCad: 1.4 });
  assert.equal(converted.accountVerified, true);
  assert.equal(converted.minDailyBudgetCad, 7);
  assert.equal(converted.accountCurrency, 'USD');

  const noFx = evaluateStartupFunding({
    startup: {},
    metaAccount: usdAccount,
    fxUsdCad: 0,
    nowMs: NOW,
  });
  assert.equal(noFx.status, 'ACCOUNT_UNVERIFIED');
  assert.equal(noFx.accountVerified, false);
  assert.ok(noFx.reasons.includes('account_currency_fx_unverified'));
});

test('minimum affordable lifetime budget includes verified taxes and fees within CA$10 cash cap', () => {
  const taxed = evaluateStartupFunding({
    startup: {
      approvedByOwner: true,
      paymentVerified: true,
      authorizedAmountCad: 10,
      approvedAt: new Date(NOW).toISOString(),
    },
    metaAccount: { ...CAD_ACCOUNT, taxesAndFeesCad: 1.5 },
    nowMs: NOW,
  });
  assert.equal(taxed.status, 'ACTIVE_APPROVED');
  assert.equal(taxed.taxesAndFeesVerified, true);
  assert.equal(taxed.taxesAndFeesCad, 1.5);
  assert.equal(taxed.fixedLifetimeSpendLimitCad, 5);
  assert.equal(taxed.totalCashRequiredCad, 6.5);
  assert.equal(taxed.minimumViableCampaignCad, 6.5);
  assert.equal(taxed.taxesAndFeesWithinCap, true);
  assert.equal(taxed.availableCad, 5);

  const exceeding = evaluateStartupFunding({
    startup: {},
    metaAccount: { ...CAD_ACCOUNT, minDailyBudgetCad: 9, taxesAndFeesCad: 3 },
    nowMs: NOW,
  });
  assert.equal(exceeding.status, 'MINIMUM_EXCEEDS_DEPOSIT');
  assert.equal(exceeding.requiredAdditionalApprovalCad, 12);
  assert.equal(exceeding.active, false);
  assert.equal(exceeding.taxesAndFeesWithinCap, false);
});

test('confirmed US$40 deposit is reconciled as non-revenue funding with CA$10 campaign limit pending approval', () => {
  const pending = evaluateStartupFunding({
    startup: {
      depositStatus: 'FUNDED',
      depositConfirmed: true,
      accountDepositUsd: 40,
      accountDepositCurrency: 'USD',
      depositDate: '2026-12-22',
      gstHstCad: 0,
      taxesAndFeesCad: 0,
      taxesAndFeesVerified: true,
      campaignLimitCad: 10,
      maxInitialDepositCad: 10,
      autoRenew: false,
      autoRecharge: false,
    },
    metaAccount: CAD_ACCOUNT,
    fxUsdCad: 1.4,
    nowMs: NOW,
  });
  assert.equal(pending.paymentVerified, true);
  assert.equal(pending.depositConfirmed, true);
  assert.equal(pending.depositStatus, 'FUNDED');
  assert.equal(pending.accountDepositUsd, 40);
  assert.equal(pending.accountDepositCad, 56);
  assert.equal(pending.campaignLimitCad, 10);
  assert.equal(pending.status, 'AWAITING_OWNER_APPROVAL');
  assert.equal(pending.active, false);
  assert.equal(pending.availableCad, 0);
  assert.equal(pending.authorizedDepositCad, 0);
  assert.equal(pending.gstHstCad, 0);
  assert.equal(pending.excessDepositNotAuthorizedForSpend, true);
  assert.equal(pending.excessDepositUnallocatedUsd, 32.86);
  assert.equal(pending.ownerDepositIsBusinessRevenue, false);
  assert.equal(pending.ownerDepositCountedInNet20, false);
  assert.equal(pending.additionalPersonalFundingAllowed, false);
  assert.ok(pending.reasons.includes('owner_expenditure_approval_required'));

  const approved = evaluateStartupFunding({
    startup: {
      depositStatus: 'FUNDED',
      accountDepositUsd: 40,
      taxesAndFeesCad: 0,
      taxesAndFeesVerified: true,
      campaignLimitCad: 10,
      approvedByOwner: true,
      authorizedAmountCad: 10,
      approvedAt: new Date(NOW).toISOString(),
      autoRenew: false,
      autoRecharge: false,
    },
    metaAccount: CAD_ACCOUNT,
    fxUsdCad: 1.4,
    nowMs: NOW,
  });
  assert.equal(approved.status, 'ACTIVE_APPROVED');
  assert.equal(approved.active, true);
  assert.equal(approved.authorizedDepositCad, 10);
  assert.equal(approved.availableCad, 10);
  assert.equal(approved.fixedLifetimeSpendLimitCad, 10);
  assert.equal(approved.excessDepositUnallocatedUsd, 32.86);
  assert.equal(approved.additionalPersonalFundingAllowed, false);
});

test('unverified taxes and fees block activation until verified', () => {
  const unknownTax = evaluateStartupFunding({
    startup: {
      approvedByOwner: true,
      paymentVerified: true,
      authorizedAmountCad: 10,
      approvedAt: new Date(NOW).toISOString(),
    },
    metaAccount: { ...CAD_ACCOUNT, taxesAndFeesVerified: false, taxesAndFeesCad: undefined },
    nowMs: NOW,
  });
  assert.equal(unknownTax.status, 'TAXES_FEES_UNVERIFIED');
  assert.equal(unknownTax.active, false);
  assert.equal(unknownTax.availableCad, 0);
  assert.equal(unknownTax.taxesAndFeesVerified, false);
  assert.equal(unknownTax.totalCashRequiredCad, 10);
  assert.ok(unknownTax.reasons.includes('meta_taxes_and_fees_unverified'));
});

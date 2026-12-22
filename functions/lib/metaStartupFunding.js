/**
 * Controlled one-time Meta startup funding evaluation.
 * Proposed max initial deposit: CA$10 combined. Personal startup money is never
 * business revenue and never counted in the central net20 allowance. No payment,
 * card recharge, renewals or billing mutation is performed by this module.
 */
'use strict';

const { round2, convertUsdToCad } = require('./adsGuardrail');

const MAX_INITIAL_META_DEPOSIT_CAD = 10;
const DEFAULT_META_STARTUP_POLICY = Object.freeze({
  currency: 'CAD',
  proposedMaxDepositCad: MAX_INITIAL_META_DEPOSIT_CAD,
  oneTime: true,
  fixedLifetimeSpendLimit: true,
  endDateRequired: true,
  ownerApprovalRequired: true,
  paymentVerificationRequired: true,
  autoRenew: false,
  autoRecharge: false,
  personalFundingIsBusinessRevenue: false,
  combinedDailyBudgetTargetCad: 2,
  combinedMonthlyCeilingCad: 61,
  minDailyBudgetCadFallback: 5,
});

function normalizeStartupDoc(doc = {}) {
  const maxRaw = Number(doc.maxInitialDepositCad ?? doc.proposedMaxDepositCad);
  const maxInitialDepositCad = Number.isFinite(maxRaw)
    ? Math.max(0, Math.min(MAX_INITIAL_META_DEPOSIT_CAD, round2(maxRaw)))
    : MAX_INITIAL_META_DEPOSIT_CAD;
  const campaignLimitRaw = Number(doc.campaignLimitCad ?? maxInitialDepositCad);
  const campaignLimitCad = Number.isFinite(campaignLimitRaw)
    ? Math.max(0, Math.min(MAX_INITIAL_META_DEPOSIT_CAD, round2(campaignLimitRaw)))
    : MAX_INITIAL_META_DEPOSIT_CAD;
  const depositStatusRaw = String(doc.depositStatus || doc.fundingStatus || '').toUpperCase();
  const depositConfirmed =
    doc.depositConfirmed === true ||
    doc.fundingConfirmed === true ||
    depositStatusRaw === 'FUNDED' ||
    doc.paymentVerified === true ||
    doc.fundingVerified === true;
  const depositUsdRaw = Number(
    doc.accountDepositUsd ?? doc.depositAmountUsd ?? doc.fundingDepositUsd ?? 0
  );
  const accountDepositUsd = Number.isFinite(depositUsdRaw) ? Math.max(0, round2(depositUsdRaw)) : 0;
  return {
    maxInitialDepositCad,
    campaignLimitCad,
    accountDepositUsd,
    accountDepositCurrency: String(
      doc.accountDepositCurrency || doc.depositCurrency || 'USD'
    ).toUpperCase(),
    depositStatus: depositConfirmed ? 'FUNDED' : depositStatusRaw || 'UNFUNDED',
    depositConfirmed,
    depositDate: doc.depositDate || doc.fundingDate || null,
    gstHstCad: Math.max(0, Number(doc.gstHstCad ?? doc.taxesAndFeesCad ?? 0) || 0),
    approvedByOwner: doc.approvedByOwner === true || doc.ownerApproved === true,
    paymentVerified: depositConfirmed,
    authorizedAmountCad: Math.max(0, Number(doc.authorizedAmountCad ?? doc.initialDepositCad) || 0),
    spentCad: Math.max(0, Number(doc.spentCad) || 0),
    outstandingLiabilitiesCad: Math.max(0, Number(doc.outstandingLiabilitiesCad) || 0),
    paused: doc.paused === true,
    autoRenew: doc.autoRenew === true,
    autoRecharge: doc.autoRecharge === true,
    ownerEmergencyStop: doc.ownerEmergencyStop === true,
    approvedAt: doc.approvedAt || null,
    startAt: doc.startAt || null,
    endDate: doc.endDate || null,
    renewalCount: Math.max(0, Number(doc.renewalCount) || 0),
    additionalFundingRequested: doc.additionalFundingRequested === true,
    ownerApprovalId: doc.ownerApprovalId || null,
  };
}

function resolveMetaAccountBudget({ metaAccount = null, minimumBudgets = [], fxUsdCad = 0 } = {}) {
  const result = {
    accountVerified: false,
    accountCurrency: null,
    currencyConvertible: false,
    accountStatus: null,
    minDailyBudgetCad: null,
    minDailyBudgetOriginal: null,
    minDailyBudgetSource: null,
    minimumBudgetsCurrency: null,
    isPrepayAccount: metaAccount ? metaAccount.isPrepayAccount === true : null,
    taxIdStatus: metaAccount ? (metaAccount.taxIdStatus ?? null) : null,
    taxesAndFeesCad: null,
    taxesAndFeesVerified: false,
    coupons: [],
  };
  if (!metaAccount || typeof metaAccount !== 'object') return result;
  const currency = String(metaAccount.currency || '').toUpperCase();
  result.accountCurrency = currency || null;
  result.accountStatus = metaAccount.accountStatus ?? null;
  result.isPrepayAccount = metaAccount.isPrepayAccount === true;
  result.taxIdStatus = metaAccount.taxIdStatus ?? null;
  result.coupons = Array.isArray(metaAccount.coupons) ? metaAccount.coupons : [];
  const taxRaw =
    metaAccount.taxesAndFeesCad !== undefined
      ? metaAccount.taxesAndFeesCad
      : metaAccount.estimatedTaxesAndFeesCad;
  const taxProvided =
    taxRaw !== undefined &&
    taxRaw !== null &&
    Number.isFinite(Number(taxRaw)) &&
    Number(taxRaw) >= 0;
  result.taxesAndFeesVerified =
    metaAccount.taxesAndFeesVerified === true ||
    (taxProvided && metaAccount.taxesAndFeesVerified !== false);
  if (result.taxesAndFeesVerified) {
    result.taxesAndFeesCad = round2(taxProvided ? Number(taxRaw) : 0);
  }
  const rate = Number(fxUsdCad);
  const fxOk = Number.isFinite(rate) && rate > 0;
  result.currencyConvertible = currency === 'CAD' || (currency === 'USD' && fxOk);
  const convert = (amount) => {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return null;
    if (currency === 'CAD') return round2(n);
    if (currency === 'USD' && fxOk) return convertUsdToCad(n, rate);
    return null;
  };

  let original = null;
  let source = null;
  if (
    Number.isFinite(Number(metaAccount.minDailyBudgetCad)) &&
    Number(metaAccount.minDailyBudgetCad) > 0
  ) {
    result.minDailyBudgetCad = round2(Number(metaAccount.minDailyBudgetCad));
    result.minDailyBudgetOriginal = result.minDailyBudgetCad;
    result.minDailyBudgetSource = 'account_min_daily_budget_cad';
    original = result.minDailyBudgetCad;
    source = result.minDailyBudgetSource;
  } else {
    const accountMin =
      metaAccount.minDailyBudgetAmount !== undefined
        ? Number(metaAccount.minDailyBudgetAmount)
        : metaAccount.minDailyBudget !== undefined
          ? Number(metaAccount.minDailyBudget)
          : metaAccount.minDailyBudgetMinor !== undefined
            ? Number(metaAccount.minDailyBudgetMinor) / 100
            : null;
    if (accountMin !== null && Number.isFinite(accountMin) && accountMin > 0) {
      const cad = convert(accountMin);
      if (cad !== null) {
        result.minDailyBudgetCad = cad;
        result.minDailyBudgetOriginal = accountMin;
        result.minDailyBudgetSource = 'account_min_daily_budget';
        original = accountMin;
        source = result.minDailyBudgetSource;
      }
    }
  }

  const edge = Array.isArray(minimumBudgets)
    ? minimumBudgets.find((row) => String(row.currency || '').toUpperCase() === currency) ||
      minimumBudgets[0]
    : null;
  if (edge) {
    result.minimumBudgetsCurrency = String(edge.currency || '').toUpperCase() || null;
    const edgeCandidates = [
      edge.minDailyBudgetHighFreq,
      edge.min_daily_budget_high_freq,
      edge.minDailyBudgetImp,
      edge.min_daily_budget_imp,
    ]
      .map((v) => Number(v))
      .filter((v) => Number.isFinite(v) && v > 0);
    if (result.minDailyBudgetCad === null && edgeCandidates.length) {
      const edgeMinor = Math.max(...edgeCandidates);
      const cad = convert(edgeMinor / 100);
      if (cad !== null) {
        result.minDailyBudgetCad = cad;
        result.minDailyBudgetOriginal = edgeMinor / 100;
        result.minDailyBudgetSource = 'minimum_budgets_edge_high_freq';
        original = result.minDailyBudgetOriginal;
        source = result.minDailyBudgetSource;
      }
    }
  }

  const statusOk =
    metaAccount.active === true ||
    metaAccount.accountStatus === 1 ||
    String(metaAccount.accountStatus || '').toUpperCase() === 'ACTIVE';
  result.accountVerified = Boolean(
    statusOk && result.currencyConvertible && result.minDailyBudgetCad > 0
  );
  if (!statusOk) result.accountStatusReason = 'account_not_active';
  else if (!result.currencyConvertible)
    result.accountStatusReason = 'account_currency_fx_unverified';
  else if (!(result.minDailyBudgetCad > 0))
    result.accountStatusReason = 'minimum_daily_budget_unverified';
  return result;
}

/**
 * Evaluate the one-time startup funding state and smallest enforceable test.
 */
function evaluateStartupFunding({
  startup = {},
  metaAccount = null,
  minimumBudgets = [],
  fxUsdCad = 0,
  nowMs = Date.now(),
} = {}) {
  const doc = normalizeStartupDoc(startup);
  const policy = DEFAULT_META_STARTUP_POLICY;
  const reasons = [];
  const blockedFlags =
    doc.autoRenew === true ||
    doc.autoRecharge === true ||
    doc.renewalCount > 0 ||
    doc.additionalFundingRequested === true;
  if (doc.autoRenew) reasons.push('auto_renew_prohibited');
  if (doc.autoRecharge) reasons.push('auto_recharge_prohibited');
  if (doc.renewalCount > 0) reasons.push('one_time_only_no_renewal');
  if (doc.additionalFundingRequested)
    reasons.push('additional_funding_requires_new_owner_approval');
  if (doc.ownerEmergencyStop) reasons.push('owner_emergency_stop');

  const account = resolveMetaAccountBudget({ metaAccount, minimumBudgets, fxUsdCad });
  if (!metaAccount) reasons.push('meta_account_unverified');
  else if (!account.accountVerified) {
    reasons.push(account.accountStatusReason || 'meta_account_unverified');
  }
  if (metaAccount && account.accountVerified && !account.taxesAndFeesVerified) {
    reasons.push('meta_taxes_and_fees_unverified');
  }

  const ownerApproved = doc.approvedByOwner === true;
  const paymentVerified = doc.paymentVerified === true;
  const rateUsdCad = Number(fxUsdCad);
  const fxOk = Number.isFinite(rateUsdCad) && rateUsdCad > 0;
  const accountDepositCad = fxOk ? convertUsdToCad(doc.accountDepositUsd, rateUsdCad) : null;
  const campaignLimitUsd = fxOk ? round2(doc.campaignLimitCad / rateUsdCad) : null;
  const excessDepositUnallocatedUsd =
    doc.accountDepositUsd > 0 && campaignLimitUsd !== null
      ? round2(Math.max(0, doc.accountDepositUsd - campaignLimitUsd))
      : null;
  const excessDepositUnallocatedCad =
    accountDepositCad !== null
      ? round2(Math.max(0, accountDepositCad - doc.campaignLimitCad))
      : null;
  let authorizedAmountCad = 0;
  if (ownerApproved && paymentVerified) {
    authorizedAmountCad = round2(Math.min(doc.authorizedAmountCad, doc.campaignLimitCad));
  } else if (ownerApproved && !paymentVerified) {
    reasons.push('payment_not_verified_no_personal_payment');
  } else {
    reasons.push(
      doc.depositConfirmed
        ? 'owner_expenditure_approval_required'
        : 'owner_approval_required_before_personal_payment'
    );
  }
  if (doc.depositConfirmed && !ownerApproved) {
    reasons.push('owner_expenditure_approval_required');
  }
  if (ownerApproved && paymentVerified && authorizedAmountCad <= 0) {
    reasons.push('authorized_startup_amount_missing');
  }
  if (doc.depositConfirmed && doc.accountDepositUsd > 0 && accountDepositCad !== null) {
    const availableDepositForCampaignCad = Math.min(accountDepositCad, doc.campaignLimitCad);
    if (availableDepositForCampaignCad + 0.009 < doc.campaignLimitCad) {
      reasons.push('confirmed_deposit_below_authorized_campaign_limit');
    }
  }
  if (doc.accountDepositUsd > 0 && !fxOk) {
    reasons.push('usd_cad_rate_unavailable_for_deposit_reconciliation');
  }

  const planningBudgetCad =
    ownerApproved && paymentVerified ? authorizedAmountCad : doc.campaignLimitCad;
  const taxesAndFeesCad = account.taxesAndFeesVerified ? account.taxesAndFeesCad : 0;
  const planningMediaBudgetCad = Math.max(
    0,
    round2(planningBudgetCad - (account.taxesAndFeesVerified ? taxesAndFeesCad : 0))
  );
  const minDaily = account.minDailyBudgetCad;
  let durationDays = null;
  let fixedLifetimeSpendLimitCad = null;
  let minimumViableCampaignCad = null;
  let requiredAdditionalApprovalCad = null;
  let minimumExceedsDeposit = false;
  let proposedEndDate = null;

  if (minDaily && minDaily > 0) {
    const requiredDailyCash = round2(
      minDaily + (account.taxesAndFeesVerified ? taxesAndFeesCad : 0)
    );
    if (minDaily > planningMediaBudgetCad + 0.009) {
      minimumExceedsDeposit = true;
      minimumViableCampaignCad = requiredDailyCash;
      requiredAdditionalApprovalCad = requiredDailyCash;
      durationDays = 1;
      reasons.push('minimum_meta_budget_exceeds_authorized_deposit');
    } else {
      durationDays = Math.max(1, Math.floor(planningMediaBudgetCad / minDaily + 1e-9));
      fixedLifetimeSpendLimitCad = round2(
        Math.min(planningMediaBudgetCad, durationDays * minDaily)
      );
      minimumViableCampaignCad = round2(
        fixedLifetimeSpendLimitCad + (account.taxesAndFeesVerified ? taxesAndFeesCad : 0)
      );
      const baseMs = Date.parse(String(doc.startAt || doc.approvedAt || '')) || nowMs;
      proposedEndDate = new Date(baseMs + durationDays * 86400000).toISOString();
    }
  } else if (metaAccount) {
    minimumExceedsDeposit = true;
    reasons.push('minimum_daily_budget_unverified');
  }

  if (
    fixedLifetimeSpendLimitCad !== null &&
    fixedLifetimeSpendLimitCad > doc.campaignLimitCad + 0.009
  ) {
    fixedLifetimeSpendLimitCad = doc.campaignLimitCad;
    minimumViableCampaignCad = round2(
      fixedLifetimeSpendLimitCad + (account.taxesAndFeesVerified ? taxesAndFeesCad : 0)
    );
  }
  const totalCashRequiredCad =
    fixedLifetimeSpendLimitCad === null
      ? null
      : round2(fixedLifetimeSpendLimitCad + taxesAndFeesCad);
  const taxesAndFeesWithinCap = Boolean(
    account.taxesAndFeesVerified &&
    totalCashRequiredCad !== null &&
    totalCashRequiredCad <= doc.campaignLimitCad + 0.009
  );

  const effectiveEndDate = doc.endDate || proposedEndDate;
  const endMs = effectiveEndDate ? Date.parse(String(effectiveEndDate)) : NaN;
  const endValid = Number.isFinite(endMs);
  if (ownerApproved && paymentVerified && !endValid) {
    reasons.push('fixed_end_date_required');
  }
  if (ownerApproved && paymentVerified && fixedLifetimeSpendLimitCad === null) {
    reasons.push('fixed_lifetime_spend_limit_required');
  }

  const spentCad = round2(doc.spentCad);
  const liabilitiesCad = round2(doc.outstandingLiabilitiesCad);
  const remainingAuthorizedCad = round2(
    Math.max(0, authorizedAmountCad - spentCad - liabilitiesCad)
  );
  const withinEndDate = endValid ? nowMs < endMs : false;
  const withinLifetimeLimit =
    fixedLifetimeSpendLimitCad !== null &&
    spentCad + liabilitiesCad < fixedLifetimeSpendLimitCad - 0.009;
  const authorizedCoversMinimum =
    minimumViableCampaignCad !== null && authorizedAmountCad + 0.009 >= minimumViableCampaignCad;
  const policyAllows = !blockedFlags && !doc.ownerEmergencyStop && !doc.paused;

  let status = 'AWAITING_OWNER_APPROVAL';
  let active = false;
  let transitionToNet20 = false;
  if (blockedFlags || doc.ownerEmergencyStop) status = 'BLOCKED_POLICY';
  else if (!account.accountVerified) status = 'ACCOUNT_UNVERIFIED';
  else if (!account.taxesAndFeesVerified) status = 'TAXES_FEES_UNVERIFIED';
  else if (
    minimumExceedsDeposit ||
    (ownerApproved && paymentVerified && (!authorizedCoversMinimum || !taxesAndFeesWithinCap))
  ) {
    status = 'MINIMUM_EXCEEDS_DEPOSIT';
  } else if (!ownerApproved || !paymentVerified) status = 'AWAITING_OWNER_APPROVAL';
  else if (!policyAllows) status = 'PAUSED';
  else if ((endValid && nowMs >= endMs) || !withinLifetimeLimit || remainingAuthorizedCad <= 0) {
    status = 'EXHAUSTED_OR_EXPIRED';
    transitionToNet20 = true;
  } else {
    status = 'ACTIVE_APPROVED';
    active = true;
  }

  if (endValid && ownerApproved && paymentVerified && nowMs >= endMs) {
    reasons.push('startup_period_ended_transition_to_net20');
  }
  if (ownerApproved && paymentVerified && account.accountVerified && !withinLifetimeLimit) {
    reasons.push('startup_lifetime_limit_exhausted_transition_to_net20');
  }
  if (ownerApproved && paymentVerified && account.accountVerified && remainingAuthorizedCad <= 0) {
    reasons.push('startup_funds_exhausted_transition_to_net20');
  }

  return {
    currency: 'CAD',
    reportingCurrency: 'USD',
    policy: { ...policy },
    status,
    active,
    ownerApproved,
    paymentVerified,
    proposedMaxDepositCad: doc.maxInitialDepositCad,
    campaignLimitCad: doc.campaignLimitCad,
    campaignLimitPendingOwnerApproval: !ownerApproved,
    accountDepositUsd: doc.accountDepositUsd,
    accountDepositCad,
    accountDepositCurrency: doc.accountDepositCurrency,
    depositStatus: doc.depositStatus,
    depositConfirmed: doc.depositConfirmed,
    depositDate: doc.depositDate,
    gstHstCad: doc.gstHstCad,
    excessDepositUnallocatedUsd,
    excessDepositUnallocatedCad,
    excessDepositNotAuthorizedForSpend: true,
    ownerDepositIsBusinessRevenue: false,
    ownerDepositCountedInNet20: false,
    additionalPersonalFundingAllowed: false,
    authorizedDepositCad: authorizedAmountCad,
    spentCad,
    outstandingLiabilitiesCad: liabilitiesCad,
    remainingAuthorizedCad,
    remainingLifetimeMediaCad:
      fixedLifetimeSpendLimitCad === null
        ? null
        : round2(Math.max(0, fixedLifetimeSpendLimitCad - spentCad - liabilitiesCad)),
    availableCad: active
      ? fixedLifetimeSpendLimitCad === null
        ? remainingAuthorizedCad
        : round2(Math.max(0, fixedLifetimeSpendLimitCad - spentCad - liabilitiesCad))
      : 0,
    fixedLifetimeSpendLimitCad,
    minimumViableCampaignCad,
    taxesAndFeesCad: account.taxesAndFeesVerified ? taxesAndFeesCad : null,
    taxesAndFeesVerified: account.taxesAndFeesVerified,
    totalCashRequiredCad,
    cashDepositCapCad: doc.campaignLimitCad,
    taxesAndFeesWithinCap,
    minimumDailyBudgetCad: minDaily,
    minimumDailyBudgetOriginal: account.minDailyBudgetOriginal,
    minimumDailyBudgetSource: account.minDailyBudgetSource,
    durationDays,
    endDate: effectiveEndDate || null,
    requiredAdditionalApprovalCad,
    minimumExceedsDeposit,
    accountCurrency: account.accountCurrency,
    accountVerified: account.accountVerified,
    accountVerificationReason: account.accountVerified
      ? 'verified'
      : account.accountStatusReason || 'meta_account_unverified',
    coupons: account.coupons,
    isPrepayAccount: account.isPrepayAccount,
    taxIdStatus: account.taxIdStatus,
    autoRenew: false,
    autoRecharge: false,
    oneTime: true,
    ownerApprovalRequired: true,
    paymentVerificationRequired: true,
    fixedLifetimeSpendLimit: true,
    endDateRequired: true,
    personalFundingIsBusinessRevenue: false,
    countsAsBusinessRevenue: false,
    combinedDailyBudgetTargetCad: policy.combinedDailyBudgetTargetCad,
    combinedMonthlyCeilingCad: policy.combinedMonthlyCeilingCad,
    transitionToNet20,
    fundingSource: active ? 'STARTUP' : transitionToNet20 ? 'NET20' : 'NONE',
    nextPersonalPaymentAllowed: false,
    requiresExplicitOwnerApprovalForAnyNewFunding: true,
    reasons: [...new Set(reasons)],
  };
}

function buildMetaStartupProposal(nowMs = Date.now()) {
  return {
    status: 'AWAITING_OWNER_APPROVAL',
    proposedMaxDepositCad: MAX_INITIAL_META_DEPOSIT_CAD,
    currency: 'CAD',
    oneTime: true,
    fixedLifetimeSpendLimit: true,
    endDateRequired: true,
    autoRenew: false,
    autoRecharge: false,
    personalFundingIsBusinessRevenue: false,
    ownerApprovalRequired: true,
    approvedByOwner: false,
    paymentVerified: false,
    createdAt: new Date(nowMs).toISOString(),
  };
}

module.exports = {
  MAX_INITIAL_META_DEPOSIT_CAD,
  DEFAULT_META_STARTUP_POLICY,
  normalizeStartupDoc,
  resolveMetaAccountBudget,
  evaluateStartupFunding,
  buildMetaStartupProposal,
};

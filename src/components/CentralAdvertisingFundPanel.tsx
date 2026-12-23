import { useCallback, useEffect, useState } from 'react';
import { fetchAdsGuardrailStatus, postAdvertisingFundControl } from '../lib/adminApi';

type MoneyPairProps = { usd: number | null | undefined; cad: number | null | undefined };

function usdText(value: number | null | undefined) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return `$${Number(value).toFixed(2)} USD`;
}

function cadText(value: number | null | undefined) {
  if (value == null || !Number.isFinite(Number(value))) return 'CA$—';
  return `CA$${Number(value).toFixed(2)} CAD`;
}

function MoneyPair({ usd, cad }: MoneyPairProps) {
  return (
    <span>
      {usdText(usd)} <span className="admin-master__lead">/ {cadText(cad)}</span>
    </span>
  );
}

type MetaEligibility = {
  status?: string;
  independentOfGoogleAdsOAuth?: boolean;
  googleAdsOAuthRequired?: boolean;
  readyForOwnerApproval?: boolean;
  readyToActivate?: boolean;
  checks?: Record<string, boolean>;
  blockers?: string[];
  proposed?: {
    campaignName?: string;
    objective?: string;
    conversionEvent?: string;
    geo?: string;
    lifetimeBudgetCad?: number | null;
    taxesAndFeesCad?: number | null;
    totalCashRequiredCad?: number | null;
    exactExpenditureCad?: number | null;
    endDate?: string | null;
    maxOneTimeCashCapCad?: number;
  };
  approval?: {
    campaignApprovedByOwner?: boolean;
    exactExpenditureApproved?: boolean;
    approvedExactExpenditureCad?: number | null;
    safetyHoldReleasedForMeta?: boolean;
    approvedAt?: string | null;
  };
  funding?: {
    fundingSource?: string;
    status?: string;
    autoRenew?: boolean;
    autoRecharge?: boolean;
    personalFundingIsBusinessRevenue?: boolean;
  };
};

type GrowthEligibility = MetaEligibility & {
  platform?: string;
  funding?: {
    fundingSource?: string;
    availableUsd?: number;
    availableCad?: number | null;
    metaStartupFundsTransferable?: boolean;
  };
};

type SequentialAllocationEntry = {
  platform?: string;
  eligible?: boolean;
  fundingSource?: string;
  fundingAvailableCad?: number;
  authorizedDailyCad?: number;
  reason?: string;
  performance?: {
    verifiedPurchases?: number;
    confirmedNetRevenueUsd?: number;
    verifiedSpendUsd?: number;
    cpaUsd?: number | null;
    roas?: number | null;
    hasVerifiedPerformance?: boolean;
  };
};

type SequentialAllocation = {
  strategy?: string;
  combinedDailyTargetCad?: number;
  combinedMonthlyCeilingCad?: number;
  remainingMonthlyCeilingCad?: number;
  eligibleDailyTargetCad?: number;
  net20AvailableUsd?: number;
  net20AvailableCad?: number | null;
  metaStartupAvailableCad?: number;
  metaStartupRemainingLifetimeCad?: number;
  metaStartupTransferable?: boolean;
  excludedPlatforms?: string[];
  googleAdsPausedUntouched?: boolean;
  priorityOrder?: string[];
  selectedPlatformId?: string | null;
  selectionBasis?: string;
  allocations?: Record<string, SequentialAllocationEntry>;
  activePlatforms?: string[];
  totalAuthorizedDailyCad?: number;
  performanceComparison?: Array<{
    platform?: string;
    verifiedPurchases?: number;
    cpaUsd?: number | null;
    roas?: number | null;
    verifiedSpendUsd?: number;
  }>;
  recommendations?: Array<{
    type?: string;
    platform?: string | null;
    action?: string;
    reason?: string;
  }>;
  constraints?: Record<string, boolean>;
  requiresOwnerApprovalForActivation?: boolean;
  activated?: boolean;
  simulationOnly?: boolean;
};

type PreparedGrowthCampaign = {
  campaignName?: string;
  objective?: string;
  conversionEvent?: string;
  objectiveType?: string;
  geo?: string;
  languages?: string[];
  status?: string;
  livePublish?: boolean;
  ownerApproved?: boolean;
  promotionPolicy?: string;
  adGroupCount?: number;
  validation?: { ok?: boolean; errors?: string[] };
};

type GrowthSync = {
  configured?: boolean;
  connectionStatus?: string;
  campaignFound?: boolean;
  matches?: number;
  error?: string | null;
  tokenHealth?: { status?: string; valid?: boolean | null; warnings?: string[] } | null;
  tracking?: {
    verified?: boolean;
    uetTagConfigured?: boolean;
    tagConfigured?: boolean;
    capiConfigured?: boolean;
    stripePurchaseTrackingVerified?: boolean;
  };
};

type PlatformRow = {
  id: string;
  name?: string;
  connectionStatus?: string;
  protectionStatus?: string;
  deliveryStatus?: string;
  startupFunding?: StartupFunding | null;
  metaEligibility?: MetaEligibility | null;
  eligibility?: GrowthEligibility | null;
  bingEligibility?: GrowthEligibility | null;
  pinterestEligibility?: GrowthEligibility | null;
  sequentialAllocation?: SequentialAllocationEntry | null;
  fundingSource?: string;
  excludedFromGrowthStrategy?: boolean;
  authorizedDailyBudgetUsd?: number;
  authorizedDailyBudgetCad?: number;
  availableAdvertisingBalanceUsd?: number;
  availableAdvertisingBalanceCad?: number | null;
  confirmedRevenueUsd?: number;
  confirmedRevenueCad?: number | null;
  automatic20AllocationUsd?: number;
  automatic20AllocationCad?: number | null;
  reservedBudgetUsd?: number;
  reservedBudgetCad?: number | null;
  actualExpenditureTodayUsd?: number;
  actualExpenditureTodayCad?: number | null;
  actualExpenditureMonthUsd?: number;
  actualExpenditureMonthCad?: number | null;
  remainingFundsUsd?: number;
  remainingFundsCad?: number | null;
  purchases?: number;
  cpaUsd?: number | null;
  cpaCad?: number | null;
  roas?: number | null;
  advertisingProfitability?: string;
  netProfitAfterAdsUsd?: number;
  netProfitAfterAdsCad?: number | null;
  automaticActivationStatus?: string;
  suspensionReason?: string;
  googlePayForConversionsEligibility?: GooglePfc | null;
  ownerConfirmedPaused?: boolean;
  pendingIndependentVerification?: boolean;
  pauseVerificationStatus?: string;
  emergencyStop?: {
    platformStopped?: boolean;
    globalEmergencyStop?: boolean;
    ownerConfirmedPaused?: boolean;
  };
  conversionVerified?: boolean;
};

type StartupFunding = {
  status?: string;
  proposedMaxDepositCad?: number;
  authorizedDepositCad?: number;
  spentCad?: number;
  availableCad?: number;
  fixedLifetimeSpendLimitCad?: number | null;
  endDate?: string | null;
  minimumViableCampaignCad?: number | null;
  minimumDailyBudgetCad?: number | null;
  requiredAdditionalApprovalCad?: number | null;
  accountCurrency?: string | null;
  accountVerified?: boolean;
  accountVerificationReason?: string;
  campaignLimitCad?: number;
  campaignLimitPendingOwnerApproval?: boolean;
  accountDepositUsd?: number;
  accountDepositCad?: number | null;
  accountDepositCurrency?: string;
  depositStatus?: string;
  depositConfirmed?: boolean;
  depositDate?: string | null;
  gstHstCad?: number | null;
  excessDepositUnallocatedUsd?: number | null;
  excessDepositUnallocatedCad?: number | null;
  excessDepositNotAuthorizedForSpend?: boolean;
  ownerDepositIsBusinessRevenue?: boolean;
  ownerDepositCountedInNet20?: boolean;
  additionalPersonalFundingAllowed?: boolean;
  combinedDailyBudgetTargetCad?: number;
  combinedMonthlyCeilingCad?: number;
  taxesAndFeesVerified?: boolean;
  taxesAndFeesCad?: number | null;
  totalCashRequiredCad?: number | null;
  cashDepositCapCad?: number | null;
  taxesAndFeesWithinCap?: boolean;
  ownerApproved?: boolean;
  paymentVerified?: boolean;
  autoRenew?: boolean;
  autoRecharge?: boolean;
  personalFundingIsBusinessRevenue?: boolean;
  transitionToNet20?: boolean;
  fundingSource?: string;
  reasons?: string[];
};

type GooglePfc = {
  status?: string;
  eligible?: boolean;
  disabled?: boolean;
  billingMode?: string;
  biddingStrategy?: string;
  genuinePayForConversionsOnly?: boolean;
  ordinaryTargetCpaSubstitutionAllowed?: boolean;
  unapprovedConversionActionsCharged?: boolean;
  targetCpaUsd?: number | null;
  affordableTargetCpa?: { affordableTargetCpaUsd?: number; reason?: string };
  reasons?: string[];
  existingCampaign?: { name?: string; ownerPausedPreserved?: boolean };
};

type CentralFundDoc = {
  lastSyncAt?: string;
  trigger?: string;
  fund?: {
    confirmedEligibleRevenueUsd?: number;
    confirmedEligibleRevenueCad?: number | null;
    totalAdvertisingAllowanceUsd?: number;
    totalAdvertisingAllowanceCad?: number | null;
    reservedFundsUsd?: number;
    reservedFundsCad?: number | null;
    availableFundsUsd?: number;
    availableFundsCad?: number | null;
    outstandingLiabilitiesUsd?: number;
    monthlySpendUsd?: number;
    monthlySpendCad?: number | null;
    fxUsdCad?: number | null;
    safetyHoldActive?: boolean;
    safetyHold?: string | null;
    globalEmergencyStop?: boolean;
    startupFundingAvailableCad?: number;
    startupFundingIsBusinessRevenue?: boolean;
    startupFundingCampaignLimitCad?: number;
    startupFundingAccountDepositUsd?: number;
    startupFundingAccountDepositCad?: number | null;
    startupFundingDepositStatus?: string;
    startupFundingDepositConfirmed?: boolean;
    startupFundingGstHstCad?: number | null;
    startupFundingExcessUnallocatedUsd?: number | null;
    startupFundingExcessUnallocatedCad?: number | null;
    startupFundingExcessNotAuthorizedForSpend?: boolean;
    ownerDepositCountedInNet20?: boolean;
    additionalPersonalFundingAllowed?: boolean;
  };
  safetyHold?: {
    active?: boolean;
    safetyHold?: string | null;
    globalEmergencyStop?: boolean;
    platformStops?: Record<string, boolean>;
  };
  platforms?: PlatformRow[];
  startupFunding?: StartupFunding;
  metaEligibility?: MetaEligibility | null;
  bingEligibility?: GrowthEligibility | null;
  pinterestEligibility?: GrowthEligibility | null;
  sequentialAllocation?: SequentialAllocation | null;
  growthStrategy?: {
    strategy?: string;
    platformPriority?: string[];
    combinedDailyTargetCad?: number;
    combinedMonthlyCeilingCad?: number;
    googleAdsExcluded?: boolean;
    googleAdsPausedUntouched?: boolean;
    metaStartupFundsTransferable?: boolean;
    futureFunding?: string;
    additionalPersonalFundingAllowed?: boolean;
    autoRecharge?: boolean;
    autoRenew?: boolean;
  };
  bingCampaign?: PreparedGrowthCampaign;
  pinterestCampaign?: PreparedGrowthCampaign;
  bingSync?: GrowthSync;
  pinterestSync?: GrowthSync;
  metaCampaign?: {
    campaignName?: string;
    objective?: string;
    conversionEvent?: string;
    geo?: string;
    languages?: string[];
    placements?: Record<string, string[]>;
    sharedBudget?: boolean;
    status?: string;
    livePublish?: boolean;
    ownerApproved?: boolean;
  };
  metaSync?: {
    configured?: boolean;
    connectionStatus?: string;
    runtimeSecretsResolved?: string[];
    discovery?: { selectedAccountId?: string; ambiguous?: boolean; error?: string } | null;
    tokenHealth?: {
      status?: string;
      healthy?: boolean;
      valid?: boolean | null;
      daysRemaining?: number | null;
      expiresAt?: string | null;
      warnings?: string[];
    } | null;
    submission?: {
      ok?: boolean;
      submitted?: boolean;
      created?: boolean;
      duplicatePrevented?: boolean;
      campaignId?: string | null;
      adSetId?: string | null;
      adSetStatus?: string | null;
      adSetReadbackVerified?: boolean;
      plannedAdCount?: number;
      existingAdCount?: number;
      assetUploads?: number;
      allExpectedAdsPresent?: boolean;
      allPaused?: boolean;
      adIds?: Array<string | null>;
      status?: string;
      pausedVerified?: boolean;
      blocked?: string;
      error?: string;
    } | null;
    pageId?: string | null;
    pixelId?: string | null;
  };
  metaIntegrations?: {
    status?: string;
    configured?: boolean;
    blockers?: string[];
    missingSecrets?: string[];
    tokenPermissions?: {
      valid?: boolean | null;
      type?: string | null;
      scopes?: string[];
      adsPermissionsGranted?: boolean;
      sufficientForOwnAccount?: boolean;
      messagingScopes?: string[];
      error?: string | null;
    };
    adAccount?: {
      id?: string;
      accountId?: string;
      name?: string;
      currency?: string;
      accountStatus?: number | string | null;
      minDailyBudget?: number | null;
    } | null;
    websiteDataset?: {
      id?: string | null;
      name?: string;
      action?: string;
      configured?: boolean;
      recoveredExisting?: boolean;
      duplicatePrevented?: boolean;
    };
    capi?: { configured?: boolean; datasetId?: string | null; tokenConfigured?: boolean };
    pages?: Array<{
      id?: string;
      name?: string;
      instagramBusinessAccount?: { id?: string; username?: string | null } | null;
      connectedWhatsAppBusinessAccount?: { id?: string; name?: string | null } | null;
    }>;
    whatsapp?: {
      configured?: boolean;
      connected?: boolean;
      verified?: boolean;
      blocked?: string | null;
      businessAccount?: {
        id?: string;
        name?: string;
        accountReviewStatus?: string | null;
      } | null;
      phoneNumbers?: Array<{
        id?: string;
        verifiedName?: string | null;
        codeVerificationStatus?: string | null;
        displayPhoneNumber?: string | null;
      }>;
      error?: string | null;
    };
    threads?: {
      configured?: boolean;
      connected?: boolean;
      verified?: boolean;
      blocked?: string | null;
      profile?: { id?: string; username?: string | null } | null;
      error?: string | null;
    };
  } | null;
  proposedAllocationSimulation?: {
    enabled?: boolean;
    approved?: boolean;
    requiresOwnerApproval?: boolean;
    currentCeiling?: AllocationScenario;
    atApprovedGlobalCeiling?: AllocationScenario;
  };
  googleDisplayPfc?: GooglePfc;
  performance?: {
    totals?: {
      purchases?: number;
      spendingUsd?: number;
      spendingCad?: number | null;
      spendingTodayUsd?: number;
      spendingTodayCad?: number | null;
      confirmedRevenueUsd?: number;
      confirmedRevenueCad?: number | null;
      netProfitAfterAdsUsd?: number;
      netProfitAfterAdsCad?: number | null;
      cpaUsd?: number | null;
      cpaCad?: number | null;
      roas?: number | null;
    };
  };
  currencyDisplay?: { fxUsdCad?: number | null };
};

type AllocationScenario = {
  ceilingUsd?: number;
  ceilingCad?: number | null;
  effectiveAllocationUsd?: Record<string, number>;
  effectiveAllocationCad?: Record<string, number | null> | null;
  metaMinimumSatisfied?: boolean;
  metaShortfallFundedUsd?: number;
  ceilingUnchanged?: boolean;
  totalEffectiveUsd?: number;
  heldUnallocatedUsd?: number;
  simulationOnly?: boolean;
  approved?: boolean;
  activated?: boolean;
  requiresOwnerApproval?: boolean;
  reasons?: Record<string, string[]>;
};

type Props = { password: string; ownerPassword?: string };

export default function CentralAdvertisingFundPanel({ password, ownerPassword = '' }: Props) {
  const [status, setStatus] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const data = await fetchAdsGuardrailStatus(password);
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load central advertising fund');
    }
  }, [password]);

  useEffect(() => {
    void load();
  }, [load]);

  const runControl = async (
    action: 'global_stop' | 'clear_global_stop' | 'platform_stop' | 'clear_platform_stop',
    platform?: string
  ) => {
    if (!ownerPassword) {
      setError('Owner authorization is required for advertising emergency controls.');
      return;
    }
    try {
      setBusy(true);
      setError('');
      setMessage('');
      await postAdvertisingFundControl(ownerPassword, action, platform);
      setMessage(`Emergency control completed: ${action}${platform ? ` (${platform})` : ''}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Central advertising control failed');
    } finally {
      setBusy(false);
    }
  };

  const central = (status?.advertisingFund || null) as CentralFundDoc | null;
  const safety = (central?.safetyHold || status?.globalSafetyControl || null) as {
    active?: boolean;
    safetyHold?: string | null;
    globalEmergencyStop?: boolean;
    platformStops?: Record<string, boolean>;
  } | null;
  const holdActive = Boolean(safety?.active || status?.safetyHoldActive);
  const fund = central?.fund || {};
  const sequential = central?.sequentialAllocation || null;
  const bingCampaign = central?.bingCampaign || null;
  const pinterestCampaign = central?.pinterestCampaign || null;
  const bingEligibility = central?.bingEligibility || null;
  const pinterestEligibility = central?.pinterestEligibility || null;
  const bingSync = central?.bingSync || null;
  const pinterestSync = central?.pinterestSync || null;
  const metaIntegrations = central?.metaIntegrations || null;
  const platforms = central?.platforms || [];
  const startup = central?.startupFunding || null;
  const metaEligibility = central?.metaEligibility || null;
  const alloc = central?.proposedAllocationSimulation || null;
  const pfc = central?.googleDisplayPfc || null;
  const perf = central?.performance?.totals || null;
  const fx = central?.currencyDisplay?.fxUsdCad ?? fund.fxUsdCad ?? null;

  return (
    <section
      id="central-advertising-fund"
      className="admin-master__card"
      aria-label="Central Advertising Fund"
    >
      <h2>CENTRAL ADVERTISING FUND</h2>
      <p className="admin-master__lead">
        Global maximum 20% of verified eligible net revenue across all platforms (fees, taxes,
        refunds, disputes and chargebacks deducted; one shared allowance; no per-platform 20%).
        Impressions, clicks and engagement never increase spend.
      </p>
      <p className="admin-master__lead">
        Safety hold:{' '}
        <strong>
          {holdActive ? `${safety?.safetyHold || 'SETUP_SAFETY_HOLD'} ACTIVE` : 'off'}
        </strong>{' '}
        · Global emergency stop: <strong>{safety?.globalEmergencyStop ? 'ACTIVE' : 'off'}</strong> ·
        Last central sync: {central?.lastSyncAt || 'never'} · FX: 1 USD ={' '}
        {fx ? `${Number(fx).toFixed(4)} CAD` : 'unverified'}
      </p>
      {error ? (
        <p className="admin-master__alert" role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className="admin-master__lead">{message}</p> : null}

      <div className="admin-grid">
        <div>
          <strong>Confirmed eligible net revenue (month)</strong>
          <p className="admin-master__lead">
            <MoneyPair
              usd={fund.confirmedEligibleRevenueUsd}
              cad={fund.confirmedEligibleRevenueCad}
            />
          </p>
        </div>
        <div>
          <strong>Automatic 20% advertising allocation</strong>
          <p className="admin-master__lead">
            <MoneyPair
              usd={fund.totalAdvertisingAllowanceUsd}
              cad={fund.totalAdvertisingAllowanceCad}
            />
          </p>
        </div>
        <div>
          <strong>Reserved budget (15% safety + 13% tax)</strong>
          <p className="admin-master__lead">
            <MoneyPair usd={fund.reservedFundsUsd} cad={fund.reservedFundsCad} />
          </p>
        </div>
        <div>
          <strong>Available advertising funds</strong>
          <p className="admin-master__lead">
            <MoneyPair usd={fund.availableFundsUsd} cad={fund.availableFundsCad} />
          </p>
        </div>
        <div>
          <strong>Actual advertising expenditure</strong>
          <p className="admin-master__lead">
            Today: <MoneyPair usd={perf?.spendingTodayUsd} cad={perf?.spendingTodayCad} /> · Month:{' '}
            <MoneyPair usd={perf?.spendingUsd} cad={perf?.spendingCad} />
          </p>
        </div>
        <div>
          <strong>Purchases / CPA / ROAS / net profit after ads</strong>
          <p className="admin-master__lead">
            {perf?.purchases ?? 0} purchases · CPA {usdText(perf?.cpaUsd)} · ROAS{' '}
            {perf?.roas != null ? `${Number(perf.roas).toFixed(2)}×` : '—'} · Net after ads{' '}
            <MoneyPair usd={perf?.netProfitAfterAdsUsd} cad={perf?.netProfitAfterAdsCad} />
          </p>
        </div>
        <div>
          <strong>Outstanding advertising liabilities</strong>
          <p className="admin-master__lead">
            <MoneyPair usd={fund.outstandingLiabilitiesUsd} cad={undefined} />
          </p>
        </div>
        <div>
          <strong>Monthly tracked spend</strong>
          <p className="admin-master__lead">
            <MoneyPair usd={fund.monthlySpendUsd} cad={fund.monthlySpendCad} />
          </p>
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <h3>Meta (Facebook + Instagram) startup funding</h3>
        <p className="admin-master__lead">
          Status: {startup?.status || 'AWAITING_OWNER_APPROVAL'} · Account deposit{' '}
          {usdText(startup?.accountDepositUsd ?? fund.startupFundingAccountDepositUsd)}{' '}
          {startup?.accountDepositCad != null || fund.startupFundingAccountDepositCad != null
            ? `/ ${cadText(startup?.accountDepositCad ?? fund.startupFundingAccountDepositCad)}`
            : ''}{' '}
          · Deposit status{' '}
          {startup?.depositStatus || fund.startupFundingDepositStatus || 'UNFUNDED'} · Deposit date{' '}
          {startup?.depositDate || '—'} · GST/HST{' '}
          {cadText(startup?.gstHstCad ?? fund.startupFundingGstHstCad)} · Campaign limit{' '}
          {cadText(startup?.campaignLimitCad ?? fund.startupFundingCampaignLimitCad ?? 10)} (pending
          owner approval) · Excess deposit not authorized for spend{' '}
          <MoneyPair
            usd={startup?.excessDepositUnallocatedUsd ?? fund.startupFundingExcessUnallocatedUsd}
            cad={startup?.excessDepositUnallocatedCad ?? fund.startupFundingExcessUnallocatedCad}
          />{' '}
          · Owner deposit counted in net20:{' '}
          {startup?.ownerDepositCountedInNet20 || fund.ownerDepositCountedInNet20
            ? 'yes (blocked)'
            : 'no'}{' '}
          · Additional personal funding allowed:{' '}
          {startup?.additionalPersonalFundingAllowed || fund.additionalPersonalFundingAllowed
            ? 'yes (blocked)'
            : 'no'}{' '}
          · Combined daily budget target {cadText(startup?.combinedDailyBudgetTargetCad ?? 2)} ·
          Monthly ceiling {cadText(startup?.combinedMonthlyCeilingCad ?? 61)}
        </p>
        <p className="admin-master__lead">
          Proposed max one-time deposit {cadText(startup?.proposedMaxDepositCad ?? 10)} · Authorized{' '}
          {cadText(startup?.authorizedDepositCad ?? 0)} · Available{' '}
          {cadText(startup?.availableCad ?? 0)} · Fixed lifetime limit{' '}
          {cadText(startup?.fixedLifetimeSpendLimitCad)} · Taxes/fees:{' '}
          {startup?.taxesAndFeesVerified ? cadText(startup?.taxesAndFeesCad) : 'UNVERIFIED'} · Total
          cash required {cadText(startup?.totalCashRequiredCad)} of cash cap{' '}
          {cadText(startup?.cashDepositCapCad ?? 10)} · Within cap:{' '}
          {startup?.taxesAndFeesWithinCap ? 'yes' : 'no'} · End date {startup?.endDate || 'not set'}{' '}
          · Account {startup?.accountVerified ? 'verified' : 'unverified'} (
          {startup?.accountVerificationReason || 'pending'}) · Owner approved:{' '}
          {startup?.ownerApproved ? 'yes' : 'no'} · Auto-renew:{' '}
          {startup?.autoRenew ? 'ON (blocked)' : 'off'} · Auto-recharge:{' '}
          {startup?.autoRecharge ? 'ON (blocked)' : 'off'} · Personal funding counted as business
          revenue: {startup?.personalFundingIsBusinessRevenue ? 'yes (blocked)' : 'no'}.
        </p>
        {startup?.requiredAdditionalApprovalCad ? (
          <p className="admin-master__alert">
            Minimum viable Meta campaign requires {cadText(startup.requiredAdditionalApprovalCad)} —
            remains PAUSED pending explicit owner approval.
          </p>
        ) : null}
        {startup?.reasons?.length ? (
          <p className="admin-master__lead">Reasons: {startup.reasons.join('; ')}</p>
        ) : null}
      </div>

      <div style={{ marginTop: 14 }}>
        <h3>Meta independent eligibility (Facebook + Instagram)</h3>
        <p className="admin-master__lead">
          Google Ads OAuth required: {metaEligibility?.googleAdsOAuthRequired ? 'yes' : 'no'} ·
          Independent of Google Ads: {metaEligibility?.independentOfGoogleAdsOAuth ? 'yes' : 'no'} ·
          Status: {metaEligibility?.status || 'BLOCKED'} · Ready for owner approval:{' '}
          {metaEligibility?.readyForOwnerApproval ? 'yes' : 'no'} · Ready to activate:{' '}
          {metaEligibility?.readyToActivate ? 'yes' : 'no'}
        </p>
        {metaEligibility?.proposed ? (
          <p className="admin-master__lead">
            Proposed exact expenditure {cadText(metaEligibility.proposed.exactExpenditureCad)} ·
            Lifetime budget {cadText(metaEligibility.proposed.lifetimeBudgetCad)} · Taxes/fees{' '}
            {cadText(metaEligibility.proposed.taxesAndFeesCad)} · Total cash{' '}
            {cadText(metaEligibility.proposed.totalCashRequiredCad)} · End date{' '}
            {metaEligibility.proposed.endDate || 'not set'} · Max one-time cap{' '}
            {cadText(metaEligibility.proposed.maxOneTimeCashCapCad ?? 10)} · Owner approved:{' '}
            {metaEligibility.approval?.campaignApprovedByOwner ? 'yes' : 'no'} · Exact expenditure
            approved: {metaEligibility.approval?.exactExpenditureApproved ? 'yes' : 'no'} · Meta
            safety hold released:{' '}
            {metaEligibility.approval?.safetyHoldReleasedForMeta ? 'yes' : 'no'}
          </p>
        ) : null}
        {metaEligibility?.blockers?.length ? (
          <p className="admin-master__lead">Meta blockers: {metaEligibility.blockers.join('; ')}</p>
        ) : null}
      </div>

      <div style={{ marginTop: 14 }}>
        <h3>Unified sequential multi-platform strategy (Bing → Meta → Pinterest)</h3>
        <p className="admin-master__lead">
          Strategy:{' '}
          {central?.growthStrategy?.strategy ||
            sequential?.strategy ||
            'sequential_single_platform'}{' '}
          · Combined daily target {cadText(sequential?.combinedDailyTargetCad ?? 2)} · Combined
          monthly ceiling {cadText(sequential?.combinedMonthlyCeilingCad ?? 61)} · Monthly spend{' '}
          {cadText(
            sequential?.remainingMonthlyCeilingCad != null
              ? (sequential?.combinedMonthlyCeilingCad ?? 61) -
                  sequential.remainingMonthlyCeilingCad
              : undefined
          )}{' '}
          · Remaining monthly {cadText(sequential?.remainingMonthlyCeilingCad)} · Eligible daily
          target {cadText(sequential?.eligibleDailyTargetCad)} · Net20 available{' '}
          <MoneyPair usd={sequential?.net20AvailableUsd} cad={sequential?.net20AvailableCad} /> ·
          Meta startup available {cadText(sequential?.metaStartupAvailableCad)} (not transferable:{' '}
          {sequential?.metaStartupTransferable ? 'yes (blocked)' : 'no'}) · Google Ads excluded{' '}
          {sequential?.googleAdsPausedUntouched ? '(paused/untouched)' : ''} · Priority{' '}
          {(sequential?.priorityOrder || ['bing_ads', 'meta_ads', 'pinterest_ads']).join(' → ')}
        </p>
        <p className="admin-master__lead">
          Selected platform: {sequential?.selectedPlatformId || 'none'} · Selection basis:{' '}
          {sequential?.selectionBasis || '—'} · Active platforms:{' '}
          {(sequential?.activePlatforms || []).join(', ') || 'none'} · Total authorized daily{' '}
          {cadText(sequential?.totalAuthorizedDailyCad ?? 0)} · Single platform only:{' '}
          {sequential?.constraints?.singleActivePlatformOnly ? 'yes' : 'no'} · Combined daily cap
          enforced: {sequential?.constraints?.combinedDailyCapEnforced ? 'yes' : 'no'} · Combined
          monthly cap enforced: {sequential?.constraints?.combinedMonthlyCapEnforced ? 'yes' : 'no'}{' '}
          · Simulation only: {sequential?.simulationOnly ? 'yes' : 'no'} · Activated:{' '}
          {sequential?.activated ? 'yes' : 'no'}
        </p>
        {Object.values(sequential?.allocations || {}).map((a) => (
          <p key={a.platform} className="admin-master__lead">
            {a.platform}: eligible {a.eligible ? 'yes' : 'no'} · Funding source{' '}
            {a.fundingSource || 'NONE'} · Funding available {cadText(a.fundingAvailableCad)} ·
            Authorized daily {cadText(a.authorizedDailyCad ?? 0)} · Reason {a.reason || '—'} ·
            Verified purchases {a.performance?.verifiedPurchases ?? 0} · CPA{' '}
            {usdText(a.performance?.cpaUsd)} · ROAS{' '}
            {a.performance?.roas != null ? `${Number(a.performance.roas).toFixed(2)}×` : '—'} ·
            Spend <MoneyPair usd={a.performance?.verifiedSpendUsd} cad={null} />
          </p>
        ))}
        {sequential?.performanceComparison?.length ? (
          <p className="admin-master__lead">
            Performance comparison (verified purchases only):{' '}
            {sequential.performanceComparison
              .map(
                (c) =>
                  `${c.platform}: ${c.verifiedPurchases ?? 0} purchases · CPA ${usdText(c.cpaUsd)} · ROAS ${
                    c.roas != null ? `${Number(c.roas).toFixed(2)}×` : '—'
                  }`
              )
              .join(' | ')}
          </p>
        ) : null}
        {sequential?.recommendations?.length ? (
          <p className="admin-master__lead">
            Recommendations:{' '}
            {sequential.recommendations
              .map(
                (r) =>
                  `${r.type || 'RECOMMENDATION'} (${r.platform || 'all'}): ${r.action || ''} — ${r.reason || ''}`
              )
              .join(' | ')}
          </p>
        ) : null}
      </div>

      <div style={{ marginTop: 14 }}>
        <h3>Prepared Microsoft Bing Ads campaign</h3>
        <p className="admin-master__lead">
          {bingCampaign?.campaignName || 'Resumora_Launch_Bing_Search'} · Objective{' '}
          {bingCampaign?.objective || 'PURCHASE_CONVERSIONS'} · Conversion{' '}
          {bingCampaign?.conversionEvent || 'purchase'} · Geo {bingCampaign?.geo || 'CA'} ·
          Languages {(bingCampaign?.languages || ['EN', 'FR', 'ES']).join('/')} · Status{' '}
          {bingCampaign?.status || 'PAUSED_PREPARED'} · Published:{' '}
          {bingCampaign?.livePublish ? 'yes' : 'no'} · Live connection:{' '}
          {bingSync?.connectionStatus || 'NOT_CONFIGURED'} · Submitted campaign ID:{' '}
          {bingSync?.campaignFound && sequential ? 'see live discovery' : 'none'} · Token health:{' '}
          {bingSync?.tokenHealth?.status || 'UNVERIFIED'} · UET configured:{' '}
          {bingSync?.tracking?.uetTagConfigured ? 'yes' : 'no'} · Stripe purchase tracking verified:{' '}
          {bingSync?.tracking?.stripePurchaseTrackingVerified ? 'yes' : 'no'} · Eligibility:{' '}
          {bingEligibility?.status || 'BLOCKED'} · Owner approved:{' '}
          {bingCampaign?.ownerApproved ? 'yes' : 'no'}
        </p>
        {bingEligibility?.blockers?.length ? (
          <p className="admin-master__lead">Bing blockers: {bingEligibility.blockers.join('; ')}</p>
        ) : null}
      </div>

      <div style={{ marginTop: 14 }}>
        <h3>Prepared Pinterest Ads campaign</h3>
        <p className="admin-master__lead">
          {pinterestCampaign?.campaignName || 'Resumora_Launch_Pinterest_Conversions'} · Objective{' '}
          {pinterestCampaign?.objective || pinterestCampaign?.objectiveType || 'WEB_CONVERSIONS'} ·
          Conversion {pinterestCampaign?.conversionEvent || 'checkout'} · Geo{' '}
          {pinterestCampaign?.geo || 'CA'} · Languages{' '}
          {(pinterestCampaign?.languages || ['EN', 'FR', 'ES']).join('/')} · Status{' '}
          {pinterestCampaign?.status || 'PAUSED_PREPARED'} · Published:{' '}
          {pinterestCampaign?.livePublish ? 'yes' : 'no'} · Live connection:{' '}
          {pinterestSync?.connectionStatus || 'NOT_CONFIGURED'} · Campaign found:{' '}
          {pinterestSync?.campaignFound ? 'yes' : 'no'} · Token health:{' '}
          {pinterestSync?.tokenHealth?.status || 'UNVERIFIED'} · Tag configured:{' '}
          {pinterestSync?.tracking?.tagConfigured ? 'yes' : 'no'} · CAPI configured:{' '}
          {pinterestSync?.tracking?.capiConfigured ? 'yes' : 'no'} · Stripe purchase tracking
          verified: {pinterestSync?.tracking?.stripePurchaseTrackingVerified ? 'yes' : 'no'} ·
          Eligibility: {pinterestEligibility?.status || 'BLOCKED'} · Owner approved:{' '}
          {pinterestCampaign?.ownerApproved ? 'yes' : 'no'}
        </p>
        {pinterestEligibility?.blockers?.length ? (
          <p className="admin-master__lead">
            Pinterest blockers: {pinterestEligibility.blockers.join('; ')}
          </p>
        ) : null}
      </div>

      <div style={{ marginTop: 14 }}>
        <h3>Legacy channel allocation simulation (audit only — not active)</h3>
        <p className="admin-master__lead">
          Legacy simulation retained for historical reference only; active unified strategy is the
          sequential CA$2/day / CA$61/month engine above with Google Ads excluded. Owner approval
          required: {alloc?.requiresOwnerApproval ? 'yes' : 'no'}.
        </p>
        {alloc?.atApprovedGlobalCeiling ? (
          <p className="admin-master__lead">
            At global ceiling {usdText(alloc.atApprovedGlobalCeiling.ceilingUsd)} (unchanged):
            Google {usdText(alloc.atApprovedGlobalCeiling.effectiveAllocationUsd?.google)} / Meta{' '}
            {usdText(alloc.atApprovedGlobalCeiling.effectiveAllocationUsd?.meta)} / LinkedIn{' '}
            {usdText(alloc.atApprovedGlobalCeiling.effectiveAllocationUsd?.linkedin)} / TikTok{' '}
            {usdText(alloc.atApprovedGlobalCeiling.effectiveAllocationUsd?.tiktok)} · Meta minimum
            satisfied: {alloc.atApprovedGlobalCeiling.metaMinimumSatisfied ? 'yes' : 'no'} ·
            Unallocated/held {usdText(alloc.atApprovedGlobalCeiling.heldUnallocatedUsd)} · Ceiling
            unchanged: {alloc.atApprovedGlobalCeiling.ceilingUnchanged ? 'yes' : 'no'}.
          </p>
        ) : null}
        {alloc?.currentCeiling ? (
          <p className="admin-master__lead">
            At current net20 ceiling {usdText(alloc.currentCeiling.ceilingUsd)}: effective total{' '}
            {usdText(alloc.currentCeiling.totalEffectiveUsd)}
          </p>
        ) : null}
      </div>

      <div style={{ marginTop: 14 }}>
        <h3>Prepared Meta campaign</h3>
        <p className="admin-master__lead">
          {central?.metaCampaign?.campaignName || 'Resumora_Launch_Meta_Conversions'} · Objective{' '}
          {central?.metaCampaign?.objective || 'OUTCOME_SALES'} · Conversion{' '}
          {central?.metaCampaign?.conversionEvent || 'PURCHASE'} · Geo{' '}
          {central?.metaCampaign?.geo || 'CA'} · Languages{' '}
          {(central?.metaCampaign?.languages || ['EN', 'FR', 'ES']).join('/')} · Shared budget{' '}
          {central?.metaCampaign?.sharedBudget ? 'yes' : 'no'} · Placements Facebook+Instagram+
          Threads Feed/Stories/Reels · Status {central?.metaCampaign?.status || 'PAUSED_PREPARED'} ·
          Published: {central?.metaCampaign?.livePublish ? 'yes' : 'no'} · Live connection:{' '}
          {central?.metaSync?.connectionStatus || 'NOT_CONFIGURED'} · Submitted campaign ID:{' '}
          {central?.metaSync?.submission?.campaignId || 'none'} · Ad set ID:{' '}
          {central?.metaSync?.submission?.adSetId || 'none'} · Paused ads:{' '}
          {central?.metaSync?.submission?.allPaused
            ? `${central.metaSync.submission.adIds?.length || 0} verified PAUSED`
            : `${central?.metaSync?.submission?.existingAdCount ?? 0} existing`}{' '}
          · Paused submission:{' '}
          {central?.metaSync?.submission?.submitted
            ? central.metaSync.submission.pausedVerified ||
              central.metaSync.submission.adSetReadbackVerified
              ? 'PAUSED verified'
              : central.metaSync.submission.status || 'submitted'
            : central?.metaSync?.submission?.blocked ||
              central?.metaSync?.submission?.error ||
              'not submitted'}{' '}
          · Token health: {central?.metaSync?.tokenHealth?.status || 'UNVERIFIED'}
          {central?.metaSync?.tokenHealth?.daysRemaining != null
            ? ` (${central.metaSync.tokenHealth.daysRemaining} days remaining)`
            : ''}
          {central?.metaSync?.tokenHealth?.expiresAt
            ? ` · Expires ${central.metaSync.tokenHealth.expiresAt}`
            : ''}
        </p>
      </div>

      <div style={{ marginTop: 14 }}>
        <h3>Meta integration readiness — Pages, dataset/Pixel, CAPI, WhatsApp, Threads</h3>
        <p className="admin-master__lead">
          Integration status: {metaIntegrations?.status || 'BLOCKED'} · Token valid:{' '}
          {metaIntegrations?.tokenPermissions?.valid ? 'yes' : 'no'} · ads_management/ads_read:{' '}
          {metaIntegrations?.tokenPermissions?.adsPermissionsGranted ? 'granted' : 'missing'} ·
          Sufficient for own ad account:{' '}
          {metaIntegrations?.tokenPermissions?.sufficientForOwnAccount ? 'yes' : 'no'} · Token
          scopes: {(metaIntegrations?.tokenPermissions?.scopes || []).join(', ') || 'none'} · Ad
          account: {metaIntegrations?.adAccount?.accountId || 'unverified'}
          {metaIntegrations?.adAccount?.currency
            ? ` (${metaIntegrations.adAccount.currency})`
            : ''}{' '}
          · Website dataset: {metaIntegrations?.websiteDataset?.id || 'missing'} (
          {metaIntegrations?.websiteDataset?.action || 'blocked'}
          {metaIntegrations?.websiteDataset?.duplicatePrevented ? ', duplicate-safe' : ''}) · CAPI:{' '}
          {metaIntegrations?.capi?.configured ? 'configured' : 'not configured'} · Pages:{' '}
          {(metaIntegrations?.pages || []).map((p) => p.name || p.id).join(', ') || 'none'} ·
          Instagram linked:{' '}
          {(metaIntegrations?.pages || []).some((p) => p.instagramBusinessAccount) ? 'yes' : 'no'} ·
          WhatsApp:{' '}
          {metaIntegrations?.whatsapp?.verified
            ? `verified (${metaIntegrations.whatsapp.phoneNumbers?.length || 0} phone)`
            : metaIntegrations?.whatsapp?.blocked || 'not verified'}{' '}
          {metaIntegrations?.whatsapp?.businessAccount?.accountReviewStatus
            ? `· WABA review ${metaIntegrations.whatsapp.businessAccount.accountReviewStatus}`
            : ''}{' '}
          · Threads:{' '}
          {metaIntegrations?.threads?.connected
            ? `connected @${metaIntegrations.threads.profile?.username || metaIntegrations.threads.profile?.id}`
            : metaIntegrations?.threads?.blocked || 'not connected'}
        </p>
        {metaIntegrations?.missingSecrets?.length ? (
          <p className="admin-master__lead">
            Missing secrets: {metaIntegrations.missingSecrets.join(', ')}
          </p>
        ) : null}
        {metaIntegrations?.blockers?.length ? (
          <p className="admin-master__lead">
            Meta integration blockers: {metaIntegrations.blockers.join('; ')}
          </p>
        ) : null}
      </div>

      <div style={{ marginTop: 14 }}>
        <h3>Google Display — genuine Pay for Conversions readiness</h3>
        <p className="admin-master__lead">
          Status: {pfc?.status || 'DISABLED_PENDING_ELIGIBILITY'} · Billing mode:{' '}
          {pfc?.billingMode || 'PAY_FOR_CONVERSIONS'} · Bidding:{' '}
          {pfc?.biddingStrategy || 'TARGET_CPA'} · Ordinary Target CPA substitution allowed:{' '}
          {pfc?.ordinaryTargetCpaSubstitutionAllowed ? 'YES (blocked)' : 'no'} · Unapproved
          conversion actions charged:{' '}
          {pfc?.unapprovedConversionActionsCharged ? 'YES (blocked)' : 'no'} · Affordable Target
          CPA: {usdText(pfc?.affordableTargetCpa?.affordableTargetCpaUsd)} · Target CPA:{' '}
          {usdText(pfc?.targetCpaUsd)} · Existing campaign{' '}
          {pfc?.existingCampaign?.name || 'Power Resume Builder'} manual pause preserved:{' '}
          {pfc?.existingCampaign?.ownerPausedPreserved ? 'yes' : 'no'}.
        </p>
        {pfc?.reasons?.length ? (
          <p className="admin-master__lead">Eligibility blockers: {pfc.reasons.join('; ')}</p>
        ) : null}
      </div>

      <div style={{ marginTop: 14 }}>
        <h3>Per-platform status</h3>
        {platforms.length === 0 ? (
          <p className="admin-master__lead">Central fund not synchronized yet.</p>
        ) : null}
        {platforms.map((p) => (
          <div key={p.id} className="admin-master__card" style={{ marginBottom: 8 }}>
            <strong>{p.name || p.id}</strong>
            <p className="admin-master__lead">
              Connection: {p.connectionStatus || 'NOT_CONFIGURED'} · Protection:{' '}
              {p.protectionStatus || 'UNVERIFIED'} · Activation:{' '}
              {p.automaticActivationStatus || 'PAUSED_OR_BLOCKED'} · Suspension reason:{' '}
              {p.suspensionReason || 'unverified'}
              {p.ownerConfirmedPaused || p.pauseVerificationStatus === 'OWNER_CONFIRMED_PAUSED'
                ? ` · Pause: ${p.pauseVerificationStatus || 'OWNER_CONFIRMED_PAUSED'}${p.pendingIndependentVerification ? ' (pending independent verification)' : ''}`
                : ''}
            </p>
            <p className="admin-master__lead">
              Authorized daily budget: {usdText(p.authorizedDailyBudgetUsd)}{' '}
              {p.authorizedDailyBudgetCad != null ? `/ ${cadText(p.authorizedDailyBudgetCad)}` : ''}{' '}
              {p.sequentialAllocation
                ? `· Sequential allocation ${cadText(p.sequentialAllocation.authorizedDailyCad ?? 0)} (${p.sequentialAllocation.fundingSource || 'NONE'} — ${p.sequentialAllocation.reason || '—'}) `
                : ''}
              · Startup funding: {p.startupFunding ? p.startupFunding.status : 'not applicable'} ·
              Available advertising balance:{' '}
              <MoneyPair
                usd={p.availableAdvertisingBalanceUsd}
                cad={p.availableAdvertisingBalanceCad}
              />
            </p>
            <p className="admin-master__lead">
              Confirmed revenue:{' '}
              <MoneyPair usd={p.confirmedRevenueUsd} cad={p.confirmedRevenueCad} /> · Automatic 20%
              allocation:{' '}
              <MoneyPair usd={p.automatic20AllocationUsd} cad={p.automatic20AllocationCad} /> ·
              Reserved budget: <MoneyPair usd={p.reservedBudgetUsd} cad={p.reservedBudgetCad} />
            </p>
            <p className="admin-master__lead">
              Actual spend today:{' '}
              <MoneyPair usd={p.actualExpenditureTodayUsd} cad={p.actualExpenditureTodayCad} /> ·
              Month:{' '}
              <MoneyPair usd={p.actualExpenditureMonthUsd} cad={p.actualExpenditureMonthCad} /> ·
              Remaining funds: <MoneyPair usd={p.remainingFundsUsd} cad={p.remainingFundsCad} />
            </p>
            <p className="admin-master__lead">
              Purchases: {p.purchases ?? 0} · CPA: <MoneyPair usd={p.cpaUsd} cad={p.cpaCad} /> ·
              ROAS: {p.roas != null ? `${Number(p.roas).toFixed(2)}×` : '—'} · Advertising
              profitability: {p.advertisingProfitability || 'NO_SPEND'} · Net profit after ads:{' '}
              <MoneyPair usd={p.netProfitAfterAdsUsd} cad={p.netProfitAfterAdsCad} /> · Conversion
              verified: {p.conversionVerified ? 'yes' : 'no'}
            </p>
            {p.googlePayForConversionsEligibility ? (
              <p className="admin-master__lead">
                Google Pay for Conversions eligibility:{' '}
                {p.googlePayForConversionsEligibility.status || 'DISABLED_PENDING_ELIGIBILITY'} ·
                Genuine PFC only:{' '}
                {p.googlePayForConversionsEligibility.genuinePayForConversionsOnly ? 'yes' : 'no'}
              </p>
            ) : null}
            {p.bingEligibility || p.pinterestEligibility || p.eligibility ? (
              <p className="admin-master__lead">
                Eligibility:{' '}
                {(p.bingEligibility || p.pinterestEligibility || p.eligibility)?.status ||
                  'BLOCKED'}{' '}
                · Ready to activate:{' '}
                {(p.bingEligibility || p.pinterestEligibility || p.eligibility)?.readyToActivate
                  ? 'yes'
                  : 'no'}{' '}
                · Blockers:{' '}
                {(
                  (p.bingEligibility || p.pinterestEligibility || p.eligibility)?.blockers || []
                ).join('; ') || 'none'}
              </p>
            ) : null}
            {p.excludedFromGrowthStrategy ? (
              <p className="admin-master__lead">
                Excluded from the three-platform growth strategy — preserved paused and untouched.
              </p>
            ) : null}
            {ownerPassword ? (
              <button
                type="button"
                className="admin-master__btn admin-master__btn--ghost"
                disabled={busy}
                onClick={() =>
                  void runControl(
                    safety?.platformStops?.[p.id] || p.emergencyStop?.platformStopped
                      ? 'clear_platform_stop'
                      : 'platform_stop',
                    p.id
                  )
                }
              >
                {safety?.platformStops?.[p.id] || p.emergencyStop?.platformStopped
                  ? `Clear ${p.name || p.id} emergency stop`
                  : `${p.name || p.id} emergency stop`}
              </button>
            ) : null}
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
        <button
          type="button"
          className="admin-master__btn"
          disabled={busy}
          onClick={() => void load()}
        >
          Refresh central fund
        </button>
        <button
          type="button"
          className="admin-master__btn admin-master__btn--ghost"
          disabled={busy || !ownerPassword}
          onClick={() => void runControl('global_stop')}
        >
          Global emergency stop
        </button>
        <button
          type="button"
          className="admin-master__btn admin-master__btn--ghost"
          disabled={busy || !ownerPassword}
          onClick={() => void runControl('clear_global_stop')}
        >
          Clear global stop
        </button>
      </div>
    </section>
  );
}

import { useCallback, useEffect, useState } from 'react';
import {
  fetchAdsGuardrailStatus,
  postGoogleAdsControl,
  postAdvertisingFundControl,
} from '../lib/adminApi';

type GoogleAdsLive = {
  connectionStatus?: string;
  connectionVerified?: boolean;
  protectionStatus?: string;
  pauseReason?: string | null;
  warnings?: string[];
  errors?: string[];
  lastSyncAt?: string | null;
  lastSuccessSyncAt?: string | null;
  ownerManualPause?: boolean;
  ownerConfirmedPaused?: boolean;
  ownerPauseVerification?: {
    status?: string;
    pendingIndependentVerification?: boolean;
    note?: string;
  } | null;
  conversionActions?: Array<{
    id?: string;
    name?: string;
    status?: string;
    type?: string;
    category?: string;
  }>;
  billingInfo?: {
    accessible?: boolean;
    errors?: string[];
  } | null;
  readbackVerified?: boolean;
  campaign?: {
    id?: string | null;
    name?: string;
    status?: string;
    budgetAmountCad?: number;
    advertisingChannelType?: string;
  } | null;
  account?: { id?: string; currencyCode?: string; timeZone?: string } | null;
  finance?: {
    realizedRevenueMonthUsd?: number;
    sharedGoogleEffectiveUsd?: number | null;
    googleAuthorizedDailyBudgetCad?: number;
    availableAdvertisingFundsCad?: number;
    actualSpendTodayCad?: number | null;
    actualSpendMonthCad?: number | null;
    monthlyCeilingCad?: number;
    monthlyRemainingCad?: number;
    promoCreditAvailableCad?: number;
    promoCreditStatus?: string;
    reserveCad?: number;
    outstandingLiabilitiesCad?: number;
    spendReliable?: boolean;
    personalPaymentRecordedCad?: number;
    personalPaymentIsBusinessRevenue?: boolean;
    usdCadRate?: number | null;
  };
};

type Props = {
  password: string;
  ownerPassword?: string;
};

function cad(v: number | null | undefined) {
  if (v == null || !Number.isFinite(Number(v))) return '-';
  return `CA$${Number(v).toFixed(2)}`;
}

function usd(v: number | null | undefined) {
  if (v == null || !Number.isFinite(Number(v))) return '-';
  return `$${Number(v).toFixed(2)}`;
}

export default function GoogleAdsProtectionPanel({ password, ownerPassword = '' }: Props) {
  const [status, setStatus] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const data = await fetchAdsGuardrailStatus(password);
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Google Ads protection status');
    }
  }, [password]);

  useEffect(() => {
    void load();
  }, [load]);

  const runControl = async (action: 'sync_now' | 'emergency_pause' | 'clear_manual_pause') => {
    if (!ownerPassword) {
      setError('Owner authorization is required for Google Ads control actions.');
      return;
    }
    try {
      setBusy(true);
      setError('');
      setMessage('');
      await postGoogleAdsControl(ownerPassword, action);
      setMessage(`Action completed: ${action}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Ads control action failed');
    } finally {
      setBusy(false);
    }
  };

  const runFundControl = async (
    action: 'global_stop' | 'clear_global_stop' | 'platform_stop' | 'clear_platform_stop',
    platform?: string
  ) => {
    if (!ownerPassword) {
      setError('Owner authorization is required for advertising fund control actions.');
      return;
    }
    try {
      setBusy(true);
      setError('');
      setMessage('');
      await postAdvertisingFundControl(ownerPassword, action, platform);
      setMessage(`Action completed: ${action}${platform ? ` (${platform})` : ''}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Advertising fund control action failed');
    } finally {
      setBusy(false);
    }
  };

  const live = (status?.googleAdsLive || null) as GoogleAdsLive | null;
  const fin = live?.finance || {};
  const safety = (status?.globalSafetyControl || null) as {
    active?: boolean;
    safetyHold?: string;
    globalEmergencyStop?: boolean;
    unverifiedPlatforms?: string[];
    ownerConfirmedPausedPlatforms?: string[];
    platformPauseStatus?: Record<
      string,
      { status?: string; verifiedPaused?: boolean; ownerConfirmedPaused?: boolean; note?: string }
    >;
  } | null;
  const central = (status?.advertisingFund || null) as {
    lastSyncAt?: string;
    trigger?: string;
    fund?: {
      confirmedEligibleRevenueUsd?: number;
      totalAdvertisingAllowanceUsd?: number;
      availableFundsUsd?: number;
      reservedFundsUsd?: number;
      outstandingLiabilitiesUsd?: number;
      monthlySpendUsd?: number;
      safetyHoldActive?: boolean;
      globalEmergencyStop?: boolean;
    };
    platforms?: Array<{
      id: string;
      name: string;
      connectionStatus: string;
      protectionStatus: string;
      authorizedDailyBudgetCad: number;
      deliveryStatus: string;
      autoActivationStatus: string;
      suspensionReason: string;
      actualSpendMonthCad: number | null;
      conversionVerified: boolean;
      ownerConfirmedPaused?: boolean;
      pendingIndependentVerification?: boolean;
      pauseVerificationStatus?: string;
      ownerPauseNote?: string;
    }>;
  } | null;
  const connectedVerified =
    live?.connectionStatus === 'CONNECTED_AND_VERIFIED' && live?.connectionVerified === true;
  const statusLabel =
    live?.connectionStatus || String(status?.googleAdsConnectionStatus || 'NOT_SYNCHRONIZED');

  return (
    <section className="admin-master__card" aria-label="Google Ads 20% funding protection">
      <h2>Google Ads 20% Funding Protection</h2>
      <p className="admin-master__lead">
        Shared net20 guardrail → Google Ads live control (CA$2/day cap, CA$61/month ceiling,
        verified promo credit, reserves, liabilities).
      </p>
      <p>
        <strong>
          {connectedVerified ? 'CONNECTED AND VERIFIED' : statusLabel.replace(/_/g, ' ')}
        </strong>
        {live?.protectionStatus ? ` · Protection: ${live.protectionStatus}` : ''}
      </p>
      {live?.pauseReason ? (
        <p className="admin-master__alert" role="alert">
          Pause reason: {live.pauseReason}
        </p>
      ) : null}
      {error ? (
        <p className="admin-master__alert" role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className="admin-master__lead">{message}</p> : null}
      <div className="admin-grid">
        <div>
          <strong>Live campaign</strong>
          <p className="admin-master__lead">
            {live?.campaign
              ? `${live.campaign.name || 'Power Resume Builder'} · ${live.campaign.status || 'UNKNOWN'} · ${cad(live.campaign.budgetAmountCad)}/day · ${live.campaign.advertisingChannelType || 'SMART'}`
              : 'Not verified (no live Google Ads API communication yet)'}
          </p>
        </div>
        <div>
          <strong>Realized revenue (month)</strong>
          <p className="admin-master__lead">{usd(fin.realizedRevenueMonthUsd)}</p>
        </div>
        <div>
          <strong>Total 20% advertising allocation / shared Google cap</strong>
          <p className="admin-master__lead">
            {usd(fin.realizedRevenueMonthUsd ? Number(fin.realizedRevenueMonthUsd) * 0.2 : 0)} total
            · Google cap {usd(fin.sharedGoogleEffectiveUsd)}
          </p>
        </div>
        <div>
          <strong>Google Ads authorized allocation</strong>
          <p className="admin-master__lead">{cad(fin.googleAuthorizedDailyBudgetCad)}/day</p>
        </div>
        <div>
          <strong>Available advertising funds</strong>
          <p className="admin-master__lead">{cad(fin.availableAdvertisingFundsCad)}</p>
        </div>
        <div>
          <strong>Actual advertising spend</strong>
          <p className="admin-master__lead">
            Today {cad(fin.actualSpendTodayCad)} · Month {cad(fin.actualSpendMonthCad)}
            {fin.spendReliable === false ? ' (unverified)' : ''}
          </p>
        </div>
        <div>
          <strong>Remaining monthly allowance</strong>
          <p className="admin-master__lead">
            {cad(fin.monthlyRemainingCad)} of {cad(fin.monthlyCeilingCad)}
          </p>
        </div>
        <div>
          <strong>Promotional credit balance</strong>
          <p className="admin-master__lead">
            {cad(fin.promoCreditAvailableCad)} available · status{' '}
            {fin.promoCreditStatus || 'unverified'}
          </p>
        </div>
        <div>
          <strong>Reserve / outstanding liabilities</strong>
          <p className="admin-master__lead">
            reserve {cad(fin.reserveCad)} · liabilities {cad(fin.outstandingLiabilitiesCad)}
          </p>
        </div>
        <div>
          <strong>Personal payment (separate, not revenue)</strong>
          <p className="admin-master__lead">
            {cad(fin.personalPaymentRecordedCad)} recorded · verified: no · owner_funded: off
          </p>
        </div>
        <div>
          <strong>Last sync</strong>
          <p className="admin-master__lead">
            Last sync {live?.lastSyncAt || '-'} · Last success {live?.lastSuccessSyncAt || '-'} ·
            Read-back {live?.readbackVerified ? 'verified' : 'unverified'}
          </p>
        </div>
        <div>
          <strong>Manual pause</strong>
          <p className="admin-master__lead">
            Owner manual pause:{' '}
            {live?.ownerConfirmedPaused ||
            live?.ownerManualPause ||
            safety?.platformPauseStatus?.google_ads?.ownerConfirmedPaused
              ? 'OWNER_CONFIRMED_PAUSED (no auto-resume; pending independent API verification)'
              : 'off'}
          </p>
        </div>
        <div>
          <strong>Conversion tracking / billing read-only</strong>
          <p className="admin-master__lead">
            API conversion actions: {live?.conversionActions?.length || 0} · billing info:{' '}
            {live?.billingInfo?.accessible ? 'accessible' : 'not verified/accessible'}
          </p>
        </div>
      </div>
      {live?.warnings?.length ? (
        <p className="admin-master__lead">Warnings: {live.warnings.join('; ')}</p>
      ) : null}
      {live?.errors?.length ? (
        <p className="admin-master__alert">Errors: {live.errors.join('; ')}</p>
      ) : null}
      <div style={{ marginTop: 12 }}>
        <strong>Central Advertising Fund (all platforms)</strong>
        <p className="admin-master__lead">
          Safety hold:{' '}
          {safety?.active
            ? `${safety.safetyHold || 'SETUP_SAFETY_HOLD'} ACTIVE (activation blocked)`
            : 'off'}{' '}
          · Global emergency stop: {safety?.globalEmergencyStop ? 'ACTIVE' : 'off'} · Last central
          sync: {central?.lastSyncAt || 'never'}
        </p>
        {central?.fund ? (
          <p className="admin-master__lead">
            Confirmed eligible revenue {usd(central.fund.confirmedEligibleRevenueUsd)} · Total 20%
            allowance {usd(central.fund.totalAdvertisingAllowanceUsd)} · Available funds{' '}
            {usd(central.fund.availableFundsUsd)} · Reserved {usd(central.fund.reservedFundsUsd)} ·
            Liabilities {usd(central.fund.outstandingLiabilitiesUsd)} · Spend{' '}
            {usd(central.fund.monthlySpendUsd)}
          </p>
        ) : (
          <p className="admin-master__lead">Central fund not synchronized yet (NOT CONNECTED).</p>
        )}
        {(central?.platforms || []).map((p) => (
          <p key={p.id} className="admin-master__lead">
            <strong>{p.name || p.id}</strong>: connection {p.connectionStatus}, protection{' '}
            {p.protectionStatus}, delivery {p.deliveryStatus}, authorized{' '}
            {cad(p.authorizedDailyBudgetCad)}/day, activation {p.autoActivationStatus}, reason{' '}
            {p.suspensionReason}, conversion {p.conversionVerified ? 'verified' : 'unverified'},
            spend month {cad(p.actualSpendMonthCad)}
            {p.ownerConfirmedPaused
              ? ` · pause ${p.pauseVerificationStatus || 'OWNER_CONFIRMED_PAUSED'}${p.pendingIndependentVerification ? ' (pending API verification)' : ''}`
              : ''}
            {ownerPassword ? (
              <>
                {' '}
                <button
                  type="button"
                  className="admin-master__btn admin-master__btn--ghost"
                  disabled={busy}
                  onClick={() =>
                    void runFundControl(
                      safety &&
                        (safety as { platformStops?: Record<string, boolean> }).platformStops?.[
                          p.id
                        ]
                        ? 'clear_platform_stop'
                        : 'platform_stop',
                      p.id
                    )
                  }
                >
                  {safety &&
                  (safety as { platformStops?: Record<string, boolean> }).platformStops?.[p.id]
                    ? 'Clear platform stop'
                    : 'Platform emergency stop'}
                </button>
              </>
            ) : null}
          </p>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
        <button
          type="button"
          className="admin-master__btn"
          disabled={busy}
          onClick={() => void load()}
        >
          Refresh
        </button>
        <button
          type="button"
          className="admin-master__btn"
          disabled={busy || !ownerPassword}
          onClick={() => void runControl('sync_now')}
        >
          Sync now
        </button>
        <button
          type="button"
          className="admin-master__btn admin-master__btn--ghost"
          disabled={busy || !ownerPassword}
          onClick={() => void runControl('emergency_pause')}
        >
          Emergency pause
        </button>
        <button
          type="button"
          className="admin-master__btn admin-master__btn--ghost"
          disabled={busy || !ownerPassword}
          onClick={() => void runControl('clear_manual_pause')}
        >
          Clear manual pause
        </button>
        <button
          type="button"
          className="admin-master__btn admin-master__btn--ghost"
          disabled={busy || !ownerPassword}
          onClick={() => void runFundControl('global_stop', undefined)}
        >
          Global emergency stop
        </button>
        <button
          type="button"
          className="admin-master__btn admin-master__btn--ghost"
          disabled={busy || !ownerPassword}
          onClick={() => void runFundControl('clear_global_stop', undefined)}
        >
          Clear global stop
        </button>
      </div>
    </section>
  );
}

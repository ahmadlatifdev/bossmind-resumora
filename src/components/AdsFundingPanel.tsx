import { useCallback, useEffect, useRef, useState } from 'react';

type Mode = 'net20' | 'owner_funded';
type Platform = {
  pool: string;
  allocationUsd: number;
  availableUsd: number;
  spentUsd: number;
  outstandingUsd: number;
  adSpendUsd: number;
  marketingUsd: number;
  purchases: number | null;
  cpa7dUsd: number | null;
  roas: number | null;
  profitUsd: number | null;
  reasons: string[];
  enforcement: string;
};
type Credit = {
  offerUsd: number;
  usedUsd: number;
  remainingUsd: number;
  todayUsd: number;
  cashTodayUsd: number;
  expiresOn: string | null;
  verified: boolean;
  review: boolean;
};
export type AdsStatus = {
  fundingMode: Mode;
  configuredFundingMode: Mode;
  bootstrap: boolean;
  positiveNetSeen: boolean;
  paused: boolean;
  explicitPause: boolean;
  pauseReasons: string[];
  incomplete: boolean;
  observedAt: string | null;
  lastRun: string | null;
  netUsd: number;
  weeklyNetUsd: number;
  monthlyNetUsd: number;
  dailyCap: number;
  weeklyCap: number;
  monthlyCap: number;
  ceiling: number;
  totalEffective: number;
  hardCeilingUsd: number;
  externalDailyBudgetUsd: number;
  lifetimeCeilingUsd: number | null;
  todaySpendUsd: number;
  weeklySpendUsd: number;
  monthlySpendUsd: number;
  lifetimeSpendUsd: number;
  lifetimeRemainingUsd: number | null;
  outstandingUsd: number;
  retainedTodayUsd: number;
  retainedMinimumUsd: number;
  retainedWeekUsd: number;
  retainedMonthUsd: number;
  unassignedNetUsd: number | null;
  platforms: Record<string, Platform>;
  channelSplit: Record<string, number>;
  allocation: Record<string, number>;
  platformMinimumsUsd: Record<string, number>;
  credits: Record<string, Credit>;
  enforcement: Record<string, { mode: string }>;
};

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const amount = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : usd.format(n);
const names: Record<string, string> = {
  google: 'Google Search',
  meta: 'Meta',
  linkedin: 'LinkedIn',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp Business',
};
const label = (key: string) => names[key] ?? key.replaceAll('_', ' ');
const reasons: Record<string, string> = {
  owner_pause: 'Owner stop',
  no_budget: 'No remaining budget',
  lifetime_exhausted: 'Lifetime limit reached',
  channel_overspend: 'Channel exposure exceeds its share',
  meta_overspend: 'Meta regional limit exceeded',
  incomplete_or_stale_report: 'Missing or outdated financial or advertising data',
  earnings_refresh_failed: 'Income refresh failed',
  settled_spend_needs_review: 'Reconcile missing billed spend',
  pooled_no_purchases_after_$70: 'Combined spend reached $70 without purchases',
  credit_balance_needs_review: 'Reconcile credit balances',
  disabled: 'Disabled',
  below_linkedin_minimum: 'LinkedIn requires $10',
  insufficient_for_new_ad_set: 'Ad set minimum unmet',
  below_meta_minimum: 'Meta region requires $5',
  no_remaining_allocation: 'Allocation exhausted',
  no_eligible_platform: 'No eligible allocation',
  below_platform_minimum: 'Below minimum',
  credit_review: 'Review credit',
  startup_not_selected: 'Outside approved startup selection',
  minimums_exceed_share: 'Minimums exceed allocation',
  regional_minimum: 'Below regional minimum',
  missing_meta_breakdown: 'Missing regional totals',
  seven_day_cpa_above_plan: '7-day CPA above plan price',
  'roas_below_2.5': 'ROAS below 2.5×',
  no_purchases_after_$70: 'No purchases after $70',
  paused_or_exhausted: 'Group paused or exhausted',
};
const reason = (value: string) => reasons[value] ?? label(value);
type FundingUpdate =
  | { paused: boolean }
  | {
      fundingMode: Mode;
      hardCeilingUsd: number;
      externalDailyBudgetUsd: number;
      lifetimeCeilingUsd?: number;
      platformMinimumsUsd: Record<string, number>;
    };

function OwnerSettings({
  data,
  save,
  busy,
}: {
  data: AdsStatus;
  save: (value: FundingUpdate) => void;
  busy: boolean;
}) {
  const [mode, setMode] = useState<Mode>(
    data.positiveNetSeen ? 'net20' : data.configuredFundingMode
  );
  return (
    <details className="ad-owner">
      <summary>Owner funding controls</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const limits: Record<string, number> = {};
          for (const key of Object.keys(data.platforms)) {
            const value = form.get('min-' + key);
            if (value) limits[key] = Number(value);
          }
          const lifetime = form.get('lifetime');
          save({
            fundingMode: mode,
            hardCeilingUsd: Number(form.get('daily')),
            externalDailyBudgetUsd: Number(form.get('external')),
            ...(lifetime ? { lifetimeCeilingUsd: Number(lifetime) } : {}),
            platformMinimumsUsd: limits,
          });
        }}
      >
        <fieldset disabled={busy}>
          <div className="ad-form">
            <label>
              Funding mode
              <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
                <option value="net20">20% of net income</option>
                <option value="owner_funded" disabled={data.positiveNetSeen}>
                  Owner-funded startup
                </option>
              </select>
            </label>
            <label>
              Daily ceiling ($)
              <input
                name="daily"
                type="number"
                min={mode === 'owner_funded' ? 1 : 0}
                step={1}
                required
                defaultValue={data.hardCeilingUsd}
              />
            </label>
            <label>
              Startup daily limit ($)
              <input
                name="external"
                type="number"
                min={mode === 'owner_funded' ? 1 : 0}
                required
                step={1}
                defaultValue={data.externalDailyBudgetUsd}
              />
            </label>
            <label>
              Lifetime ceiling ($)
              <input
                name="lifetime"
                type="number"
                min={mode === 'owner_funded' ? 1 : 0}
                step={1}
                required={mode === 'owner_funded' || data.lifetimeCeilingUsd != null}
                placeholder="No limit set"
                defaultValue={data.lifetimeCeilingUsd ?? ''}
              />
            </label>
          </div>
          <h4>Verified platform minimums in whole USD</h4>
          <p>
            Enter the minimum for each selected platform. Blank fields exclude it from startup
            funding. Positive earnings end the startup exception.
          </p>
          <div className="ad-form">
            {Object.keys(data.platforms).map((k) => (
              <label key={k}>
                {label(k)}
                <input
                  type="number"
                  step={1}
                  min={k === 'linkedin' ? 10 : 1}
                  name={'min-' + k}
                  defaultValue={data.platformMinimumsUsd[k] ?? ''}
                />
              </label>
            ))}
          </div>
          <div className="ad-controls">
            <button className="admin-master__btn" type="submit">
              Review limits
            </button>
            {data.explicitPause && (
              <button
                type="button"
                className="admin-master__btn admin-master__btn--ghost"
                onClick={() => save({ paused: false })}
              >
                Release owner stop
              </button>
            )}
          </div>
        </fieldset>
      </form>
    </details>
  );
}

export function FundingReport({ data: d }: { data: AdsStatus }) {
  const missing = !d.observedAt;
  const show = (value: number | null) => (missing ? '—' : amount(value));
  const pct = (n: number) => Math.min(100, Math.max(0, (n * 100) / Math.max(d.ceiling, 1))) + '%';
  const windows = [
    ['Today', d.netUsd, d.dailyCap, d.todaySpendUsd, d.retainedTodayUsd],
    ['Trailing 7 days', d.weeklyNetUsd, d.weeklyCap, d.weeklySpendUsd, d.retainedWeekUsd],
    ['Month to date', d.monthlyNetUsd, d.monthlyCap, d.monthlySpendUsd, d.retainedMonthUsd],
  ] as const;
  const wa = d.platforms.whatsapp;
  const manual = Object.entries(d.enforcement)
    .filter(([, x]) => x.mode === 'manual')
    .map(([k]) => label(k));
  return (
    <>
      <div className="ad-status">
        <strong className={d.paused ? 'ad-hold' : 'ad-ready'}>
          {d.paused ? 'Paid budget on hold' : 'Budget available'}
        </strong>
        <span>
          {d.fundingMode === 'owner_funded' ? 'Owner-funded startup' : '20% of pooled net income'}
        </span>
        <span>Organic · $0</span>
      </div>
      {d.pauseReasons.length > 0 && (
        <p className="ad-warning" role="status">
          {d.pauseReasons.map(reason).join(' · ')}
        </p>
      )}
      <div className="ad-summary">
        {(
          [
            ['Net income today', show(d.netUsd)],
            ['20% daily cap', show(d.dailyCap)],
            ['Committed', show(d.outstandingUsd)],
            ['Available to allocate', amount(d.totalEffective)],
          ] as const
        ).map(([title, value]) => (
          <div key={title}>
            <span>{title}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="ad-bar" aria-hidden="true">
        <i style={{ width: pct(d.todaySpendUsd) }} />
        <i style={{ width: pct(d.outstandingUsd) }} />
        <i style={{ width: pct(d.totalEffective) }} />
      </div>
      <p className="ad-note">
        Daily ceiling {amount(d.hardCeilingUsd)} · Usable limit {show(d.ceiling)} · Retained after
        spend and commitments {show(d.retainedTodayUsd)} · 80% reserve floor{' '}
        {show(d.retainedMinimumUsd)}
      </p>
      <div className="ad-scroll" tabIndex={0} role="region" aria-label="Budget by period">
        <table>
          <thead>
            <tr>
              <th>UTC period</th>
              <th>Net income</th>
              <th>20% cap</th>
              <th>Gross spend</th>
              <th>Retained</th>
            </tr>
          </thead>
          <tbody>
            {windows.map(([period, net, cap, spent, retained]) => (
              <tr key={period}>
                <th scope="row">{period}</th>
                <td>{show(net)}</td>
                <td>{show(cap)}</td>
                <td>{show(spent)}</td>
                <td>{show(retained)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ad-note">
        Lifetime spend {show(d.lifetimeSpendUsd)} · Limit{' '}
        {d.lifetimeCeilingUsd == null ? 'Unset' : amount(d.lifetimeCeilingUsd)} · Remaining{' '}
        {show(d.lifetimeRemainingUsd)} · Unassigned net {show(d.unassignedNetUsd)}
      </p>

      <h3>Shared allocation</h3>
      <div className="ad-pools">
        {Object.entries(d.channelSplit).map(([k, v]) => (
          <div key={k}>
            <span>
              {label(k)} · {Number((100 * v).toFixed(2))}%
            </span>
            <strong>{show(d.allocation[k])}</strong>
          </div>
        ))}
      </div>
      <p className="ad-note">
        Facebook, Instagram and WhatsApp share one Meta pool. Held amounts stay unspent.
      </p>
      <div className="ad-scroll" tabIndex={0} role="region" aria-label="Performance by platform">
        <table>
          <thead>
            <tr>
              {[
                'Platform',
                'Share ($)',
                'Spent',
                'Committed',
                'Available',
                'Orders',
                '7-day CPA',
                'ROAS',
                'Profit',
              ].map((title) => (
                <th key={title}>{title}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(d.platforms).map(([key, p]) => (
              <tr key={key}>
                <th scope="row">
                  {label(key)}
                  {p.reasons.length > 0 && (
                    <small>
                      {p.reasons
                        .filter((r) => !d.pauseReasons.includes(r))
                        .map(reason)
                        .join(' · ')}
                    </small>
                  )}
                </th>
                <td>{show(p.allocationUsd)}</td>
                <td>{show(p.spentUsd)}</td>
                <td>{show(p.outstandingUsd)}</td>
                <td className="ad-avail">{amount(p.availableUsd)}</td>
                <td>{p.purchases ?? '—'}</td>
                <td>{amount(p.cpa7dUsd)}</td>
                <td>{p.roas == null ? '—' : p.roas.toFixed(2) + '×'}</td>
                <td>{amount(p.profitUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {wa && (
        <p className="ad-note">
          WhatsApp ads {show(wa.adSpendUsd)} · Marketing {show(wa.marketingUsd)} · Both included in
          Meta spend.
        </p>
      )}
      <h3>Advertising credits</h3>
      <div className="ad-credits">
        {Object.entries(d.credits).map(([k, c]) => (
          <div key={k}>
            <strong>
              {k === 'google' ? 'Google Search' : 'WhatsApp'} · {amount(c.offerUsd)} offer
            </strong>
            <span>
              {c.review ? 'Hold for review' : c.verified ? 'Verified' : 'Unverified'} ·{' '}
              {amount(c.remainingUsd)} available
            </span>
            <small>
              Applied today {show(c.todayUsd)} · Cash {show(c.cashTodayUsd)} · Expires{' '}
              {c.expiresOn ?? 'unknown'}
            </small>
          </div>
        ))}
      </div>
      {manual.length > 0 && (
        <p className="ad-warning">
          <strong>Manual enforcement required</strong> · {manual.join(', ')}. Apply limits and stops
          in each provider console.
        </p>
      )}
      <p className="ad-note">
        Advertising data {d.observedAt ?? 'unavailable'} · Income refresh{' '}
        {d.lastRun ?? 'unavailable'}. Profit uses attributed net less gross advertising cost.
      </p>
    </>
  );
}

function ReportImport({
  headers,
  refresh,
}: {
  headers: HeadersInit;
  refresh: () => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<AdsStatus | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(apply: boolean) {
    if (!file || pending) return;
    if (
      apply &&
      (!preview ||
        !window.confirm(
          'Replace the current report with this verified snapshot? The server will recalculate the limits. No ads will be launched.'
        ))
    )
      return;
    setPending(true);
    setMessage('');
    try {
      const report = JSON.parse(await file.text());
      if (
        !report?.observedAt ||
        !Array.isArray(report.expenses) ||
        !report.credits ||
        !report.taxByDate
      )
        throw new Error();
      const response = await fetch('/api/admin/ads-funding-mode', {
        method: 'POST',
        headers,
        redirect: 'error',
        body: JSON.stringify({ report, apply }),
        signal: AbortSignal.timeout(90000),
      });
      const result = await response.json();
      if (
        !response.ok ||
        !result.ok ||
        result.dryRun !== !apply ||
        !result.decision?.platforms?.whatsapp
      )
        throw new Error();
      if (apply) {
        setPreview(null);
        setMessage(
          result.decision.paused
            ? 'Report saved. Paid allocations are on hold.'
            : 'Report saved. No campaign was launched.'
        );
      } else setPreview(result.decision);
    } catch {
      setPreview(null);
      setMessage(
        'Report unconfirmed. Check the file, reporting time and owner access. Keep paid delivery on hold.'
      );
    } finally {
      if (apply) await refresh();
      setPending(false);
    }
  }
  return (
    <details className="ad-owner">
      <summary>Import advertising report</summary>
      <p className="ad-note">
        Use today’s complete USD report with all expenses, commitments, taxes, results and credit
        checks. Exclude customer details and credentials. Preview calculates the limits without
        saving.
      </p>
      <div className="ad-form">
        <label>
          Advertising report (JSON)
          <input
            type="file"
            accept=".json,application/json"
            disabled={pending}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setPreview(null);
              setMessage('');
            }}
          />
        </label>
      </div>
      <button
        type="button"
        className="admin-master__btn admin-master__btn--ghost"
        disabled={!file || pending}
        onClick={() => void submit(false)}
      >
        Preview report
      </button>
      {preview && (
        <div>
          <p>Preview · {preview.observedAt}</p>
          <p>
            Net income {amount(preview.netUsd)} · Spent {amount(preview.todaySpendUsd)} · Committed{' '}
            {amount(preview.outstandingUsd)} · Available {amount(preview.totalEffective)}
          </p>
          <p>
            {Object.entries(preview.platforms)
              .map(([p, item]) => label(p) + ' ' + amount(item.availableUsd))
              .join(' · ')}
          </p>
          {preview.paused && (
            <p className="ad-warning">
              Paid budget on hold ·{' '}
              {preview.pauseReasons.map(reason).join(' · ') || 'Review platform limits'}
            </p>
          )}
          <button
            type="button"
            className="admin-master__btn"
            disabled={pending}
            onClick={() => void submit(true)}
          >
            Save verified report
          </button>
        </div>
      )}
      {message && (
        <p role="status" className="ad-note">
          {message}
        </p>
      )}
    </details>
  );
}

export default function AdsFundingPanel({
  password,
  ownerPassword,
  adminHeaders,
}: {
  adminHeaders: (password: string, json?: boolean) => HeadersInit;
  password: string;
  ownerPassword?: string | null;
}) {
  const [data, setData] = useState<AdsStatus | null>(null);
  const [fault, setFault] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const id = ++seq.current;
    try {
      const response = await fetch('/api/admin/ads-guardrail-status', {
        signal: AbortSignal.timeout(15000),
        headers: adminHeaders(password),
        cache: 'no-store',
      });
      const result = await response.json();
      if (!response.ok || !result.ok || !result.platforms?.whatsapp || !result.enforcement)
        throw new Error();
      if (id === seq.current) {
        setData(result);
        setFault('');
      }
    } catch {
      if (id === seq.current) {
        setData(null);
        setFault('Budget data unavailable. Keep paid delivery paused and check each platform.');
      }
    }
  }, [adminHeaders, password]);
  useEffect(() => {
    void load();
    const tick = window.setInterval(() => void load(), 60000);
    return () => {
      window.clearInterval(tick);
    };
  }, [load]);
  async function save(patch: FundingUpdate) {
    if (!ownerPassword || saving) return;
    const review =
      'paused' in patch
        ? patch.paused
          ? 'Set every paid allocation to zero? You must also stop delivery in manual accounts.'
          : 'Release the owner stop? Income and all other limits still apply.'
        : [
            patch.fundingMode === 'owner_funded'
              ? 'Authorize startup funding'
              : 'Use pooled net income',
            'Daily ceiling ' + amount(patch.hardCeilingUsd),
            'Startup maximum ' + amount(patch.externalDailyBudgetUsd),
            'Lifetime ceiling ' +
              (patch.lifetimeCeilingUsd == null ? 'unset' : amount(patch.lifetimeCeilingUsd)),
            ...Object.entries(patch.platformMinimumsUsd).map(
              ([k, v]) => label(k) + ' ' + amount(v)
            ),
            'Save these limits? This cannot launch an ad or charge a card.',
          ].join('\n');
    if (!window.confirm(review)) return;
    setSaving(true);
    setNotice('');
    try {
      const response = await fetch('/api/admin/ads-funding-mode', {
        method: 'POST',
        headers: adminHeaders(ownerPassword, true),
        body: JSON.stringify(patch),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error();
      setNotice(
        'paused' in patch && patch.paused
          ? 'Owner stop recorded. Pause every manual account immediately.'
          : 'Funding controls saved. No campaign was activated.'
      );
    } catch {
      setNotice('Update unconfirmed. Check the limits and selected minimums before any spend.');
    } finally {
      await load();
      setSaving(false);
    }
  }
  return (
    <section
      id="advertising"
      className="admin-master__card ad-funding"
      aria-labelledby="ad-heading"
    >
      <div className="ad-head">
        <div>
          <div className="ad-eyebrow">Resumora · USD · UTC</div>
          <h2 id="ad-heading">Advertising budget</h2>
        </div>
        <div className="ad-controls">
          <button
            type="button"
            className="admin-master__btn admin-master__btn--ghost"
            onClick={() => void load()}
          >
            Refresh
          </button>
          {ownerPassword && (
            <button
              type="button"
              className="admin-master__btn ad-stop"
              disabled={saving || data?.explicitPause}
              onClick={() => void save({ paused: true })}
            >
              {data?.explicitPause ? 'Owner stop active' : 'Emergency stop'}
            </button>
          )}
        </div>
      </div>
      {fault && (
        <p role="alert" className="ad-warning">
          {fault}
        </p>
      )}
      {notice && (
        <p role="status" className="ad-warning">
          {notice}
        </p>
      )}
      {ownerPassword && <ReportImport headers={adminHeaders(ownerPassword, true)} refresh={load} />}
      {data ? (
        <>
          <FundingReport data={data} />
          {ownerPassword && (
            <OwnerSettings
              key={JSON.stringify([
                data.configuredFundingMode,
                data.hardCeilingUsd,
                data.externalDailyBudgetUsd,
                data.lifetimeCeilingUsd,
                data.platformMinimumsUsd,
                data.positiveNetSeen,
              ])}
              data={data}
              busy={saving}
              save={save}
            />
          )}
        </>
      ) : (
        !fault && <p>Checking the latest report…</p>
      )}
    </section>
  );
}

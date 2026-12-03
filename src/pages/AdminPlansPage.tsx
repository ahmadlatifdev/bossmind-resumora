import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { readAdminPassword, adminHeaders } from '../lib/adminApi';

const LANGS = ['en', 'fr', 'es'] as const;

interface Localized {
  name: string;
  description: string;
  features: string[];
}

interface PlanDoc {
  planId: string;
  priceAmount: number;
  currency: string;
  isActive: boolean;
  stripePriceId?: string;
  stripePriceAmount?: number;
  stripeSyncError?: string | null;
  localizedContent: Record<(typeof LANGS)[number], Localized>;
}

interface Draft {
  planId: string;
  priceDollars: string;
  currency: string;
  isActive: boolean;
  en: { name: string; description: string; features: string };
  fr: { name: string; description: string; features: string };
  es: { name: string; description: string; features: string };
}

function toDraft(plan: PlanDoc): Draft {
  const lc = plan.localizedContent || ({} as PlanDoc['localizedContent']);
  return {
    planId: plan.planId,
    priceDollars: String((Number(plan.priceAmount || 0) / 100).toFixed(2)),
    currency: plan.currency || 'usd',
    isActive: plan.isActive !== false,
    en: {
      name: lc.en?.name || '',
      description: lc.en?.description || '',
      features: (lc.en?.features || []).join('\n'),
    },
    fr: {
      name: lc.fr?.name || '',
      description: lc.fr?.description || '',
      features: (lc.fr?.features || []).join('\n'),
    },
    es: {
      name: lc.es?.name || '',
      description: lc.es?.description || '',
      features: (lc.es?.features || []).join('\n'),
    },
  };
}

function splitLines(text: string): string[] {
  return String(text || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function AdminPlansPage() {
  const [plans, setPlans] = useState<PlanDoc[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [videosEnabled, setVideosEnabled] = useState<boolean>(true);
  const [savingFlag, setSavingFlag] = useState(false);
  const [flagNotice, setFlagNotice] = useState('');

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'features'),
      (snap) => {
        if (snap.exists()) {
          setVideosEnabled((snap.data() || {}).videos_enabled !== false);
        }
      },
      () => {
        /* flag read failed — leave as-is */
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'plans'),
      (snap) => {
        const list = snap.docs.map((d) => ({
          planId: d.id,
          ...(d.data() as Omit<PlanDoc, 'planId'>),
        }));
        setPlans(list);
        setDrafts((prev) => {
          const next = { ...prev };
          for (const p of list) {
            if (!next[p.planId]) next[p.planId] = toDraft(p);
          }
          return next;
        });
      },
      (err) => setError(err instanceof Error ? err.message : 'Failed to load plans')
    );
    return unsub;
  }, []);

  async function toggleVideos(next: boolean) {
    const password = readAdminPassword();
    if (!password) {
      setError('Admin password not available. Unlock the console first.');
      return;
    }
    setSavingFlag(true);
    setFlagNotice('');
    try {
      const res = await fetch('/api/admin/feature-flag', {
        method: 'POST',
        headers: adminHeaders(password, true),
        body: JSON.stringify({ key: 'videos_enabled', value: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
      setVideosEnabled(next);
      setFlagNotice(`Video Library ${next ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      setFlagNotice(err instanceof Error ? err.message : 'Toggle failed');
    } finally {
      setSavingFlag(false);
    }
  }

  function updateDraft(planId: string, patch: Partial<Draft>) {
    setDrafts((prev) => ({ ...prev, [planId]: { ...prev[planId], ...patch } }));
  }

  function updateLang(
    planId: string,
    lang: (typeof LANGS)[number],
    field: 'name' | 'description' | 'features',
    value: string
  ) {
    setDrafts((prev) => {
      const d = prev[planId];
      if (!d) return prev;
      return { ...prev, [planId]: { ...d, [lang]: { ...d[lang], [field]: value } } };
    });
  }

  async function savePlan(planId: string) {
    const draft = drafts[planId];
    if (!draft) return;
    const password = readAdminPassword();
    if (!password) {
      setError('Admin password not available. Unlock the console first.');
      return;
    }
    setSaving((prev) => ({ ...prev, [planId]: true }));
    setNotice((prev) => ({ ...prev, [planId]: '' }));
    try {
      const priceAmount = Math.round(Number(draft.priceDollars) * 100);
      const body = {
        planId,
        priceAmount,
        currency: draft.currency,
        isActive: draft.isActive,
        localizedContent: {
          en: {
            name: draft.en.name,
            description: draft.en.description,
            features: splitLines(draft.en.features),
          },
          fr: {
            name: draft.fr.name,
            description: draft.fr.description,
            features: splitLines(draft.fr.features),
          },
          es: {
            name: draft.es.name,
            description: draft.es.description,
            features: splitLines(draft.es.features),
          },
        },
      };
      const res = await fetch('/api/admin/plans', {
        method: 'POST',
        headers: adminHeaders(password, true),
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
      setNotice((prev) => ({
        ...prev,
        [planId]: `Saved $${Number(priceAmount / 100).toFixed(2)} — Stripe sync running…`,
      }));
    } catch (err) {
      setNotice((prev) => ({
        ...prev,
        [planId]: err instanceof Error ? err.message : 'Save failed',
      }));
    } finally {
      setSaving((prev) => ({ ...prev, [planId]: false }));
    }
  }

  return (
    <div className="admin-plans">
      <section className="admin-plans__flags">
        <h3>Feature Flags</h3>
        <label className="admin-plans__toggle">
          <input
            type="checkbox"
            checked={videosEnabled}
            disabled={savingFlag}
            onChange={(e) => toggleVideos(e.target.checked)}
          />
          <span>Enable Video Library</span>
        </label>
        <p className="muted">
          When off, the Video Library is hidden from navigation, its routes redirect home, and the
          signed-URL endpoint refuses to serve files.
        </p>
        {flagNotice ? <p className="admin-plans__notice">{flagNotice}</p> : null}
      </section>

      <h2>Plan Management</h2>
      <p className="muted">
        Edit prices, toggle visibility, and update EN/FR/ES copy. Saving updates Firestore and
        auto-syncs the Stripe product + price (a new Stripe Price is created when the amount
        changes; the old one is archived).
      </p>
      {error ? <p className="admin-master__error">{error}</p> : null}

      {plans.length === 0 ? (
        <p className="muted">No plans yet. Run scripts/seed-plans.mjs to seed the catalog.</p>
      ) : (
        <div className="admin-plans__grid">
          {plans.map((plan) => {
            const d = drafts[plan.planId];
            if (!d) return null;
            return (
              <div key={plan.planId} className="admin-plans__card">
                <div className="admin-plans__head">
                  <h3>{plan.planId}</h3>
                  <label className="admin-plans__toggle">
                    <input
                      type="checkbox"
                      checked={d.isActive}
                      onChange={(e) => updateDraft(plan.planId, { isActive: e.target.checked })}
                    />
                    Active
                  </label>
                </div>

                <div className="admin-plans__row">
                  <label>
                    Price ($)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={d.priceDollars}
                      onChange={(e) => updateDraft(plan.planId, { priceDollars: e.target.value })}
                    />
                  </label>
                  <label>
                    Currency
                    <input
                      value={d.currency}
                      onChange={(e) => updateDraft(plan.planId, { currency: e.target.value })}
                    />
                  </label>
                </div>

                <p className="admin-plans__stripe">
                  Stripe Price: <code>{plan.stripePriceId || '(not synced yet)'}</code>
                  {plan.stripePriceAmount ? ` · ${plan.stripePriceAmount / 100}¢` : ''}
                  {plan.stripeSyncError ? (
                    <span className="admin-plans__err">{plan.stripeSyncError}</span>
                  ) : null}
                </p>

                {LANGS.map((lang) => (
                  <fieldset key={lang} className="admin-plans__lang">
                    <legend>{lang.toUpperCase()}</legend>
                    <label>
                      Name
                      <input
                        value={d[lang].name}
                        onChange={(e) => updateLang(plan.planId, lang, 'name', e.target.value)}
                      />
                    </label>
                    <label>
                      Description
                      <textarea
                        rows={2}
                        value={d[lang].description}
                        onChange={(e) =>
                          updateLang(plan.planId, lang, 'description', e.target.value)
                        }
                      />
                    </label>
                    <label>
                      Features (one per line)
                      <textarea
                        rows={4}
                        value={d[lang].features}
                        onChange={(e) => updateLang(plan.planId, lang, 'features', e.target.value)}
                      />
                    </label>
                  </fieldset>
                ))}

                <button
                  type="button"
                  className="admin-master__btn"
                  disabled={saving[plan.planId]}
                  onClick={() => savePlan(plan.planId)}
                >
                  {saving[plan.planId] ? 'Saving…' : 'Save'}
                </button>
                {notice[plan.planId] ? (
                  <p className="admin-plans__notice">{notice[plan.planId]}</p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

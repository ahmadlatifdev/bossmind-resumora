import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useLangOptional } from '../i18n/LangContext';
import { onAuthStateChanged } from 'firebase/auth';
import { t, tFormat } from '../lib/i18n.js';
import {
  getRefundPreview,
  processClientRefund,
  listRefundHistory,
  listPaymentHistory,
} from '../lib/billingApi.js';
import {
  getResumeDraft,
  downloadResumePdf,
  syncResumeDraft,
  reportClientIssue,
  requestRecoveryGrant,
} from '../lib/resumeApi.js';
import ResumeViewer from '../components/ResumeViewer';
import { getPlanById, localize, getTierLimits } from '../lib/plans.js';
import { requestEmailVerification } from '../lib/authActions';
import {
  fetchLuxuryPdf,
  fetchPersonalizedLuxury,
  pdfFilenameFromResponse,
  previewLuxuryText,
} from '../lib/luxuryPdf.js';
import { auth, db } from '../lib/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { useUserJourney } from '../lib/useUserJourney';
import './account.css';

function StatusBadge({ status, lang }) {
  const s = String(status || 'pending').toLowerCase();
  const label =
    t(lang, `refund.status.${s}`) !== `refund.status.${s}`
      ? t(lang, `refund.status.${s}`)
      : t(lang, `refund.${s}`) !== `refund.${s}`
        ? t(lang, `refund.${s}`)
        : s;
  return <span className={`refund-badge refund-badge--${s}`}>{label}</span>;
}

function CancelModal({ open, onClose, preview, loading, error, onConfirm, lang }) {
  if (!open) return null;
  return (
    <div className="cancel-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="cancel-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="cancel-modal-title">{t(lang, 'cancel.modalTitle')}</h2>
        {!preview ? (
          <p className="muted">{t(lang, 'cancel.loadingPreview')}</p>
        ) : (
          <>
            <p className="cancel-modal__status">
              {t(lang, 'cancel.serviceDelivery')}:{' '}
              <strong>{preview.service_delivery_status}</strong> (
              {preview.progress?.progress_percentage ?? 0}%)
            </p>
            <div className="cancel-modal__cols">
              <div>
                <h3>{t(lang, 'cancel.delivered')}</h3>
                <ul>
                  {(preview.delivered || []).length === 0 ? (
                    <li className="muted">{t(lang, 'cancel.noneDelivered')}</li>
                  ) : (
                    preview.delivered.map((d) => <li key={d.event_type}>{d.label}</li>)
                  )}
                </ul>
              </div>
              <div>
                <h3>{t(lang, 'cancel.remaining')}</h3>
                <ul>
                  {(preview.remaining || []).length === 0 ? (
                    <li className="muted">{t(lang, 'cancel.allDelivered')}</li>
                  ) : (
                    preview.remaining.map((d) => <li key={d.event_type}>{d.label}</li>)
                  )}
                </ul>
              </div>
            </div>
            <p className="cancel-modal__refund">
              {t(lang, 'cancel.refundAmount')}:{' '}
              <strong>
                {preview.refund_cents > 0 ? preview.refund_formatted : t(lang, 'cancel.noRefund')}
              </strong>
            </p>
          </>
        )}
        {error ? <p className="error-text">{error}</p> : null}
        <div className="cancel-modal__actions">
          <button type="button" className="btn-keep" onClick={onClose} disabled={loading}>
            {t(lang, 'cancel.keepPlan')}
          </button>
          <button
            type="button"
            className="btn-confirm-cancel"
            onClick={onConfirm}
            disabled={loading || !preview}
          >
            {loading ? t(lang, 'cancel.processing') : t(lang, 'cancel.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}

function RefundModal({ open, onClose, loading, error, onConfirm, lang, disabled, amountText }) {
  if (!open) return null;
  return (
    <div className="cancel-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="cancel-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="refund-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="refund-modal-title">{t(lang, 'refund.requestButton')}</h2>
        <p>{t(lang, 'refund.confirmWarning')}</p>
        {amountText ? (
          <p className="cancel-modal__refund">
            {t(lang, 'cancel.refundAmount')}: <strong>{amountText}</strong>
          </p>
        ) : null}
        {error ? <p className="error-text">{error}</p> : null}
        <div className="cancel-modal__actions">
          <button type="button" className="btn-keep" onClick={onClose} disabled={loading}>
            {t(lang, 'cancel.keepPlan')}
          </button>
          <button
            type="button"
            className="btn-confirm-cancel"
            onClick={onConfirm}
            disabled={loading || disabled}
          >
            {loading ? t(lang, 'refund.working') : t(lang, 'refund.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AccountPage() {
  const { lang } = useLangOptional();
  const { user, loading: authLoading, subscriptionActive, planId } = useAuth();
  const journey = useUserJourney();
  const [modalOpen, setModalOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundPending, setRefundPending] = useState(false);
  const [refundPreview, setRefundPreview] = useState<any>(null);
  const [refundError, setRefundError] = useState('');
  const [luxModal, setLuxModal] = useState<'cover_letter' | 'career_guide' | null>(null);
  const [luxForm, setLuxForm] = useState({
    jobTitle: '',
    company: '',
    jobDescription: '',
    hiringManager: '',
    additionalInfo: '',
    language: '',
    targetRole: '',
  });
  const [luxBusy, setLuxBusy] = useState(false);
  const [jobDesc, setJobDesc] = useState('');
  const [jobBusy, setJobBusy] = useState(false);
  const [jobResult, setJobResult] = useState<any>(null);
  const [jobError, setJobError] = useState('');
  const [careerRole, setCareerRole] = useState('');
  const [careerBusy, setCareerBusy] = useState(false);
  const [careerResult, setCareerResult] = useState<{ sections: any[] } | null>(null);
  const [careerError, setCareerError] = useState('');
  const [interviewResult, setInterviewResult] = useState<{ sections: any[] } | null>(null);
  const [interviewError, setInterviewError] = useState('');
  const [jobView, setJobView] = useState<'compare' | 'gaps' | null>(null);
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportOutcome, setSupportOutcome] = useState<{
    reference?: string;
    error?: string;
  } | null>(null);
  const [customizeBusy, setCustomizeBusy] = useState(false);
  const applyRequestIdRef = useRef('');
  const isProOrBusiness = ['balanced', 'professional', 'advanced'].includes(planId);
  const isBusiness = ['professional', 'advanced'].includes(planId);
  const [toast, setToast] = useState(null);
  const [refunds, setRefunds] = useState([]);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [emailVerified, setEmailVerified] = useState(user?.emailVerified ?? true);
  const [counters, setCounters] = useState<{
    editsUsed: number;
    lastEditAt: string | null;
    recentEdits: number;
  }>({
    editsUsed: 0,
    lastEditAt: null,
    recentEdits: 0,
  });
  const [payStatus, setPayStatus] = useState<string>('');
  const [refundEligible, setRefundEligible] = useState<boolean | null>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [paymentsError, setPaymentsError] = useState('');
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerDraft, setViewerDraft] = useState<Record<string, any> | null>(null);
  const [viewerBusy, setViewerBusy] = useState(false);
  const [viewerError, setViewerError] = useState('');
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverBusy, setRecoverBusy] = useState(false);
  const [recoverCandidates, setRecoverCandidates] = useState<any[]>([]);
  const [recoverStatus, setRecoverStatus] = useState('');
  const [recoverSelected, setRecoverSelected] = useState<any>(null);
  const [recoverOwnershipConfirmed, setRecoverOwnershipConfirmed] = useState(false);
  const [workspace, setWorkspace] = useState<string>('');
  const [draftLoadStatus, setDraftLoadStatus] = useState<string>('');
  const [coverText, setCoverText] = useState('');
  const [coverPreviewBusy, setCoverPreviewBusy] = useState(false);
  const [coverPreviewError, setCoverPreviewError] = useState('');
  // Entitlements come ONLY from authenticated server-side records (Firestore
  // users/{uid}.planId via AuthContext). A locally selected or remembered plan
  // is NEVER treated as a purchased plan, and no fallback plan is invented.
  const plan = planId ? getPlanById(planId) : null;

  const hasActivePaidPlan =
    subscriptionActive && !!planId && !['free', 'none', 'Free', 'None'].includes(planId);

  const tierLimits = getTierLimits(planId);
  const hasLuxuryPdfs = subscriptionActive && tierLimits.hasLuxuryPdfs;

  const loadRefunds = useCallback(async () => {
    try {
      const data = await listRefundHistory();
      setRefunds(data.refunds || []);
    } catch {
      setRefunds([]);
    }
  }, []);

  useEffect(() => {
    if (user) loadRefunds();
  }, [user, loadRefunds]);

  // Refund controls are hidden unless a verified, eligible payment exists.
  useEffect(() => {
    if (!hasActivePaidPlan) {
      setRefundEligible(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const data = await getRefundPreview({});
        if (cancelled) return;
        setRefundEligible(!data.verification_unavailable && Number(data.refund_cents || 0) > 0);
      } catch {
        if (!cancelled) setRefundEligible(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hasActivePaidPlan]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setEmailVerified(nextUser ? nextUser.emailVerified : true);
    });
    return unsubscribe;
  }, []);

  // Read the lifetime plan counters (display only — enforcement stays server-side).
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (cancelled || !snap.exists()) return;
        const data = snap.data() || {};
        setCounters({
          editsUsed: Number(data.editsUsed || 0),
          lastEditAt: String(data.lastEditAt || ''),
          recentEdits: Array.isArray(data.recentEditRequestIds)
            ? data.recentEditRequestIds.length
            : 0,
        });
        setPayStatus(
          String(data.paymentStatus || (data.refundedAt ? 'refunded' : data.paid ? 'paid' : ''))
        );
      } catch {
        /* keep zeros */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Payment history: verified charges + receipts for the signed-in user.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      setPaymentsLoading(true);
      setPaymentsError('');
      try {
        const data = await listPaymentHistory();
        if (cancelled) return;
        setPayments(Array.isArray(data.payments) ? data.payments : []);
      } catch (err) {
        if (!cancelled) {
          setPayments([]);
          setPaymentsError(err instanceof Error ? err.message : t(lang, 'payments.error'));
        }
      } finally {
        if (!cancelled) setPaymentsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  async function generateCoverPreview() {
    if (coverPreviewBusy) return;
    setCoverPreviewBusy(true);
    setCoverPreviewError('');
    try {
      const data = await previewLuxuryText(
        'cover_letter',
        {
          jobTitle: luxForm.jobTitle,
          company: luxForm.company,
          jobDescription: luxForm.jobDescription,
          hiringManager: luxForm.hiringManager,
          additionalInfo: luxForm.additionalInfo,
        },
        lang || 'en'
      );
      setCoverText(String(data.text || ''));
    } catch (err) {
      setCoverPreviewError(err instanceof Error ? err.message : t(lang, 'studio.pdfFailed'));
    } finally {
      setCoverPreviewBusy(false);
    }
  }

  async function downloadCoverLetter() {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      const res = await fetchPersonalizedLuxury(
        'cover_letter',
        {
          jobTitle: luxForm.jobTitle,
          company: luxForm.company,
          jobDescription: luxForm.jobDescription,
          hiringManager: luxForm.hiringManager,
          additionalInfo: luxForm.additionalInfo,
          coverText,
        },
        lang || 'en'
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setToast({ type: 'error', text: (data && data.error) || `HTTP ${res.status}` });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pdfFilenameFromResponse(res);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setToast({ type: 'success', text: t(lang, 'studio.downloadOk') });
    } catch (err) {
      setToast({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'studio.pdfFailed'),
      });
    } finally {
      setPdfBusy(false);
    }
  }

  async function openViewer() {
    setViewerBusy(true);
    setViewerError('');
    setDownloadError('');
    try {
      const data = await getResumeDraft();
      if (data && data.found && data.draft) {
        setViewerDraft(data.draft);
      } else {
        setViewerDraft(null);
        setViewerError(t(lang, 'account.noResume'));
      }
    } catch {
      setViewerDraft(null);
      setViewerError(t(lang, 'viewer.techError'));
    } finally {
      setViewerBusy(false);
      setViewerOpen(true);
    }
  }

  /** RECOVER MY RESUME — scan this browser's saved drafts + server version history. */
  function looksLikeResume(parsed: any) {
    return Boolean(
      parsed &&
      typeof parsed === 'object' &&
      (parsed.name || parsed.summary || parsed.experience || parsed.skills)
    );
  }

  async function scanIndexedDb() {
    const found: any[] = [];
    try {
      if (!window.indexedDB || typeof indexedDB.databases !== 'function') return found;
      const dbs = await indexedDB.databases();
      for (const dbInfo of dbs.slice(0, 8)) {
        const name = dbInfo.name || '';
        if (!name) continue;
        try {
          await new Promise<void>((resolve) => {
            let settled = false;
            const done = () => {
              if (!settled) {
                settled = true;
                resolve();
              }
            };
            const req = indexedDB.open(name);
            req.onsuccess = () => {
              const idb = req.result;
              const storeNames = Array.from(idb.objectStoreNames || []);
              if (!storeNames.length) {
                idb.close();
                done();
                return;
              }
              let pending = storeNames.length;
              for (const store of storeNames) {
                try {
                  const tx = idb.transaction(store, 'readonly');
                  const all = tx.objectStore(store).getAll();
                  all.onsuccess = () => {
                    for (const record of all.result || []) {
                      if (looksLikeResume(record)) {
                        found.push({ key: `${name}:${store}`, value: record });
                      }
                    }
                    pending -= 1;
                    if (pending <= 0) {
                      idb.close();
                      done();
                    }
                  };
                  all.onerror = () => {
                    pending -= 1;
                    if (pending <= 0) {
                      idb.close();
                      done();
                    }
                  };
                } catch {
                  pending -= 1;
                  if (pending <= 0) {
                    idb.close();
                    done();
                  }
                }
              }
            };
            req.onerror = () => done();
            window.setTimeout(done, 3000);
          });
        } catch {
          /* next db */
        }
      }
    } catch {
      /* IndexedDB unavailable */
    }
    return found;
  }

  async function openRecover() {
    setRecoverOpen(true);
    setRecoverBusy(true);
    setRecoverSelected(null);
    setRecoverStatus(t(lang, 'account.recoverScanning'));
    setRecoverCandidates([]);
    const candidates: any[] = [];
    const addLocal = (label: string, parsed: any) => {
      candidates.push({
        id: `local:${label}`,
        source: 'local',
        label: `${t(lang, 'account.recoverLocal')} — ${label}`,
        savedAt: parsed.updatedAt || null,
        draft: parsed,
      });
    };
    // 1. Local browser storage (runs entirely in the customer's browser).
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i) || '';
        if (!/resume|draft|cv/i.test(key)) continue;
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          if (looksLikeResume(parsed)) addLocal(key, parsed);
        } catch {
          /* not JSON */
        }
      }
    } catch {
      /* storage unavailable */
    }
    // 2. sessionStorage.
    try {
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const key = window.sessionStorage.key(i) || '';
        if (!/resume|draft|cv/i.test(key)) continue;
        const raw = window.sessionStorage.getItem(key);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          if (looksLikeResume(parsed)) {
            candidates.push({
              id: `session:${key}`,
              source: 'local',
              label: `${t(lang, 'account.recoverSession')} — ${key}`,
              savedAt: parsed.updatedAt || null,
              draft: parsed,
            });
          }
        } catch {
          /* not JSON */
        }
      }
    } catch {
      /* unavailable */
    }
    // 3. IndexedDB (databases + object stores).
    const idbRecords = await scanIndexedDb();
    for (const rec of idbRecords.slice(0, 5)) {
      candidates.push({
        id: `indexeddb:${rec.key}`,
        source: 'local',
        label: `${t(lang, 'account.recoverIndexedDb')} — ${rec.key}`,
        savedAt: rec.value.updatedAt || null,
        draft: rec.value,
      });
    }
    // 4. Server version history.
    try {
      const data = await getResumeDraft();
      if (Array.isArray(data.versions) && data.versions.length) {
        for (const v of data.versions) {
          candidates.push({
            id: `server:${v.id}`,
            source: 'server',
            label: `${t(lang, 'account.recoverServer')} — ${new Date(v.savedAt).toLocaleString()}`,
            savedAt: v.savedAt,
            draft: v.draft,
          });
        }
      }
    } catch {
      /* server unreachable — local scan still shown */
    }
    setRecoverCandidates(candidates);
    setRecoverBusy(false);
    setRecoverStatus(
      candidates.length ? t(lang, 'account.recoverFound') : t(lang, 'account.recoverNone')
    );
  }

  async function confirmRecover(candidate: any) {
    if (recoverBusy) return;
    setRecoverBusy(true);
    setRecoverStatus('');
    try {
      const draft = candidate.draft;
      if (!draft || !looksLikeResume(draft)) {
        setRecoverStatus(t(lang, 'account.recoverFail'));
        return;
      }
      // Restorations replace the CURRENT resume, so the exact current version
      // must be referenced (mandatory version protection).
      let currentSavedAt = '';
      try {
        const cur = await getResumeDraft();
        currentSavedAt = (cur && cur.savedAt) || '';
      } catch {
        currentSavedAt = '';
      }
      if (candidate.source === 'local') {
        // Cross-account protection: browser-storage candidates have
        // unidentified ownership on shared machines. Require explicit
        // ownership confirmation AND a server-issued one-time grant bound to
        // this exact document hash + current server version.
        if (!recoverOwnershipConfirmed) {
          setRecoverStatus(t(lang, 'account.recoverOwnershipRequired'));
          return;
        }
        const grant = await requestRecoveryGrant(draft, { acknowledgedOwnership: true });
        await syncResumeDraft(draft, {
          recovery: true,
          recoveryGrantId: String(grant.grantId || ''),
          baseSavedAt: currentSavedAt,
        });
      } else {
        // Server version-history restore: authorized by the stored hash itself.
        await syncResumeDraft(draft, { baseSavedAt: currentSavedAt });
      }
      setToast({ type: 'success', text: t(lang, 'account.recoverDone') });
      setRecoverOpen(false);
      setRecoverOwnershipConfirmed(false);
    } catch {
      setRecoverStatus(t(lang, 'account.recoverFail'));
    } finally {
      setRecoverBusy(false);
    }
  }

  async function downloadUpdatedResume() {
    if (downloadBusy) return;
    setDownloadBusy(true);
    setDownloadError('');
    try {
      const data = await getResumeDraft();
      if (!data || !data.found || !data.draft) {
        setDownloadError(t(lang, 'account.noResume'));
        return;
      }
      const { blob, filename } = await downloadResumePdf({
        draft: data.draft,
        template: 'clean',
        lang: lang || 'en',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setToast({ type: 'success', text: t(lang, 'studio.downloadDraft') });
    } catch {
      setDownloadError(t(lang, 'account.downloadError'));
    } finally {
      setDownloadBusy(false);
    }
  }

  // Automatically load the saved resume whenever the My Resume workspace opens.
  // Failures are VISIBLE with retry + recovery options (never silent).
  const loadSavedResume = useCallback(async () => {
    setDraftLoadStatus('loading');
    try {
      const data = await getResumeDraft();
      if (data && data.found && data.draft) {
        setViewerDraft(data.draft);
        setDraftLoadStatus('ready');
      } else {
        setDraftLoadStatus('empty');
      }
    } catch {
      setDraftLoadStatus('error');
      reportClientIssue('resume-view', 'DRAFT_LOAD_FAILED', 'gateway draft_get failed').catch(
        () => {}
      );
    }
  }, []);

  useEffect(() => {
    if (workspace !== 'resume' || !user) return;
    void loadSavedResume();
  }, [workspace, user, loadSavedResume]);

  async function openCancelModal() {
    setModalOpen(true);
    setPreview(null);
    setPreviewError('');
    try {
      const data = await getRefundPreview({});
      if (data && data.verification_unavailable) {
        setPreview(null);
        setPreviewError(t(lang, 'cancel.verificationUnavailable'));
        return;
      }
      setPreview(data);
    } catch (err) {
      // Never fabricate amounts or eligibility. Confirmation stays disabled.
      setPreview(null);
      setPreviewError(
        err instanceof Error
          ? t(lang, 'cancel.verificationUnavailable')
          : t(lang, 'cancel.verificationUnavailable')
      );
    }
  }

  async function confirmCancel() {
    setBusy(true);
    setPreviewError('');
    try {
      const approvedCents = preview ? Number(preview.refund_cents) : null;
      await processClientRefund(
        Number.isFinite(approvedCents) && approvedCents != null
          ? {
              expectedRefundCents: approvedCents,
              chargeId: preview.charge_id || '',
              currency: preview.currency || 'usd',
            }
          : {}
      );
      setModalOpen(false);
      setToast({ type: 'success', text: t(lang, 'cancel.successToast') });
      await loadRefunds();
      window.setTimeout(() => {
        window.location.assign('/');
      }, 1500);
    } catch (err) {
      const message = String(err instanceof Error ? err.message : '');
      if (/REFUND_AMOUNT_CHANGED|refund amount changed/i.test(message)) {
        // Amounts moved since the preview — refresh eligibility, keep confirm disabled.
        setPreview(null);
        setPreviewError(t(lang, 'cancel.amountChanged'));
        setModalOpen(true);
      } else if (/REFUND_ALREADY_PROCESSED|already been processed/i.test(message)) {
        setPreview(null);
        setPreviewError(t(lang, 'cancel.alreadyProcessed'));
        setModalOpen(true);
      } else {
        setPreviewError(message || t(lang, 'cancel.error'));
        setToast({ type: 'error', text: message || t(lang, 'cancel.error') });
      }
    } finally {
      setBusy(false);
    }
  }

  async function openRefundModal() {
    setRefundModalOpen(true);
    setRefundError('');
    setRefundPreview(null);
    try {
      const data = await getRefundPreview({});
      if (data && data.verification_unavailable) {
        setRefundError(t(lang, 'cancel.verificationUnavailable'));
        return;
      }
      setRefundPreview(data);
    } catch {
      setRefundError(t(lang, 'cancel.verificationUnavailable'));
    }
  }

  async function requestRefund() {
    if (!refundPreview || refundBusy) return;
    setRefundBusy(true);
    setRefundError('');
    try {
      await processClientRefund({
        expectedRefundCents: Number(refundPreview.refund_cents),
        chargeId: refundPreview.charge_id || '',
        currency: refundPreview.currency || 'usd',
      });
      setRefundModalOpen(false);
      setRefundPending(true);
      setToast({ type: 'success', text: t(lang, 'refund.success') });
      await loadRefunds();
    } catch (err) {
      const message = String(err instanceof Error ? err.message : '');
      if (
        /REFUND_AMOUNT_CHANGED|REFUND_PURCHASE_MISMATCH|amount changed|no longer matches/i.test(
          message
        )
      ) {
        setRefundPreview(null);
        setRefundError(t(lang, 'cancel.amountChanged'));
      } else if (/REFUND_ALREADY_PROCESSED|already been processed/i.test(message)) {
        setRefundPreview(null);
        setRefundError(t(lang, 'cancel.alreadyProcessed'));
      } else {
        setRefundError(message || t(lang, 'refund.error'));
        setToast({ type: 'error', text: message || t(lang, 'refund.error') });
      }
    } finally {
      setRefundBusy(false);
    }
  }

  async function resendVerification() {
    if (!user || verificationBusy) return;
    setVerificationBusy(true);
    try {
      await requestEmailVerification(user);
      setToast({ type: 'success', text: 'Verification email sent.' });
    } catch (err) {
      setToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to send verification email.',
      });
    } finally {
      setVerificationBusy(false);
    }
  }

  async function refreshVerificationStatus() {
    if (!user || verificationBusy) return;
    setVerificationBusy(true);
    try {
      await user.reload();
      setEmailVerified(user.emailVerified);
      setToast({
        type: 'success',
        text: user.emailVerified ? 'Your email is verified.' : 'Your email is still not verified.',
      });
    } catch (err) {
      setToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to refresh verification status.',
      });
    } finally {
      setVerificationBusy(false);
    }
  }

  function luxuryErrorText(data: any, status: number) {
    const code = data && data.code;
    if (code === 'LUXURY_TEMPLATE_UPGRADE_REQUIRED') return t(lang, 'studio.luxuryUpgradeRequired');
    if (code === 'AUTH_REQUIRED' || status === 401) return t(lang, 'account.sessionExpired');
    if (code === 'EDIT_LIMIT_REACHED') {
      return tFormat(lang, 'studio.editLimitReached', {
        limit: String(data && data.editsLimit != null ? data.editsLimit : ''),
        plan: String(data && data.plan ? data.plan : plan ? localize(plan.name, lang) : ''),
      });
    }
    if (code === 'DOWNLOAD_LIMIT_REACHED') {
      return tFormat(lang, 'studio.downloadLimitReached', {
        limit: String(data && data.downloadsLimit != null ? data.downloadsLimit : ''),
        plan: String(plan ? localize(plan.name, lang) : ''),
        next: 'Pro',
      });
    }
    if (code === 'LUXURY_GENERATION_FAILED') return t(lang, 'account.noResumeDraft');
    if (code === 'PDF_NOT_FOUND') return t(lang, 'studio.pdfFailed');
    return (data && data.error) || `Luxury PDF failed (${status})`;
  }

  function downloadBlob(res: Response, label: string) {
    return res.blob().then((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pdfFilenameFromResponse(res);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setToast({ type: 'success', text: `${label}: ${t(lang, 'studio.downloadOk')}` });
    });
  }

  async function onGenerateLuxury(
    asset: 'resume' | 'cover_letter' | 'career_guide',
    inputs: any,
    label: string,
    docLang: string = lang
  ) {
    if (!hasLuxuryPdfs || pdfBusy || luxBusy) return;
    if (asset === 'resume') setPdfBusy(true);
    else setLuxBusy(true);
    try {
      const res = await fetchPersonalizedLuxury(asset, inputs, docLang);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setToast({ type: 'error', text: luxuryErrorText(data, res.status) });
        return;
      }
      await downloadBlob(res, label);
      setLuxModal(null);
    } catch (err) {
      setToast({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'studio.pdfFailed'),
      });
    } finally {
      setPdfBusy(false);
      setLuxBusy(false);
    }
  }

  async function onAnalyzeJob() {
    if (jobBusy || !jobDesc.trim()) return;
    setJobBusy(true);
    setJobError('');
    setJobResult(null);
    try {
      let token = '';
      try {
        token = user ? await user.getIdToken(true) : '';
      } catch {
        token = '';
      }
      const res = await fetch('/api/job-match', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ jobDescription: jobDesc, lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = data && data.code;
        if (code === 'PRO_PLAN_REQUIRED') setJobError(t(lang, 'account.job.restricted'));
        else if (code === 'AUTH_REQUIRED') setJobError(t(lang, 'account.sessionExpired'));
        else if (code === 'JOB_DESCRIPTION_REQUIRED')
          setJobError(t(lang, 'account.job.placeholder'));
        else setJobError((data && data.error) || t(lang, 'account.job.failed'));
        return;
      }
      setJobResult(data);
      applyRequestIdRef.current = ''; // a new preview is a new operation
    } catch (err) {
      setJobError(err instanceof Error ? err.message : t(lang, 'account.job.failed'));
    } finally {
      setJobBusy(false);
    }
  }

  async function onCareerAction(action: string) {
    if (careerBusy) return;
    setCareerBusy(true);
    setCareerError('');
    setCareerResult(null);
    try {
      let token = '';
      try {
        token = user ? await user.getIdToken(true) : '';
      } catch {
        token = '';
      }
      const res = await fetch('/api/career-services', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action, inputs: { targetRole: careerRole }, lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = data && data.code;
        if (code === 'BUSINESS_PLAN_REQUIRED') setCareerError(t(lang, 'account.career.restricted'));
        else if (code === 'PRO_PLAN_REQUIRED')
          setCareerError(t(lang, 'account.interview.restricted'));
        else if (code === 'AUTH_REQUIRED') setCareerError(t(lang, 'account.sessionExpired'));
        else setCareerError((data && data.error) || t(lang, 'account.job.failed'));
        return;
      }
      setCareerResult(data);
    } catch (err) {
      setCareerError(err instanceof Error ? err.message : t(lang, 'account.job.failed'));
    } finally {
      setCareerBusy(false);
    }
  }

  async function onInterviewAction(action: string) {
    if (careerBusy) return;
    setCareerBusy(true);
    setInterviewError('');
    setInterviewResult(null);
    try {
      let token = '';
      try {
        token = user ? await user.getIdToken(true) : '';
      } catch {
        token = '';
      }
      const res = await fetch('/api/career-services', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action, inputs: { targetRole: careerRole }, lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = data && data.code;
        if (code === 'PRO_PLAN_REQUIRED')
          setInterviewError(t(lang, 'account.interview.restricted'));
        else if (code === 'BUSINESS_PLAN_REQUIRED')
          setInterviewError(t(lang, 'account.career.restricted'));
        else if (code === 'AUTH_REQUIRED') setInterviewError(t(lang, 'account.sessionExpired'));
        else setInterviewError((data && data.error) || t(lang, 'account.job.failed'));
        return;
      }
      setInterviewResult(data);
    } catch (err) {
      setInterviewError(err instanceof Error ? err.message : t(lang, 'account.job.failed'));
    } finally {
      setCareerBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await auth.signOut();
    } catch {
      /* remain signed in on failure */
    }
  }

  async function onSubmitSupport() {
    if (supportBusy || !supportSubject.trim() || !supportMessage.trim()) return;
    setSupportBusy(true);
    setSupportOutcome(null);
    try {
      let token = '';
      try {
        token = user ? await user.getIdToken(true) : '';
      } catch {
        token = '';
      }
      const res = await fetch('/api/support-request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ subject: supportSubject, message: supportMessage }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSupportOutcome({ error: (data && data.error) || t(lang, 'account.support.error') });
        return;
      }
      setSupportOutcome({ reference: data.reference });
      setSupportSubject('');
      setSupportMessage('');
    } catch (err) {
      setSupportOutcome({
        error: err instanceof Error ? err.message : t(lang, 'account.support.error'),
      });
    } finally {
      setSupportBusy(false);
    }
  }

  async function onApplyCustomization() {
    if (customizeBusy || !jobDesc.trim() || !jobResult || !jobResult.customizedResume) return;
    setCustomizeBusy(true);
    setJobError('');
    try {
      let token = '';
      try {
        token = user ? await user.getIdToken(true) : '';
      } catch {
        token = '';
      }
      // Same operation (this exact preview) reuses its request id across retries;
      // a new analysis resets it (onAnalyzeJob) so a new preview = new operation.
      if (!applyRequestIdRef.current) {
        applyRequestIdRef.current =
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}`;
      }
      const res = await fetch('/api/resume/customize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          draftVersion: jobResult.draftVersion || '',
          requestId: applyRequestIdRef.current,
          lang,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = data && data.code;
        if (code === 'EDIT_LIMIT_REACHED') {
          setJobError(
            tFormat(lang, 'studio.editLimitReached', {
              limit: String(data && data.editsLimit != null ? data.editsLimit : ''),
              plan: String(data && data.plan ? data.plan : plan ? localize(plan.name, lang) : ''),
            })
          );
        } else if (code === 'DRAFT_CHANGED') {
          setJobError(t(lang, 'account.job.draftChanged'));
        } else if (code === 'INVALID_CUSTOMIZATION') {
          setJobError(t(lang, 'account.job.previewMismatch'));
        } else if (code === 'PRO_PLAN_REQUIRED') setJobError(t(lang, 'account.job.restricted'));
        else if (code === 'AUTH_REQUIRED') setJobError(t(lang, 'account.sessionExpired'));
        else setJobError((data && data.error) || t(lang, 'account.job.applyError'));
        return;
      }
      applyRequestIdRef.current = ''; // operation completed; next apply is a new operation
      setToast({ type: 'success', text: t(lang, 'account.job.applied') });
    } catch (err) {
      setJobError(err instanceof Error ? err.message : t(lang, 'account.job.applyError'));
    } finally {
      setCustomizeBusy(false);
    }
  }

  function openLuxModal(asset: 'cover_letter' | 'career_guide') {
    try {
      const saved = JSON.parse(localStorage.getItem('resumora_lux_inputs') || '{}');
      setLuxForm((f) => ({ ...f, ...saved }));
    } catch {
      /* ignore */
    }
    setLuxModal(asset);
  }

  function submitLuxModal() {
    const asset = luxModal;
    if (!asset) return;
    try {
      localStorage.setItem('resumora_lux_inputs', JSON.stringify(luxForm));
    } catch {
      /* ignore */
    }
    const inputs =
      asset === 'cover_letter'
        ? {
            jobTitle: luxForm.jobTitle,
            company: luxForm.company,
            jobDescription: luxForm.jobDescription,
            hiringManager: luxForm.hiringManager,
            additionalInfo: luxForm.additionalInfo,
          }
        : { targetRole: luxForm.targetRole || luxForm.jobTitle };
    const docLang = luxForm.language || lang;
    const label =
      asset === 'cover_letter'
        ? t(lang, `account.luxuryAsset.coverLetterGuide`)
        : t(lang, `account.luxuryAsset.careerGuide`);
    void onGenerateLuxury(asset, inputs, label, docLang);
  }

  async function downloadLuxuryPdf(fileName, label) {
    if (!hasLuxuryPdfs || pdfBusy) return;
    setPdfBusy(true);
    try {
      const res = await fetchLuxuryPdf(fileName);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const code = data && data.code;
        const text =
          code === 'LUXURY_TEMPLATE_UPGRADE_REQUIRED'
            ? t(lang, 'studio.luxuryUpgradeRequired')
            : code === 'AUTH_REQUIRED' || res.status === 401
              ? t(lang, 'account.sessionExpired')
              : code === 'PDF_NOT_FOUND'
                ? t(lang, 'studio.pdfFailed')
                : (data && data.error) || `Luxury PDF failed (${res.status})`;
        setToast({ type: 'error', text });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setToast({ type: 'success', text: `${label}: ${t(lang, 'studio.downloadOk')}` });
    } catch (err) {
      setToast({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'studio.pdfFailed'),
      });
    } finally {
      setPdfBusy(false);
    }
  }

  if (authLoading) {
    return (
      <div className="account-page">
        <p className="muted">{t(lang, 'account.loading')}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="account-page">
        <h1>{t(lang, 'account.title')}</h1>
        <p>
          {t(lang, 'account.signInHint')} <a href="/login">{t(lang, 'auth.signIn')}</a>
        </p>
      </div>
    );
  }

  return (
    <div className="account-page">
      {journey.state === 'READY_TO_UPLOAD' ? (
        <section className="account-card journey-empty">
          <h2>Build your resume</h2>
          <p className="muted">
            Upload your existing resume and let our AI structure it into a polished draft.
          </p>
          <a
            className="btn-primary"
            href={journey.nextAction.route}
            style={{ display: 'inline-block' }}
          >
            {journey.nextAction.label}
          </a>
        </section>
      ) : null}
      {!emailVerified ? (
        <div
          role="status"
          style={{
            background: 'rgba(212, 175, 55, 0.14)',
            border: '1px solid var(--color-gold)',
            borderRadius: 12,
            color: 'var(--color-gold)',
            marginBottom: 20,
            padding: '12px 16px',
          }}
        >
          Your email is not yet verified. Check your inbox for the verification link.{' '}
          <button
            type="button"
            onClick={resendVerification}
            disabled={verificationBusy}
            style={{
              background: 'transparent',
              border: 0,
              color: 'inherit',
              cursor: verificationBusy ? 'wait' : 'pointer',
              fontWeight: 700,
              padding: 0,
              textDecoration: 'underline',
            }}
          >
            {verificationBusy ? 'Sending…' : 'Resend verification email'}
          </button>
          <button
            type="button"
            onClick={refreshVerificationStatus}
            disabled={verificationBusy}
            style={{
              background: 'transparent',
              border: 0,
              color: 'inherit',
              cursor: verificationBusy ? 'wait' : 'pointer',
              marginLeft: 12,
              padding: 0,
              textDecoration: 'underline',
            }}
          >
            Refresh status
          </button>
        </div>
      ) : null}
      <header className="account-hero">
        <h1>{t(lang, 'account.title')}</h1>
      </header>

      <section className="account-card">
        <h2>{t(lang, 'account.myAccountTitle')}</h2>
        <p>
          {plan ? (
            <>
              <strong>{localize(plan.name, lang)}</strong> — {plan.priceLabel}
            </>
          ) : (
            t(lang, 'account.noPlan')
          )}
        </p>
        {payStatus === 'paid' && subscriptionActive ? (
          <p className="muted">{t(lang, 'account.paymentStatus.paid')}</p>
        ) : null}
        {payStatus === 'refunded' ? (
          <p className="muted">{t(lang, 'account.paymentStatus.refunded')}</p>
        ) : null}
        {subscriptionActive ? (
          <p>
            <strong>
              {tFormat(lang, 'account.remainingEdits', {
                n: Math.max(0, tierLimits.editsLimit - counters.editsUsed),
              })}
            </strong>
          </p>
        ) : null}
        {!subscriptionActive ? (
          <p className="muted">
            {t(lang, 'account.noPlan')} — <a href="/pricing">{t(lang, 'studio.choosePlan')}</a>
          </p>
        ) : null}
      </section>

      <section className="account-card">
        <h2>{t(lang, 'account.servicesTitle')}</h2>
        <p className="muted">{t(lang, 'account.servicesLead')}</p>
        <div
          className="service-grid"
          style={{
            display: 'grid',
            gap: 12,
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          }}
        >
          {[
            { key: 'resume', icon: '📄', label: t(lang, 'service.resume') },
            { key: 'cover', icon: '✉️', label: t(lang, 'service.coverLetter') },
            { key: 'career', icon: '🧭', label: t(lang, 'service.careerPlan') },
            { key: 'job', icon: '🎯', label: t(lang, 'service.jobAssistant') },
            { key: 'interview', icon: '🎤', label: t(lang, 'service.interview') },
          ].map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setWorkspace(workspace === s.key ? '' : s.key)}
              aria-pressed={workspace === s.key}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                padding: '18px 16px',
                borderRadius: 14,
                border: '2px solid #b28a1c',
                background:
                  workspace === s.key ? 'var(--color-gold-bright, #e8c456)' : 'var(--color-gold)',
                color: '#0a1f3d',
                fontWeight: 800,
                fontSize: '1.05rem',
                cursor: 'pointer',
                minHeight: 64,
                boxShadow: workspace === s.key ? '0 0 0 3px rgba(201,162,39,0.35)' : 'none',
              }}
            >
              <span aria-hidden="true" style={{ fontSize: '1.4rem' }}>
                {s.icon}
              </span>
              {s.label}
            </button>
          ))}
        </div>
      </section>

      {workspace === 'resume' ? (
        <section className="account-card">
          <h2>{t(lang, 'service.resume')}</h2>
          <p className="muted">{t(lang, 'account.freeEditsLead')}</p>
          {draftLoadStatus === 'loading' ? (
            <p className="muted" role="status">
              {t(lang, 'account.resumeLoading')}
            </p>
          ) : null}
          {draftLoadStatus === 'empty' ? (
            <p className="muted" role="status">
              {t(lang, 'account.noResume')}
            </p>
          ) : null}
          {draftLoadStatus === 'error' ? (
            <p className="error-text" role="alert">
              {t(lang, 'account.resumeLoadError')}{' '}
              <button type="button" className="ghost" onClick={loadSavedResume}>
                {t(lang, 'account.resumeRetry')}
              </button>{' '}
              <button type="button" className="ghost" onClick={openRecover}>
                {t(lang, 'account.recoverResume')}
              </button>
            </p>
          ) : null}
          {downloadError ? <p className="error-text">{downloadError}</p> : null}
          <div className="luxury-pdf-list" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              onClick={openViewer}
              disabled={viewerBusy}
              className="primary"
              style={{
                display: 'inline-block',
                padding: '10px 18px',
                borderRadius: 999,
                background: 'var(--color-gold)',
                border: 'none',
                color: 'var(--color-navy)',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {t(lang, 'account.viewResume')}
            </button>
            <a
              href="/resume-studio?action=edit"
              className="primary"
              style={{ display: 'inline-block', padding: '10px 18px', borderRadius: 999 }}
            >
              {t(lang, 'account.freeEditsEdit')}
            </a>
            <a
              href="/resume-studio?action=preview"
              style={{
                display: 'inline-block',
                padding: '10px 18px',
                borderRadius: 999,
                border: '1px solid var(--color-gold)',
                color: 'var(--color-navy)',
                textDecoration: 'none',
              }}
            >
              {t(lang, 'account.freeEditsPreview')}
            </a>
            <a
              href="/resume-studio?action=approve"
              style={{
                display: 'inline-block',
                padding: '10px 18px',
                borderRadius: 999,
                border: '1px solid var(--color-gold)',
                color: 'var(--color-navy)',
                textDecoration: 'none',
              }}
            >
              {t(lang, 'account.freeEditsSave')}
            </a>
            <button
              type="button"
              onClick={downloadUpdatedResume}
              disabled={downloadBusy}
              style={{
                display: 'inline-block',
                padding: '10px 18px',
                borderRadius: 999,
                border: '1px solid var(--color-gold)',
                background: 'transparent',
                color: 'var(--color-navy)',
                textDecoration: 'none',
                cursor: 'pointer',
              }}
            >
              {downloadBusy ? t(lang, 'studio.downloading') : t(lang, 'account.freeEditsDownload')}
            </button>
            {hasLuxuryPdfs ? (
              <button
                type="button"
                onClick={() =>
                  onGenerateLuxury('resume', {}, t(lang, 'account.luxuryAsset.resumeTemplates'))
                }
                disabled={pdfBusy}
                style={{
                  display: 'inline-block',
                  padding: '10px 18px',
                  borderRadius: 999,
                  border: '1px solid var(--color-gold)',
                  background: 'transparent',
                  color: 'var(--color-navy)',
                  cursor: 'pointer',
                }}
              >
                {t(lang, 'account.luxuryAsset.resumeTemplates')}
              </button>
            ) : null}
            <button
              type="button"
              onClick={openRecover}
              disabled={recoverBusy}
              style={{
                display: 'inline-block',
                padding: '10px 18px',
                borderRadius: 999,
                border: '1px dashed var(--color-gold)',
                background: 'transparent',
                color: 'var(--color-navy)',
                textDecoration: 'none',
                cursor: 'pointer',
              }}
            >
              {t(lang, 'account.recoverResume')}
            </button>
            <a
              href="/resume-studio"
              style={{
                display: 'inline-block',
                padding: '10px 18px',
                borderRadius: 999,
                border: '1px solid var(--color-gold)',
                color: 'var(--color-navy)',
                textDecoration: 'none',
              }}
            >
              {t(lang, 'service.resumeCreateUpload')}
            </a>
          </div>
          <ul className="muted" style={{ marginTop: 10, marginBottom: 0 }}>
            <li>
              {counters.recentEdits > 0
                ? tFormat(lang, 'account.freeEditsHistory', { n: counters.recentEdits })
                : counters.editsUsed > 0
                  ? t(lang, 'account.freeEditsHistorical')
                  : t(lang, 'account.freeEditsNoHistory')}
            </li>
            {counters.lastEditAt ? (
              <li>
                {tFormat(lang, 'account.freeEditsLastEdit', {
                  date: new Date(counters.lastEditAt).toLocaleString(
                    lang === 'fr' ? 'fr-CA' : lang === 'es' ? 'es' : 'en'
                  ),
                })}
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}

      {workspace === 'cover' ? (
        <section className="account-card">
          <h2>{t(lang, 'service.coverLetter')}</h2>
          <p className="muted">{t(lang, 'account.docs.lead')}</p>
          {isProOrBusiness ? (
            <>
              <label className="account-field">
                {t(lang, 'account.luxury.jobTitle')}
                <input
                  value={luxForm.jobTitle}
                  onChange={(e) => setLuxForm({ ...luxForm, jobTitle: e.target.value })}
                  placeholder={t(lang, 'account.luxury.jobTitlePlaceholder')}
                  style={{ width: '100%', maxWidth: 420, display: 'block', marginBottom: 10 }}
                />
              </label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                <button
                  type="button"
                  className="primary"
                  onClick={generateCoverPreview}
                  disabled={coverPreviewBusy || pdfBusy}
                  style={{ borderRadius: 999 }}
                >
                  {coverPreviewBusy
                    ? t(lang, 'studio.syncSyncing')
                    : t(lang, 'account.coverGeneratePreview')}
                </button>
                <button
                  type="button"
                  onClick={downloadCoverLetter}
                  disabled={pdfBusy || !coverText.trim()}
                  style={{
                    borderRadius: 999,
                    border: '1px solid var(--color-gold)',
                    background: 'transparent',
                    color: 'var(--color-navy)',
                    fontWeight: 600,
                    padding: '8px 14px',
                    cursor: 'pointer',
                  }}
                >
                  {pdfBusy ? t(lang, 'studio.downloading') : t(lang, 'account.coverDownloadPdf')}
                </button>
              </div>
              {coverPreviewError ? <p className="error-text">{coverPreviewError}</p> : null}
              <label className="account-field">
                {t(lang, 'account.coverEditLabel')}
                <textarea
                  rows={12}
                  value={coverText}
                  onChange={(e) => setCoverText(e.target.value)}
                  placeholder={t(lang, 'account.coverEditPlaceholder')}
                  style={{ width: '100%', maxWidth: 620, display: 'block', marginTop: 4 }}
                />
              </label>
            </>
          ) : (
            <p className="muted">
              {t(lang, 'account.career.restricted')}{' '}
              <a href="/pricing">{t(lang, 'account.viewBenefits')}</a>
            </p>
          )}
        </section>
      ) : null}

      {workspace === 'job' ? (
        <section className="account-card">
          <h2>{t(lang, 'account.job.title')}</h2>
          {isProOrBusiness ? (
            <>
              <p className="muted">{t(lang, 'account.job.needResume')}</p>
              <textarea
                rows={6}
                value={jobDesc}
                onChange={(e) => setJobDesc(e.target.value)}
                placeholder={t(lang, 'account.job.placeholder')}
                style={{ width: '100%', maxWidth: 640, display: 'block', marginBottom: 10 }}
              />
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setJobView(null);
                  void onAnalyzeJob();
                }}
                disabled={jobBusy || !jobDesc.trim()}
              >
                {jobBusy ? t(lang, 'account.job.analyzing') : t(lang, 'account.job.analyze')}
              </button>{' '}
              <button
                type="button"
                onClick={() => {
                  setJobView('compare');
                  void onAnalyzeJob();
                }}
                disabled={jobBusy || !jobDesc.trim()}
                style={{
                  border: '1px solid var(--color-gold)',
                  borderRadius: 999,
                  background: 'transparent',
                  color: 'var(--color-navy)',
                  cursor: jobBusy ? 'wait' : 'pointer',
                  fontWeight: 600,
                  padding: '8px 14px',
                }}
              >
                {t(lang, 'account.job.compare')}
              </button>{' '}
              <button
                type="button"
                onClick={() => {
                  setJobView('gaps');
                  void onAnalyzeJob();
                }}
                disabled={jobBusy || !jobDesc.trim()}
                style={{
                  border: '1px solid var(--color-gold)',
                  borderRadius: 999,
                  background: 'transparent',
                  color: 'var(--color-navy)',
                  cursor: jobBusy ? 'wait' : 'pointer',
                  fontWeight: 600,
                  padding: '8px 14px',
                }}
              >
                {t(lang, 'account.job.gaps')}
              </button>
              {jobError ? <p className="error-text">{jobError}</p> : null}
              {jobResult ? (
                <div className="job-match-results" role="status">
                  {jobView !== 'gaps' ? (
                    <>
                      <p className="muted">
                        {tFormat(lang, 'account.job.alignment', {
                          score: jobResult.match && jobResult.match.alignmentScore,
                        })}
                      </p>
                      <p className="muted">
                        <strong>{t(lang, 'account.job.matched')}:</strong>{' '}
                        {(jobResult.match && jobResult.match.matchedSkills.join(', ')) || '—'}
                      </p>
                      {jobResult.transferableSkills && jobResult.transferableSkills.length ? (
                        <p className="muted">
                          <strong>{t(lang, 'account.job.transferable')}:</strong>{' '}
                          {jobResult.transferableSkills.join(', ')}
                        </p>
                      ) : null}
                      {jobResult.tailoredSummary ? (
                        <p className="muted">
                          <strong>{t(lang, 'account.job.tailoredSummary')}:</strong>{' '}
                          {jobResult.tailoredSummary}
                        </p>
                      ) : null}
                    </>
                  ) : null}
                  {jobView !== 'compare' ? (
                    <>
                      <p className="muted">
                        <strong>{t(lang, 'account.job.missing')}:</strong>{' '}
                        {(jobResult.match && jobResult.match.missingSkills.join(', ')) || '—'}
                      </p>
                      {jobResult.customizationSuggestions &&
                      jobResult.customizationSuggestions.length ? (
                        <p className="muted">
                          <strong>{t(lang, 'account.job.suggestions')}:</strong>{' '}
                          {jobResult.customizationSuggestions.join('; ')}
                        </p>
                      ) : null}
                      {jobResult.achievementSuggestions &&
                      jobResult.achievementSuggestions.length ? (
                        <p className="muted">
                          <strong>{t(lang, 'account.job.achievements')}:</strong>{' '}
                          {jobResult.achievementSuggestions.join('; ')}
                        </p>
                      ) : null}
                    </>
                  ) : null}
                  {jobView !== 'gaps' && jobResult.customizedResume ? (
                    <div
                      className="muted"
                      style={{
                        border: '1px solid var(--color-gold)',
                        borderRadius: 8,
                        padding: 10,
                        marginTop: 8,
                      }}
                    >
                      <strong>{t(lang, 'account.job.preview')}</strong>
                      <p>
                        {t(lang, 'studio.summary')}: {jobResult.customizedResume.summary || '—'}
                      </p>
                      <p>
                        {t(lang, 'studio.skills')}:{' '}
                        {(jobResult.customizedResume.skills || []).join(', ') || '—'}
                      </p>
                      <p className="muted">{t(lang, 'account.job.applyNote')}</p>
                      <button
                        type="button"
                        className="primary"
                        onClick={onApplyCustomization}
                        disabled={customizeBusy}
                      >
                        {customizeBusy
                          ? t(lang, 'account.job.applying')
                          : t(lang, 'account.job.applySave')}
                      </button>
                    </div>
                  ) : null}
                  {jobView === null && jobResult.job && jobResult.job.responsibilities.length ? (
                    <p className="muted">
                      <strong>{t(lang, 'account.job.responsibilities')}:</strong>{' '}
                      {jobResult.job.responsibilities.slice(0, 5).join('; ')}
                    </p>
                  ) : null}
                  {jobView === null && jobResult.job && jobResult.job.requirements.length ? (
                    <p className="muted">
                      <strong>{t(lang, 'account.job.requirements')}:</strong>{' '}
                      {jobResult.job.requirements.slice(0, 5).join('; ')}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            <p className="muted">
              {t(lang, 'account.job.restricted')}{' '}
              <a
                href="/pricing"
                className="primary"
                style={{ display: 'inline-block', padding: '8px 14px', borderRadius: 999 }}
              >
                {t(lang, 'account.viewBenefits')}
              </a>
            </p>
          )}
        </section>
      ) : null}

      {workspace === 'interview' ? (
        <section className="account-card">
          <h2>{t(lang, 'account.interview.title')}</h2>
          {isProOrBusiness ? (
            <>
              <p className="muted">{t(lang, 'account.career.roleLabel')}</p>
              <input
                value={careerRole}
                onChange={(e) => setCareerRole(e.target.value)}
                placeholder={t(lang, 'account.luxury.targetRole')}
                style={{ width: '100%', maxWidth: 400, marginBottom: 8, display: 'block' }}
              />
              <div
                className="luxury-pdf-list"
                style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}
              >
                {[
                  { action: 'interview_questions', tier: 'pro' },
                  { action: 'interview_answers', tier: 'business' },
                  { action: 'difficult_questions', tier: 'business' },
                  { action: 'introduction_pitch', tier: 'business' },
                ].map(({ action, tier }) => {
                  const allowed = tier === 'pro' ? isProOrBusiness : isBusiness;
                  return allowed ? (
                    <button
                      key={action}
                      type="button"
                      onClick={() => onInterviewAction(action)}
                      disabled={careerBusy}
                      style={{
                        border: '1px solid var(--color-gold)',
                        borderRadius: 999,
                        background: 'transparent',
                        color: 'var(--color-navy)',
                        cursor: careerBusy ? 'wait' : 'pointer',
                        fontWeight: 600,
                        padding: '8px 14px',
                      }}
                    >
                      {t(lang, `account.career.actions.${action}`)}
                    </button>
                  ) : (
                    <a
                      key={action}
                      href="/pricing"
                      style={{
                        border: '1px dashed var(--color-gold)',
                        borderRadius: 999,
                        padding: '8px 14px',
                        color: 'var(--color-navy)',
                        textDecoration: 'none',
                        fontWeight: 600,
                      }}
                    >
                      {t(lang, `account.career.actions.${action}`)} —{' '}
                      {t(lang, 'account.viewBenefits')}
                    </a>
                  );
                })}
              </div>
              {interviewError ? <p className="error-text">{interviewError}</p> : null}
              {interviewResult && interviewResult.sections ? (
                <div className="job-match-results" role="status">
                  {interviewResult.sections.map((sec, i) => (
                    <div key={i} style={{ marginBottom: 10 }}>
                      <strong>{sec.title}</strong>
                      <ul>
                        {(sec.lines || []).map((l: string, j: number) =>
                          l ? <li key={j}>{l}</li> : <li key={j}>&nbsp;</li>
                        )}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <p className="muted">
              {t(lang, 'account.interview.restricted')}{' '}
              <a href="/pricing">{t(lang, 'account.viewBenefits')}</a>
            </p>
          )}
        </section>
      ) : null}

      {workspace === 'career' ? (
        <section className="account-card">
          <h2>{t(lang, 'account.career.title')}</h2>
          {isBusiness ? (
            <>
              <p className="muted">{t(lang, 'account.career.roleLabel')}</p>
              <div
                className="luxury-pdf-list"
                style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}
              >
                {[
                  'background_analysis',
                  'career_strategy',
                  'occupation_matching',
                  'alternative_careers',
                  'linkedin_optimization',
                  'interview_answers',
                  'difficult_questions',
                  'introduction_pitch',
                  'salary_negotiation',
                  'follow_up_email',
                  'thank_you_email',
                ].map((action) => (
                  <button
                    key={action}
                    type="button"
                    onClick={() => onCareerAction(action)}
                    disabled={careerBusy}
                    style={{
                      border: '1px solid var(--color-gold)',
                      borderRadius: 999,
                      background: 'transparent',
                      color: 'var(--color-navy)',
                      cursor: careerBusy ? 'wait' : 'pointer',
                      fontWeight: 600,
                      padding: '8px 14px',
                    }}
                  >
                    {t(lang, `account.career.actions.${action}`) !==
                    `account.career.actions.${action}`
                      ? t(lang, `account.career.actions.${action}`)
                      : action}
                  </button>
                ))}
              </div>
              {careerError ? <p className="error-text">{careerError}</p> : null}
              {careerResult && careerResult.sections ? (
                <div className="job-match-results" role="status">
                  {careerResult.sections.map((sec, i) => (
                    <div key={i} style={{ marginBottom: 10 }}>
                      <strong>{sec.title}</strong>
                      <ul>
                        {(sec.lines || []).map((l: string, j: number) =>
                          l ? <li key={j}>{l}</li> : <li key={j}>&nbsp;</li>
                        )}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <p className="muted">
              {t(lang, 'account.career.restricted')}{' '}
              <a href="/pricing">{t(lang, 'account.upgradePlan')}</a>
            </p>
          )}
          {hasLuxuryPdfs ? (
            <div style={{ marginTop: 10 }}>
              <button type="button" onClick={() => openLuxModal('career_guide')} disabled={pdfBusy}>
                {t(lang, 'account.luxuryAsset.careerGuide')}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="account-card">
        <h2>{t(lang, 'account.manageTitle')}</h2>
        <p className="muted">{t(lang, 'account.manageLead')}</p>
        <div className="luxury-pdf-list" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {hasActivePaidPlan && refundEligible === true ? (
            <button
              type="button"
              className="btn-cancel-plan"
              onClick={openRefundModal}
              disabled={refundPending}
              style={{ borderRadius: 999 }}
            >
              {refundPending ? t(lang, 'refund.pendingButton') : t(lang, 'refund.requestButton')}
            </button>
          ) : null}
          <button
            type="button"
            className="btn-cancel-plan"
            onClick={handleLogout}
            style={{ borderRadius: 999 }}
          >
            {t(lang, 'account.logout')}
          </button>
        </div>
      </section>

      <section className="account-card">
        <h2>{t(lang, 'account.support.title')}</h2>
        <p className="muted">{t(lang, 'account.support.lead')}</p>
        {supportOutcome && supportOutcome.reference ? (
          <div className="banner ok" role="status">
            {tFormat(lang, 'account.support.confirmation', { ref: supportOutcome.reference })}
          </div>
        ) : null}
        {supportOutcome && supportOutcome.error ? (
          <p className="error-text">{supportOutcome.error}</p>
        ) : null}
        <label className="account-field">
          {t(lang, 'account.support.subject')}
          <input
            value={supportSubject}
            onChange={(e) => setSupportSubject(e.target.value)}
            maxLength={120}
            style={{ width: '100%', maxWidth: 520, display: 'block', marginBottom: 8 }}
          />
        </label>
        <label className="account-field">
          {t(lang, 'account.support.message')}
          <textarea
            rows={4}
            value={supportMessage}
            onChange={(e) => setSupportMessage(e.target.value)}
            maxLength={4000}
            style={{ width: '100%', maxWidth: 520, display: 'block', marginBottom: 8 }}
          />
        </label>
        <button
          type="button"
          className="primary"
          onClick={onSubmitSupport}
          disabled={supportBusy || !supportSubject.trim() || !supportMessage.trim()}
        >
          {supportBusy ? t(lang, 'account.support.sending') : t(lang, 'account.support.submit')}
        </button>
        <div style={{ marginTop: 10 }}>
          <a href="/faq">{t(lang, 'account.support.faq')}</a>
        </div>
      </section>

      <section className="account-card">
        <h2>{t(lang, 'payments.listTitle')}</h2>
        <p className="muted">{t(lang, 'payments.listLead')}</p>
        {paymentsLoading ? (
          <p className="muted">{t(lang, 'payments.loading')}</p>
        ) : paymentsError ? (
          <p className="error-text">{paymentsError}</p>
        ) : payments.length === 0 ? (
          <p className="muted">{t(lang, 'payments.noHistory')}</p>
        ) : (
          <div className="refund-list">
            {payments.map((p, i) => (
              <div key={p.id || i} className="refund-row">
                <span className="muted">{p.masked_reference}</span>
                <span>
                  {tFormat(lang, 'payments.amount', {
                    amount: `$${(Number(p.amount) / 100).toFixed(2)}`,
                    currency: (p.currency || 'usd').toUpperCase(),
                  })}
                </span>
                <span>
                  {p.status === 'refunded'
                    ? t(lang, 'payments.statusRefunded')
                    : p.status === 'partial_refund'
                      ? t(lang, 'payments.statusPartial')
                      : t(lang, 'payments.statusSucceeded')}
                </span>
                <span className="muted">
                  {p.created ? new Date(p.created).toLocaleDateString() : ''}
                </span>
                {p.receipt_url ? (
                  <a href={p.receipt_url} target="_blank" rel="noreferrer">
                    {t(lang, 'payments.receipt')}
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="account-card">
        <h2>{t(lang, 'refund.historyTitle')}</h2>
        {refunds.length === 0 ? (
          <p className="muted">{t(lang, 'refund.noHistory')}</p>
        ) : (
          <ul className="refund-list">
            {refunds.map((r) => (
              <li key={r.id || r.refund_id} className="refund-row">
                <div>
                  <strong>
                    {typeof r.amount === 'number' ? `$${(r.amount / 100).toFixed(2)}` : r.amount}
                  </strong>
                  <span className="muted"> — {r.reason || '—'}</span>
                </div>
                <div className="refund-row__meta">
                  <StatusBadge status={r.status} lang={lang} />
                  <time>{r.timestamp ? new Date(r.timestamp).toLocaleString() : '—'}</time>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <CancelModal
        open={modalOpen}
        onClose={() => !busy && setModalOpen(false)}
        preview={preview}
        loading={busy}
        error={previewError}
        onConfirm={confirmCancel}
        lang={lang}
      />

      <RefundModal
        open={refundModalOpen}
        onClose={() => !refundBusy && setRefundModalOpen(false)}
        loading={refundBusy}
        error={refundError}
        onConfirm={requestRefund}
        lang={lang}
        disabled={!refundPreview}
        amountText={refundPreview ? refundPreview.refund_formatted : null}
      />

      <ResumeViewer
        open={viewerOpen}
        draft={viewerDraft}
        busy={viewerBusy}
        error={viewerError}
        onClose={() => setViewerOpen(false)}
        onDownload={downloadUpdatedResume}
        downloadBusy={downloadBusy}
      />

      {recoverOpen ? (
        <div
          className="cancel-modal-backdrop"
          role="presentation"
          onClick={() => setRecoverOpen(false)}
        >
          <div
            className="cancel-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="recover-title"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 640, width: '94vw' }}
          >
            <h2 id="recover-title">{t(lang, 'account.recoverResume')}</h2>
            <p className="muted">{recoverStatus || t(lang, 'account.recoverScanning')}</p>
            {recoverBusy ? (
              <p className="muted">{t(lang, 'account.recoverScanning')}</p>
            ) : recoverCandidates.length ? (
              <ul style={{ listStyle: 'none', padding: 0 }}>
                {recoverCandidates.map((c) => (
                  <li
                    key={c.id}
                    style={{
                      marginBottom: 8,
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>{c.label}</span>
                    <button
                      type="button"
                      className={
                        recoverSelected && recoverSelected.id === c.id ? 'primary' : 'ghost'
                      }
                      onClick={() => setRecoverSelected(c)}
                      style={{ padding: '6px 12px', borderRadius: 999 }}
                    >
                      {t(lang, 'account.recoverSelect')}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">{t(lang, 'account.recoverNone')}</p>
            )}
            {recoverSelected ? (
              <div
                style={{
                  border: '1px solid var(--color-gold)',
                  borderRadius: 8,
                  padding: 12,
                  marginTop: 10,
                }}
              >
                <strong>{t(lang, 'account.recoverPreviewTitle')}</strong>
                {recoverSelected.source === 'local' && !recoverOwnershipConfirmed ? (
                  <p className="muted">
                    {t(lang, 'account.recoverMaskedNote')}
                    <br />
                    {t(lang, 'account.recoverMaskedSource')}: {recoverSelected.label}
                    <br />
                    {t(lang, 'account.recoverMaskedSize')}:{' '}
                    {String(JSON.stringify(recoverSelected.draft || {}).length)}{' '}
                    {t(lang, 'account.recoverMaskedChars')}
                  </p>
                ) : (
                  <>
                    <p>
                      <strong>{String(recoverSelected.draft?.name || '')}</strong>
                      <span className="muted">
                        {' '}
                        {[recoverSelected.draft?.email, recoverSelected.draft?.phone]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </p>
                    {recoverSelected.draft?.summary ? (
                      <p>{String(recoverSelected.draft.summary).slice(0, 240)}</p>
                    ) : null}
                    {recoverSelected.draft?.skills ? (
                      <p className="muted">
                        {t(lang, 'studio.skills')}:{' '}
                        {Array.isArray(recoverSelected.draft.skills)
                          ? recoverSelected.draft.skills.join(', ').slice(0, 160)
                          : String(recoverSelected.draft.skills).slice(0, 160)}
                      </p>
                    ) : null}
                  </>
                )}
                <p className="muted small">{t(lang, 'account.recoverConfirmNote')}</p>
                {recoverSelected.source === 'local' ? (
                  <label className="flex items-start gap-2 text-xs" style={{ marginBottom: 8 }}>
                    <input
                      type="checkbox"
                      checked={recoverOwnershipConfirmed}
                      onChange={(e) => setRecoverOwnershipConfirmed(e.target.checked)}
                    />
                    <span>{t(lang, 'account.recoverOwnershipConfirm')}</span>
                  </label>
                ) : null}
                <button
                  type="button"
                  className="primary"
                  onClick={() => confirmRecover(recoverSelected)}
                  disabled={recoverBusy}
                  style={{ padding: '8px 14px', borderRadius: 999 }}
                >
                  {t(lang, 'account.recoverConfirm')}
                </button>
              </div>
            ) : null}
            <div style={{ marginTop: 12 }}>
              <button type="button" className="btn-keep" onClick={() => setRecoverOpen(false)}>
                {t(lang, 'viewer.close')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {luxModal ? (
        <div
          className="cancel-modal-backdrop"
          role="presentation"
          onClick={() => !luxBusy && setLuxModal(null)}
        >
          <div
            className="cancel-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lux-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="lux-modal-title">
              {luxModal === 'cover_letter'
                ? t(lang, 'account.luxuryAsset.coverLetterGuide')
                : t(lang, 'account.luxuryAsset.careerGuide')}
            </h2>
            {luxModal === 'cover_letter' ? (
              <>
                <label className="account-field">
                  {t(lang, 'account.luxury.jobTitle')}
                  <input
                    value={luxForm.jobTitle}
                    onChange={(e) => setLuxForm({ ...luxForm, jobTitle: e.target.value })}
                    placeholder="e.g. Product Manager"
                  />
                </label>
                <label className="account-field">
                  {t(lang, 'account.luxury.company')}
                  <input
                    value={luxForm.company}
                    onChange={(e) => setLuxForm({ ...luxForm, company: e.target.value })}
                  />
                </label>
                <label className="account-field">
                  {t(lang, 'account.luxury.jobDescription')}
                  <textarea
                    rows={3}
                    value={luxForm.jobDescription}
                    onChange={(e) => setLuxForm({ ...luxForm, jobDescription: e.target.value })}
                  />
                </label>
                <label className="account-field">
                  {t(lang, 'account.luxury.hiringManager')}
                  <input
                    value={luxForm.hiringManager}
                    onChange={(e) => setLuxForm({ ...luxForm, hiringManager: e.target.value })}
                  />
                </label>
                <label className="account-field">
                  {t(lang, 'account.luxury.additionalInfo')}
                  <textarea
                    rows={2}
                    value={luxForm.additionalInfo}
                    onChange={(e) => setLuxForm({ ...luxForm, additionalInfo: e.target.value })}
                  />
                </label>
                <label className="account-field">
                  {t(lang, 'account.luxury.language')}
                  <select
                    value={luxForm.language || lang}
                    onChange={(e) => setLuxForm({ ...luxForm, language: e.target.value })}
                  >
                    <option value="en">{t(lang, 'lang.en')}</option>
                    <option value="fr">{t(lang, 'lang.fr')}</option>
                    <option value="es">{t(lang, 'lang.es')}</option>
                  </select>
                </label>
              </>
            ) : (
              <label className="account-field">
                {t(lang, 'account.luxury.targetRole')}
                <input
                  value={luxForm.targetRole}
                  onChange={(e) => setLuxForm({ ...luxForm, targetRole: e.target.value })}
                  placeholder="e.g. Senior Data Engineer"
                />
              </label>
            )}
            <div className="cancel-modal__actions">
              <button
                type="button"
                className="btn-keep"
                onClick={() => setLuxModal(null)}
                disabled={luxBusy}
              >
                {t(lang, 'cancel.keepPlan')}
              </button>
              <button
                type="button"
                className="btn-confirm-cancel"
                onClick={submitLuxModal}
                disabled={luxBusy}
              >
                {luxBusy ? t(lang, 'refund.working') : t(lang, 'account.luxury.generate')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? (
        <div className={`account-toast account-toast--${toast.type}`} role="status">
          {toast.text}
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label={t(lang, 'common.dismiss')}
          >
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}

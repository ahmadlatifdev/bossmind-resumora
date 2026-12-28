import React, { useEffect, useMemo, useRef, useState } from 'react';
import { t, tFormat } from '../lib/i18n.js';
import { useLangOptional } from '../i18n/LangContext';
import { useAuth } from '../auth/AuthContext';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { saveResumeDraft, loadResumeDraft, downloadTextFile } from '../lib/userAccess.js';
import { getPlanById, localize } from '../lib/plans.js';
import { getResumeDraft, saveResumeWithSync, flushSyncQueue } from '../lib/resumeApi.js';
import { recordClientServiceEvent } from '../lib/billingApi.js';
import { setNextToast, consumeNextToast } from '../lib/toast.js';
import JourneyStepper, { type StepperStep } from '../components/JourneyStepper';
import { Joyride, STATUS, type Step } from 'react-joyride';
import '../journey.css';

const EMPTY_FORM = {
  name: '',
  email: '',
  phone: '',
  summary: '',
  experience: '',
  education: '',
  skills: '',
};

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

function splitLines(text) {
  return String(text || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function StudioPage() {
  const { lang } = useLangOptional();
  const { user, loading, subscriptionActive, planId } = useAuth();
  const [mode, setMode] = useState('upload');
  const [fileName, setFileName] = useState('');
  const [rawText, setRawText] = useState('');
  const [parsed, setParsed] = useState(() => loadResumeDraft());
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState<{
    confidence: string;
    found: string[];
    missing: string[];
  } | null>(null);
  const [planInfo, setPlanInfo] = useState<{
    id: string;
    label: string;
    editsRemaining: number;
    capabilities?: {
      downloadsLimit: number;
      downloadsUsed: number;
      downloadsRemaining: number;
      luxuryPdfs: boolean;
      careerGuides: boolean;
      interviewTraining: boolean;
      formatting: string;
      editsLimit: number;
    };
  } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [analysis, setAnalysis] = useState<any>(null);
  const requestIdRef = useRef('');
  const fileKeyRef = useRef('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [toast, setToast] = useState<string | null>(() => consumeNextToast());
  const [justParsed, setJustParsed] = useState(false);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [tourOpen, setTourOpen] = useState(() => {
    try {
      return localStorage.getItem('resumora_studio_tour_seen') !== '1';
    } catch {
      return false;
    }
  });
  const draftRef = useRef<HTMLDivElement>(null);
  const [syncStatus, setSyncStatus] = useState<string>('');
  // The purchased plan comes ONLY from the authenticated server-side record
  // (AuthContext → Firestore users/{uid}.planId). LocalStorage selections are
  // never used as the plan — that caused Basic to be shown for Pro customers.
  const selectedPlan = useMemo(() => (planId ? getPlanById(planId) : null), [planId]);
  const actionParam = useMemo(
    () => new URLSearchParams(window.location.search).get('action') || '',
    []
  );
  const sessionId = useMemo(
    () => new URLSearchParams(window.location.search).get('session_id'),
    []
  );

  // Smart route guard — no active plan → back to pricing with a toast.
  // Exception: a fresh `session_id` means the user just paid and the webhook may
  // not have written `paid:true` to Firestore yet — let the poll confirm first.
  useEffect(() => {
    if (loading) return;
    if (!user) {
      window.location.replace('/login?from=/resume-studio');
      return;
    }
    // HALT all redirects while a payment is being confirmed — the poll below decides.
    if (sessionId) return;
    if (!subscriptionActive) {
      setNextToast('Please select a plan to unlock the Resume Studio.');
      window.location.replace('/pricing');
    }
  }, [loading, user, subscriptionActive, sessionId]);

  // Poll the user's Firestore doc until the webhook confirms payment (async fulfillment).
  useEffect(() => {
    if (!sessionId || !user) return;
    if (subscriptionActive) {
      setPaymentConfirmed(true);
      return;
    }
    let cancelled = false;
    let attempts = 0;
    const poll = async () => {
      if (cancelled) return;
      attempts += 1;
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        const data = snap.exists() ? snap.data() : {};
        if (
          data.paid === true ||
          data.subscriptionStatus === 'active' ||
          data.hasActiveSubscription === true
        ) {
          setPaymentConfirmed(true);
          return;
        }
      } catch {
        /* retry */
      }
      if (!cancelled && attempts < 30) {
        window.setTimeout(poll, 2000);
      } else if (!cancelled) {
        // Give up after ~60s to avoid an infinite spinner; user can refresh.
        setPaymentConfirmed(true);
      }
    };
    poll();
    return () => {
      cancelled = true;
    };
  }, [sessionId, user, subscriptionActive]);

  // Dismiss the cross-page toast after a few seconds.
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Auto-scroll + highlight the structured draft after a fresh parse.
  useEffect(() => {
    if (!justParsed) return;
    const id = window.setTimeout(() => {
      draftRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => window.clearTimeout(id);
  }, [justParsed]);

  // Load the LATEST SAVED resume from server-side storage on every visit.
  // This keeps the Studio populated across logout/login, refresh and devices.
  // Browser localStorage is only a fallback when the server has no draft.
  useEffect(() => {
    if (!user || loading || !subscriptionActive) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await getResumeDraft();
        if (cancelled || !data || !data.found || !data.draft) return;
        const draft = data.draft || {};
        const toText = (v: unknown) => (Array.isArray(v) ? v.join('\n') : String(v || ''));
        setParsed(draft);
        saveResumeDraft(draft);
        setForm({
          name: String(draft.name || ''),
          email: String(draft.email || ''),
          phone: String(draft.phone || ''),
          summary: String(draft.summary || ''),
          experience: toText(draft.experience),
          education: toText(draft.education),
          skills: toText(draft.skills),
        });
      } catch {
        /* keep local fallback */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, loading, subscriptionActive]);

  // Deep-link actions from the Dashboard's free-edit buttons.
  useEffect(() => {
    if (!actionParam || loading) return;
    const target =
      actionParam === 'preview'
        ? 'studio-preview'
        : actionParam === 'edit'
          ? 'studio-editor'
          : actionParam === 'approve'
            ? 'studio-actions'
            : '';
    if (!target) return;
    const id = window.setTimeout(() => {
      document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 150);
    return () => window.clearTimeout(id);
  }, [actionParam, loading, parsed]);

  // Retry any drafts that were queued while offline on a previous visit.
  useEffect(() => {
    if (!user || loading || !subscriptionActive) return;
    flushSyncQueue({ onStatus: setSyncStatus, uid: user?.uid || '' }).catch(() => {});
  }, [user, loading, subscriptionActive]);

  function applyParsed(p) {
    const draft = {
      source: 'upload_parsed',
      originalFile: fileName || 'scratch',
      name: p.name || '',
      email: p.email || '',
      phone: p.phone || '',
      summary: p.summary || '',
      experience: p.experience || [],
      education: p.education || [],
      skills: p.skills || [],
      lang: p.lang || 'en',
    };
    setParsed(draft);
    saveResumeDraft(draft);
    setForm({
      name: p.name || '',
      email: p.email || '',
      phone: p.phone || '',
      summary: p.summary || '',
      experience: (p.experience || []).join('\n'),
      education: (p.education || []).join('\n'),
      skills: (p.skills || []).join('\n'),
    });
    // Automatic secure sync: approved/saved drafts are mirrored server-side so
    // logout, login and device changes never lose the resume. Never consumes
    // an edit (sync endpoint has empty-overwrite + version-history + conflict
    // guards). Failures retry with backoff, queue offline and self-report to
    // the shared error memory.
    setSyncStatus('syncing');
    saveResumeWithSync(draft, { onStatus: setSyncStatus, uid: user?.uid || '' }).then((result) => {
      if (result && result.conflict) setSyncStatus('conflict');
    });
    setJustParsed(true);
    window.setTimeout(() => setJustParsed(false), 1600);
  }

  function localizedUploadError(data: any, status: number) {
    const code = data && typeof data.code === 'string' ? data.code : '';
    const missing =
      data && Array.isArray(data.missingSections) ? data.missingSections.join(', ') : '';
    switch (code) {
      case 'EDIT_LIMIT_REACHED':
        return tFormat(lang, 'studio.editLimitReached', {
          limit: String(data && data.editsLimit != null ? data.editsLimit : ''),
          plan: String(data && data.plan ? data.plan : ''),
        });
      case 'NOT_A_RESUME':
        return tFormat(lang, 'studio.notAResume', { sections: missing });
      case 'SCANNED_PDF_OCR_NEEDED':
        return t(lang, 'studio.scannedPdfOcr');
      case 'ENCRYPTED_PDF':
        return t(lang, 'studio.encryptedPdf');
      case 'FILE_TOO_LARGE':
        return t(lang, 'studio.fileTooLarge');
      case 'CORRUPT_OR_EMPTY':
        return t(lang, 'studio.corruptFile');
      case 'UNSUPPORTED_TYPE':
        return t(lang, 'studio.unsupportedType');
      case 'DOWNLOAD_LIMIT_REACHED':
        return tFormat(lang, 'studio.downloadLimitReached', {
          limit: String(data && data.downloadsLimit != null ? data.downloadsLimit : ''),
          plan: String(planInfo && planInfo.label ? planInfo.label : ''),
          next: String(data && data.nextPlan ? data.nextPlan : ''),
        });
      case 'LUXURY_TEMPLATE_UPGRADE_REQUIRED':
        return t(lang, 'studio.luxuryUpgradeRequired');
      case 'EMPTY_DRAFT':
        return t(lang, 'studio.pdfFailed');
      default:
        return (
          (data && typeof data.error === 'string' && data.error) || `Upload failed (${status})`
        );
    }
  }

  async function onUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    // A unique request id per DISTINCT submission: a new/changed file always
    // gets a fresh id; retrying the SAME file reuses its id (server dedups
    // delayed retries without charging). Consecutive different uploads never
    // share an id.
    const fileKey = `${file.name}:${file.size}:${file.lastModified}`;
    if (fileKeyRef.current !== fileKey) {
      requestIdRef.current =
        typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}`;
      fileKeyRef.current = fileKey;
    }
    setFileName(file.name);
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const base64 = dataUrl.split(',')[1] || dataUrl;
      const idToken = user ? await user.getIdToken() : '';
      const res = await fetch('/api/resume/parse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          data: base64,
          requestId: requestIdRef.current,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(localizedUploadError(data, res.status));
        return;
      }
      applyParsed({ ...(data.parsed || {}), lang: data.lang });
      setReview(data.review || null);
      setPlanInfo(data.plan || null);
      setWarnings(data.warnings || []);
      setAnalysis(data.analysis || null);
      setMessage(t(lang, 'studio.parsedOk'));
      fileKeyRef.current = ''; // next submission gets a fresh request id
      void recordClientServiceEvent('resume_uploaded', {
        fileName: file.name,
        source: 'upload_parsed',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function onParseScratch() {
    setError('');
    setBusy(true);
    fetch('/api/resume/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        fileName: 'scratch.txt',
        mimeType: 'text/plain',
        data: btoa(unescape(encodeURIComponent(rawText))),
      }),
    })
      .then((res) => res.json().catch(() => ({})))
      .then((data) => {
        if (!data.ok) {
          setError(localizedUploadError(data, 422));
          return;
        }
        applyParsed({ ...(data.parsed || {}), lang: data.lang });
        setReview(data.review || null);
        setPlanInfo(data.plan || null);
        setWarnings(data.warnings || []);
        setMessage(t(lang, 'studio.parsedOk'));
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Structuring failed.'))
      .finally(() => setBusy(false));
  }

  function updateField(field, value) {
    const next = { ...form, [field]: value };
    setForm(next);
    const draft = {
      ...(parsed || {}),
      name: next.name,
      email: next.email,
      phone: next.phone,
      summary: next.summary,
      experience: splitLines(next.experience),
      education: splitLines(next.education),
      skills: splitLines(next.skills),
    };
    setParsed(draft);
    saveResumeDraft(draft);
  }

  function onDownloadDraft() {
    const draft = {
      name: form.name,
      email: form.email,
      phone: form.phone,
      summary: form.summary,
      experience: splitLines(form.experience),
      education: splitLines(form.education),
      skills: splitLines(form.skills),
    };
    downloadTextFile('resumora-resume-draft.json', JSON.stringify(draft, null, 2));
    const completed = { ...(parsed || {}), completed: true };
    setParsed(completed);
    saveResumeDraft(completed);
  }

  async function onGeneratePdf(template: 'clean' | 'luxury') {
    if (!user) return;
    setError('');
    setBusy(true);
    try {
      const idToken = await user.getIdToken();
      const draft = parsed || {};
      const draftLang = (draft as any).lang || 'en';
      const res = await fetch('/api/resume/pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/pdf, application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({ draft, lang: draftLang, template }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(localizedUploadError(data, res.status));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `resumora-resume-${draftLang}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMessage(t(lang, 'studio.downloadOk'));
      if (planInfo && planInfo.capabilities) {
        const used = planInfo.capabilities.downloadsUsed + 1;
        const limit = planInfo.capabilities.downloadsLimit;
        setPlanInfo({
          ...planInfo,
          capabilities: {
            ...planInfo.capabilities,
            downloadsUsed: used,
            downloadsRemaining: limit === Infinity ? Infinity : Math.max(0, limit - used),
          },
        });
      }
      const completed = { ...(parsed || {}), completed: true };
      setParsed(completed);
      saveResumeDraft(completed);
    } catch (err) {
      setError(err instanceof Error ? err.message : t(lang, 'studio.pdfFailed'));
    } finally {
      setBusy(false);
    }
  }

  const tourSteps: Step[] = useMemo(() => {
    const steps: Step[] = [
      {
        target: '.file-label',
        title: 'Step 3: Upload',
        content: 'Upload your existing resume. Our AI will do the rest.',
        placement: 'bottom',
      },
    ];
    if (parsed) {
      steps.push({
        target: '.parsed',
        title: 'Step 4: Review',
        content: 'Review the AI-generated draft and make any edits.',
        placement: 'top',
      });
      steps.push({
        target: '.parsed .primary',
        title: 'Step 5: Download',
        content: 'Download your final, ATS-optimized resume.',
        placement: 'top',
      });
    }
    return steps;
  }, [parsed]);

  function handleTourCallback(data: { status: string }) {
    const { status } = data;
    if (status === STATUS.FINISHED || status === STATUS.SKIPPED) {
      setTourOpen(false);
      try {
        localStorage.setItem('resumora_studio_tour_seen', '1');
      } catch {
        /* ignore */
      }
    }
  }

  // A fresh session_id means the user just paid: show ONE static full-screen state
  // (before the auth/loading checks) until the poll confirms the webhook landed.
  if (sessionId && !paymentConfirmed) {
    return (
      <div className="app-main page-content">
        <div className="panel parsing" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          <p>Processing your payment… Please wait.</p>
        </div>
      </div>
    );
  }

  if (loading || !user) {
    return (
      <div className="app-main page-content">
        <p className="muted">{t(lang, 'auth.checkingAccess')}</p>
      </div>
    );
  }

  if (!subscriptionActive) {
    return null; // redirecting to /pricing
  }

  const activeStep: StepperStep = parsed?.completed
    ? 'download'
    : parsed && (parsed.name || parsed.summary)
      ? 'review'
      : 'upload';

  return (
    <div className="app-main page-content">
      <h1>{t(lang, 'studio.title')}</h1>
      <p className="lead">{t(lang, 'studio.lead')}</p>

      <JourneyStepper activeStep={activeStep} />

      <Joyride
        steps={tourSteps}
        run={tourOpen}
        continuous
        showSkipButton
        callback={handleTourCallback}
        styles={{ options: { zIndex: 10000 } }}
      />

      {toast ? (
        <div className="banner ok" role="status">
          {toast}
        </div>
      ) : null}

      {selectedPlan ? (
        <p className="plan-chip">
          {t(lang, 'studio.selectedPlan')}{' '}
          <strong>
            {localize(selectedPlan.name, lang)} ({selectedPlan.priceLabel})
          </strong>
        </p>
      ) : null}

      {planInfo || review ? (
        <div className="panel pipeline-status" aria-live="polite">
          <p className="muted">
            {t(lang, 'studio.pipelineUpload')} ✓ →{' '}
            {parsed && (parsed.name || parsed.summary)
              ? `${t(lang, 'studio.pipelineReview')} ✓`
              : t(lang, 'studio.pipelineReview')}{' '}
            → {t(lang, 'studio.pipelineDownload')}
          </p>
          {planInfo ? (
            <p className="muted">
              {tFormat(lang, 'studio.planApplied', {
                plan: planInfo.label,
                edits: planInfo.editsRemaining,
              })}
            </p>
          ) : null}
          {planInfo && planInfo.capabilities ? (
            <p className="muted">
              {tFormat(lang, 'studio.planIncludes', {
                features: [
                  tFormat(lang, 'studio.featDownloads', {
                    n:
                      planInfo.capabilities.downloadsLimit === Infinity
                        ? t(lang, 'studio.unlimited')
                        : planInfo.capabilities.downloadsLimit,
                  }),
                  tFormat(lang, 'studio.featEdits', { n: planInfo.capabilities.editsLimit }),
                  ...(planInfo.capabilities.luxuryPdfs ? [t(lang, 'studio.featLuxury')] : []),
                  ...(planInfo.capabilities.careerGuides ? [t(lang, 'studio.featGuides')] : []),
                ].join(', '),
              })}
            </p>
          ) : null}
          {planInfo && planInfo.capabilities ? (
            <p className="muted">
              {tFormat(lang, 'studio.downloadsRemaining', {
                n:
                  planInfo.capabilities.downloadsRemaining === Infinity
                    ? t(lang, 'studio.unlimited')
                    : planInfo.capabilities.downloadsRemaining,
              })}
            </p>
          ) : null}
          {review ? (
            <p className="muted">
              {tFormat(lang, 'studio.sectionsFound', { found: review.found.length })}
            </p>
          ) : null}
          {review && review.missing && review.missing.length ? (
            <div className="banner warn" role="status">
              <strong>
                {tFormat(lang, 'studio.sectionsMissing', {
                  missing: review.missing.join(', '),
                })}
              </strong>{' '}
              {t(lang, 'studio.missingHint')}
            </div>
          ) : null}
          {warnings && warnings.length ? (
            <div role="status">
              {warnings.map((w, i) => (
                <p key={i} className="muted">
                  {w.includes('AI omitted') ? `${t(lang, 'studio.filledFromFile')} — ` : ''}
                  {w}
                </p>
              ))}
            </div>
          ) : null}
          {analysis ? (
            <div className="analysis" role="status">
              {(analysis.weaknesses || []).length ? (
                <div>
                  <strong>{t(lang, 'studio.analysis.weaknesses')}</strong>
                  <ul>
                    {(analysis.weaknesses || []).map((w: string, i: number) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {(analysis.atsTips || []).length ? (
                <div>
                  <strong>{t(lang, 'studio.analysis.atsTips')}</strong>
                  <ul>
                    {(analysis.atsTips || []).map((w: string, i: number) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {(analysis.grammarNotes || []).length ? (
                <div>
                  <strong>{t(lang, 'studio.analysis.grammarNotes')}</strong>
                  <ul>
                    {(analysis.grammarNotes || []).map((w: string, i: number) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {(analysis.achievementHighlights || []).length ? (
                <div>
                  <strong>{t(lang, 'studio.analysis.highlights')}</strong>
                  <ul>
                    {(analysis.achievementHighlights || []).map((w: string, i: number) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {!analysis.weaknesses?.length &&
              !analysis.atsTips?.length &&
              !analysis.grammarNotes?.length ? (
                <p className="muted">{t(lang, 'studio.analysis.empty')}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mode-tabs" role="tablist">
        <button type="button" data-active={mode === 'upload'} onClick={() => setMode('upload')}>
          {t(lang, 'studio.upload')}
        </button>
        <button type="button" data-active={mode === 'scratch'} onClick={() => setMode('scratch')}>
          {t(lang, 'studio.scratch')}
        </button>
      </div>

      {mode === 'upload' ? (
        <section className="panel">
          <label className="file-label">
            <input
              type="file"
              accept=".pdf,.doc,.docx,.txt,.rtf,.md"
              disabled={busy}
              onChange={onUpload}
            />
            {busy ? t(lang, 'studio.structuring') : t(lang, 'studio.chooseFile')}
          </label>
          {fileName ? <p className="muted">{fileName}</p> : null}
        </section>
      ) : (
        <section className="panel">
          <textarea
            rows={12}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={t(lang, 'studio.placeholder')}
          />
          <button type="button" className="primary" onClick={onParseScratch} disabled={busy}>
            {busy ? t(lang, 'studio.structuring') : t(lang, 'studio.structure')}
          </button>
        </section>
      )}

      {busy ? (
        <div className="panel parsing" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          <p>Our AI is reading your resume… this takes ~5 seconds.</p>
        </div>
      ) : null}

      {error ? (
        <div className="banner err" role="alert">
          <strong>{error}</strong>
          <button type="button" className="ghost" onClick={() => setError('')}>
            Try again
          </button>
        </div>
      ) : null}
      {message ? <p className="banner ok">{message}</p> : null}

      {parsed ? (
        <div id="studio-preview" className="panel parsed resume-preview">
          <h2>{t(lang, 'studio.previewTitle')}</h2>
          <div className="resume-preview__head">
            <strong>{parsed.name || '—'}</strong>
            <span className="muted">
              {[parsed.email, parsed.phone].filter(Boolean).join(' · ')}
            </span>
          </div>
          {parsed.summary ? <p>{parsed.summary}</p> : null}
          {Array.isArray(parsed.experience) && parsed.experience.length ? (
            <>
              <h3>{t(lang, 'studio.experience')}</h3>
              <ul>
                {parsed.experience.map((line: string, i: number) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </>
          ) : null}
          {Array.isArray(parsed.education) && parsed.education.length ? (
            <>
              <h3>{t(lang, 'studio.education')}</h3>
              <ul>
                {parsed.education.map((line: string, i: number) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </>
          ) : null}
          {Array.isArray(parsed.skills) && parsed.skills.length ? (
            <>
              <h3>{t(lang, 'studio.skills')}</h3>
              <p>{parsed.skills.join(', ')}</p>
            </>
          ) : null}
        </div>
      ) : null}

      {parsed ? (
        <div
          ref={draftRef}
          id="studio-editor"
          className={justParsed ? 'panel parsed highlight' : 'panel parsed'}
        >
          <h2>{t(lang, 'studio.parsed')}</h2>
          <div className="form-grid">
            <label>
              {t(lang, 'studio.name')}
              <input value={form.name} onChange={(e) => updateField('name', e.target.value)} />
            </label>
            <label>
              {t(lang, 'studio.email')}
              <input value={form.email} onChange={(e) => updateField('email', e.target.value)} />
            </label>
            <label>
              {t(lang, 'studio.phone')}
              <input value={form.phone} onChange={(e) => updateField('phone', e.target.value)} />
            </label>
            <label>
              {t(lang, 'studio.summary')}
              <textarea
                rows={3}
                value={form.summary}
                onChange={(e) => updateField('summary', e.target.value)}
              />
            </label>
            <label>
              {t(lang, 'studio.experience')}
              <textarea
                rows={4}
                value={form.experience}
                onChange={(e) => updateField('experience', e.target.value)}
                placeholder={t(lang, 'studio.experiencePlaceholder')}
              />
            </label>
            <label>
              {t(lang, 'studio.education')}
              <textarea
                rows={3}
                value={form.education}
                onChange={(e) => updateField('education', e.target.value)}
              />
            </label>
            <label>
              {t(lang, 'studio.skills')}
              <textarea
                rows={3}
                value={form.skills}
                onChange={(e) => updateField('skills', e.target.value)}
              />
            </label>
          </div>
          <div id="studio-actions" className="actions">
            <button
              type="button"
              className="primary"
              onClick={() => onGeneratePdf('clean')}
              disabled={busy}
            >
              {t(lang, 'studio.generateAtsPdf')}
            </button>
            {planInfo && planInfo.capabilities && planInfo.capabilities.luxuryPdfs ? (
              <button type="button" onClick={() => onGeneratePdf('luxury')} disabled={busy}>
                {t(lang, 'studio.generateLuxuryPdf')}
              </button>
            ) : null}
            <button type="button" className="ghost" onClick={onDownloadDraft}>
              {t(lang, 'studio.downloadDraft')}
            </button>
          </div>
          {syncStatus ? (
            <p className="muted small" role="status" aria-live="polite">
              {syncStatus === 'conflict'
                ? t(lang, 'studio.syncConflict')
                : syncStatus === 'queued'
                  ? t(lang, 'studio.syncQueued')
                  : syncStatus === 'syncing'
                    ? t(lang, 'studio.syncSyncing')
                    : t(lang, 'studio.syncSynced')}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

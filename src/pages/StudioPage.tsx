import React, { useMemo, useState } from 'react';
import { t } from '../lib/i18n.js';
import { useLangOptional } from '../i18n/LangContext';
import { saveResumeDraft, loadResumeDraft, downloadTextFile } from '../lib/userAccess.js';
import { readSelectedPlan, getPlanById, localize } from '../lib/plans.js';
import { recordClientServiceEvent } from '../lib/billingApi.js';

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
  const [mode, setMode] = useState('upload');
  const [fileName, setFileName] = useState('');
  const [rawText, setRawText] = useState('');
  const [parsed, setParsed] = useState(() => loadResumeDraft());
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const selectedPlan = useMemo(() => getPlanById(readSelectedPlan()), []);

  function applyParsed(p) {
    const draft = {
      source: 'upload_parsed',
      originalFile: fileName,
      name: p.name || '',
      email: p.email || '',
      phone: p.phone || '',
      summary: p.summary || '',
      experience: p.experience || [],
      education: p.education || [],
      skills: p.skills || [],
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
  }

  async function onUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const base64 = dataUrl.split(',')[1] || dataUrl;
      const res = await fetch('/api/resume/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ fileName: file.name, mimeType: file.type, data: base64 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Upload failed (${res.status})`);
        return;
      }
      applyParsed(data.parsed || {});
      setMessage(t(lang, 'studio.parsedOk'));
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
    // Keep the local scratch path: send raw text to the same AI structuring endpoint.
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
          setError(data.error || 'Structuring failed.');
          return;
        }
        applyParsed(data.parsed || {});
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
  }

  return (
    <div className="app-main page-content">
      <h1>{t(lang, 'studio.title')}</h1>
      <p className="lead">{t(lang, 'studio.lead')}</p>

      {selectedPlan ? (
        <p className="plan-chip">
          {t(lang, 'studio.selectedPlan')}{' '}
          <strong>
            {localize(selectedPlan.name, lang)} ({selectedPlan.priceLabel})
          </strong>
        </p>
      ) : (
        <p className="plan-chip warn">
          {t(lang, 'studio.noPlan')} <a href="/pricing">{t(lang, 'studio.choosePlan')}</a>
        </p>
      )}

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

      {error ? (
        <div className="banner err" role="alert">
          <strong>{error}</strong>
          <button type="button" className="ghost" onClick={() => setError('')}>
            {t(lang, 'studio.tryAgain')}
          </button>
        </div>
      ) : null}
      {message ? <p className="banner ok">{message}</p> : null}

      {parsed ? (
        <section className="panel parsed">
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
          <button type="button" className="primary" onClick={onDownloadDraft}>
            {t(lang, 'studio.downloadDraft')}
          </button>
        </section>
      ) : null}
    </div>
  );
}

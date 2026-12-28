import React, { useCallback, useMemo, useState } from 'react';
import { t, tFormat } from '../lib/i18n.js';
import { useLangOptional } from '../i18n/LangContext';

type ViewerProps = {
  open: boolean;
  draft: Record<string, any> | null;
  busy: boolean;
  error: string;
  onClose: () => void;
  onDownload: () => void;
  downloadBusy: boolean;
};

/**
 * ResumeViewer — formatted, zoomable, printable view of the customer's latest
 * saved resume. Viewing NEVER consumes a free edit.
 */
export default function ResumeViewer({
  open,
  draft,
  busy,
  error,
  onClose,
  onDownload,
  downloadBusy,
}: ViewerProps) {
  const { lang } = useLangOptional();
  const [zoom, setZoom] = useState(1);

  const lines = useCallback((v: unknown) => {
    if (Array.isArray(v)) return v.map((x) => String(x));
    const text = String(v || '')
      .split(/\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    return text;
  }, []);

  const resumeHtml = useMemo(() => {
    if (!draft) return '';
    const exp = lines(draft.experience)
      .map((l) => `<li>${escapeHtml(l)}</li>`)
      .join('');
    const edu = lines(draft.education)
      .map((l) => `<li>${escapeHtml(l)}</li>`)
      .join('');
    const skills = Array.isArray(draft.skills)
      ? escapeHtml(draft.skills.join(', '))
      : escapeHtml(String(draft.skills || ''));
    return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(draft.name || 'Resume')}</title>
<style>
body{font-family:Georgia,'Times New Roman',serif;color:#0a1f3d;max-width:800px;margin:32px auto;padding:0 24px;}
h1{font-size:26px;margin-bottom:4px;color:#0a1f3d;}
.contact{color:#555;margin-bottom:18px;font-size:13px;}
h2{font-size:15px;border-bottom:2px solid #c9a227;padding-bottom:4px;margin-top:20px;color:#0a1f3d;}
ul{margin:6px 0 0 18px;padding:0;}
li{margin-bottom:4px;font-size:13px;line-height:1.45;}
p{font-size:13px;line-height:1.5;}
</style></head><body>
<h1>${escapeHtml(draft.name || '')}</h1>
<div class="contact">${escapeHtml([draft.email, draft.phone].filter(Boolean).join(' · '))}</div>
${draft.summary ? `<h2>Summary</h2><p>${escapeHtml(draft.summary)}</p>` : ''}
${exp ? `<h2>Experience</h2><ul>${exp}</ul>` : ''}
${edu ? `<h2>Education</h2><ul>${edu}</ul>` : ''}
${skills ? `<h2>Skills</h2><p>${skills}</p>` : ''}
</body></html>`;
  }, [draft, lines]);

  if (!open) return null;

  function printResume() {
    const win = window.open('', '_blank', 'noopener');
    if (!win) return;
    win.document.write(resumeHtml);
    win.document.close();
    win.focus();
    win.print();
  }

  return (
    <div className="cancel-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="cancel-modal resume-viewer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="resume-viewer-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 860, width: '94vw', maxHeight: '92vh', overflow: 'auto' }}
      >
        <h2 id="resume-viewer-title">{t(lang, 'account.viewResume')}</h2>
        {busy ? (
          <p className="muted">{t(lang, 'payments.loading')}</p>
        ) : error ? (
          <p className="error-text">{error}</p>
        ) : draft && (draft.name || draft.summary) ? (
          <>
            <div
              className="viewer-toolbar"
              style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}
            >
              <button
                type="button"
                className="ghost"
                onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(2)))}
              >
                {t(lang, 'viewer.zoomOut')}
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))}
              >
                {t(lang, 'viewer.zoomIn')}
              </button>
              <button type="button" className="ghost" onClick={printResume}>
                {t(lang, 'viewer.print')}
              </button>
              <button
                type="button"
                className="primary"
                onClick={onDownload}
                disabled={downloadBusy}
              >
                {downloadBusy ? t(lang, 'studio.downloading') : t(lang, 'viewer.download')}
              </button>
            </div>
            <div
              className="viewer-page"
              style={{
                border: '1px solid var(--color-gold)',
                borderRadius: 8,
                padding: 24,
                background: '#fff',
                color: 'var(--color-navy)',
                transform: `scale(${zoom})`,
                transformOrigin: 'top left',
              }}
            >
              <h3 style={{ marginBottom: 2 }}>{String(draft.name || '')}</h3>
              <p className="muted" style={{ marginTop: 0 }}>
                {[draft.email, draft.phone].filter(Boolean).join(' · ')}
              </p>
              {draft.summary ? <p>{String(draft.summary)}</p> : null}
              {lines(draft.experience).length ? (
                <>
                  <h4 className="gold-rule">{t(lang, 'studio.experience')}</h4>
                  <ul>
                    {lines(draft.experience).map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              {lines(draft.education).length ? (
                <>
                  <h4 className="gold-rule">{t(lang, 'studio.education')}</h4>
                  <ul>
                    {lines(draft.education).map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              {draft.skills &&
              (Array.isArray(draft.skills) ? draft.skills.length : String(draft.skills)) ? (
                <>
                  <h4 className="gold-rule">{t(lang, 'studio.skills')}</h4>
                  <p>
                    {Array.isArray(draft.skills) ? draft.skills.join(', ') : String(draft.skills)}
                  </p>
                </>
              ) : null}
            </div>
          </>
        ) : (
          <p className="muted">{t(lang, 'viewer.empty')}</p>
        )}
        <div style={{ marginTop: 12 }}>
          <button type="button" className="btn-keep" onClick={onClose}>
            {t(lang, 'viewer.close')}
          </button>
        </div>
      </div>
    </div>
  );
}

function escapeHtml(s: unknown) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

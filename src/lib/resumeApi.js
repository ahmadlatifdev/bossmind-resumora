/**
 * Authenticated resume retrieval + PDF download helpers.
 * The resume is ALWAYS sourced from server-side storage (users/{uid}/resumeDrafts),
 * never from per-browser localStorage alone.
 */

const RESUME_BASES = ['/api', 'https://resumora.net/api'];

async function authHeaders() {
  try {
    const { auth } = await import('./firebase');
    const user = auth.currentUser;
    if (!user) return {};
    const token = await user.getIdToken();
    return { Authorization: `Bearer ${token}` };
  } catch {
    return {};
  }
}

/** GET /api/resume/draft → { ok, found, draft, savedAt, planId, editsUsed, lastEditAt } */
export async function getResumeDraft() {
  const headers = { ...(await authHeaders()) };
  let lastError = '';
  for (const base of RESUME_BASES) {
    try {
      const res = await fetch(`${base}/resume/draft`, { headers });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      lastError = data.error || `HTTP ${res.status}`;
    } catch (err) {
      lastError = err?.message || 'Network error';
    }
  }
  throw new Error(lastError || 'Resume API unavailable');
}

/** POST /api/resume/draft — secure sync/restore. Never consumes a free edit.
 *  Server guards: empty documents never overwrite; previous version backed up. */
export async function syncResumeDraft(draft) {
  const headers = {
    'Content-Type': 'application/json',
    ...(await authHeaders()),
  };
  let lastError = '';
  for (const base of RESUME_BASES) {
    try {
      const res = await fetch(`${base}/resume/draft`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ draft }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      lastError = data.error || `HTTP ${res.status}`;
    } catch (err) {
      lastError = err?.message || 'Network error';
    }
  }
  throw new Error(lastError || 'Resume sync failed');
}

/** POST /api/resume/pdf → returns the PDF as a Blob (downloads never consume an edit). */
export async function downloadResumePdf({ draft = null, template = 'clean', lang = 'en' } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(await authHeaders()),
  };
  let lastError = '';
  for (const base of RESUME_BASES) {
    try {
      const res = await fetch(`${base}/resume/pdf`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ draft, template, lang }),
      });
      if (res.ok) {
        const blob = await res.blob();
        const disposition = res.headers.get('Content-Disposition') || '';
        const match = disposition.match(/filename="?([^";]+)"?/);
        return { blob, filename: match ? match[1] : 'resumora-resume.pdf' };
      }
      const data = await res.json().catch(() => ({}));
      lastError = data.error || `HTTP ${res.status}`;
    } catch (err) {
      lastError = err?.message || 'Network error';
    }
  }
  throw new Error(lastError || 'PDF download failed');
}

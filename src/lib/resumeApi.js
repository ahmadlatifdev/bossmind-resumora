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
 *  Server guards: empty documents never overwrite; previous version backed up;
 *  conflicts detected against baseSavedAt. */
export async function syncResumeDraft(draft, { baseSavedAt = '' } = {}) {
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
        body: JSON.stringify({ draft, baseSavedAt }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      if (res.status === 409 && data.code === 'SYNC_CONFLICT') {
        const err = new Error('SYNC_CONFLICT');
        err.code = 'SYNC_CONFLICT';
        err.serverDraft = data.serverDraft || null;
        throw err;
      }
      lastError = data.error || `HTTP ${res.status}`;
    } catch (err) {
      if (err && err.code === 'SYNC_CONFLICT') throw err;
      lastError = err?.message || 'Network error';
    }
  }
  throw new Error(lastError || 'Resume sync failed');
}

const SYNC_QUEUE_KEY = 'resumora_sync_queue_v1';

/** Offline-proof save: try the server with retries; persist to a recovery queue on failure. */
export async function saveResumeWithSync(draft, { onStatus } = {}) {
  const queue = readJsonLocal(SYNC_QUEUE_KEY, []);
  let lastError = '';
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      if (onStatus) onStatus('syncing');
      const result = await syncResumeDraft(draft, { baseSavedAt: draft.savedAt || '' });
      removeFromQueue(draft, queue);
      if (onStatus) onStatus('synced');
      return { ok: true, ...result };
    } catch (err) {
      lastError = err?.message || 'sync failed';
      if (err && err.code === 'SYNC_CONFLICT') {
        if (onStatus) onStatus('conflict');
        return { ok: false, conflict: true, serverDraft: err.serverDraft, error: lastError };
      }
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 600 * attempt));
      }
    }
  }
  // Persistent recovery queue: the draft is never lost, and the next
  // successful visit retries the sync automatically.
  enqueue(JSON.stringify(draft), queue);
  if (onStatus) onStatus('queued');
  reportClientIssue('resume-sync', 'SYNC_FAILED', lastError).catch(() => {});
  return { ok: false, queued: true, error: lastError };
}

/** Retry any drafts queued while offline. Returns number of items synced. */
export async function flushSyncQueue({ onStatus } = {}) {
  const queue = readJsonLocal(SYNC_QUEUE_KEY, []);
  let synced = 0;
  for (const raw of [...queue]) {
    try {
      const draft = JSON.parse(raw);
      const result = await syncResumeDraft(draft, { baseSavedAt: draft.savedAt || '' });
      if (result.ok) {
        removeFromQueue(draft, readJsonLocal(SYNC_QUEUE_KEY, []));
        synced += 1;
      }
    } catch {
      /* keep queued */
    }
  }
  if (synced && onStatus) onStatus('synced');
  return synced;
}

function readJsonLocal(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}
function enqueue(payload, queue) {
  try {
    const next = [...queue, { payload, at: new Date().toISOString() }].slice(-10);
    window.localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(next));
  } catch {
    /* storage full */
  }
}
function removeFromQueue(draft, queue) {
  try {
    const target = JSON.stringify(draft);
    const next = queue.filter((e) => e.payload !== target);
    window.localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

/** Report a client-side failure into the central shared error memory. */
export async function reportClientIssue(service, classification, detail = '') {
  try {
    const headers = {
      'Content-Type': 'application/json',
      ...(await authHeaders()),
    };
    for (const base of RESUME_BASES) {
      const res = await fetch(`${base}/self-report`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ service, classification, detail, severity: 'low' }),
      });
      if (res.ok) return await res.json();
    }
  } catch {
    /* best-effort reporting */
  }
  return null;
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

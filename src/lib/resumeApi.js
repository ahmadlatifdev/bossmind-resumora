/**
 * Authenticated resume retrieval + PDF download helpers.
 * The resume is ALWAYS sourced from server-side storage (users/{uid}/resumeDrafts),
 * never from per-browser localStorage alone.
 */

const RESUME_BASES = ['/api', 'https://resumora.net/api'];
import { queueStorageKey, enqueueItem, removeItem, parseItems } from './syncQueue.mjs';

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

/** GET draft via the secure gateway (public parse service, auth-gated in-handler). */
export async function getResumeDraft() {
  const headers = {
    'Content-Type': 'application/json',
    ...(await authHeaders()),
  };
  let lastError = '';
  for (const base of RESUME_BASES) {
    try {
      const res = await fetch(`${base}/resume/parse`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode: 'draft_get' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      lastError = data.error || `HTTP ${res.status}`;
    } catch (err) {
      lastError = err?.message || 'Network error';
    }
  }
  throw new Error(lastError || 'Resume API unavailable');
}

/** Request a one-time server recovery grant bound to this document. */
export async function requestRecoveryGrant(draft, { acknowledgedOwnership = false } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(await authHeaders()),
  };
  let lastError = '';
  for (const base of RESUME_BASES) {
    try {
      const res = await fetch(`${base}/resume/parse`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode: 'draft_recovery_grant', draft, acknowledgedOwnership }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      lastError = data.error || `HTTP ${res.status}`;
    } catch (err) {
      lastError = err?.message || 'Network error';
    }
  }
  throw new Error(lastError || 'Recovery grant failed');
}

/** POST via the secure gateway (public parse service). Never consumes a free
 *  edit. Server guards: empty documents never overwrite; previous version
 *  backed up; MANDATORY version reference or grant; new modifications rejected. */
export async function syncResumeDraft(
  draft,
  { baseSavedAt = '', recovery = false, recoveryGrantId = '' } = {}
) {
  const headers = {
    'Content-Type': 'application/json',
    ...(await authHeaders()),
  };
  let lastError = '';
  for (const base of RESUME_BASES) {
    try {
      const res = await fetch(`${base}/resume/parse`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'draft_sync',
          draft,
          baseSavedAt,
          recovery,
          recoveryGrantId,
        }),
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

const SYNC_QUEUE_MAX = 10;

function readQueue(uid) {
  try {
    const raw = window.localStorage.getItem(queueStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function writeQueue(uid, list) {
  try {
    window.localStorage.setItem(queueStorageKey(uid), JSON.stringify(list));
  } catch {
    /* storage full */
  }
}

/** Offline-proof save: mandatory version reference, retries, per-user queue. */
export async function saveResumeWithSync(draft, { onStatus, uid = '' } = {}) {
  // MANDATORY version reference: when the client does not know the current
  // server version, fetch it first so the sync can never overwrite blindly.
  let baseSavedAt = draft.savedAt || '';
  if (!baseSavedAt) {
    try {
      const cur = await getResumeDraft();
      baseSavedAt = (cur && cur.savedAt) || '';
    } catch {
      baseSavedAt = '';
    }
  }
  let lastError = '';
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      if (onStatus) onStatus('syncing');
      const result = await syncResumeDraft(draft, { baseSavedAt });
      writeQueue(uid, removeItem(readQueue(uid), JSON.stringify(draft)));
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
  // Persistent per-user recovery queue: the draft is never lost, and the next
  // successful visit retries the sync automatically.
  writeQueue(uid, enqueueItem(readQueue(uid), JSON.stringify(draft), SYNC_QUEUE_MAX));
  if (onStatus) onStatus('queued');
  reportClientIssue('resume-sync', 'SYNC_FAILED', lastError).catch(() => {});
  return { ok: false, queued: true, error: lastError };
}

/** Retry drafts queued while offline (per authenticated user). */
export async function flushSyncQueue({ onStatus, uid = '' } = {}) {
  const queue = readQueue(uid);
  let synced = 0;
  for (const { raw, draft } of parseItems(queue)) {
    try {
      const result = await syncResumeDraft(draft, { baseSavedAt: draft.savedAt || '' });
      if (result.ok) {
        writeQueue(uid, removeItem(readQueue(uid), raw));
        synced += 1;
      }
    } catch {
      /* keep queued */
    }
  }
  if (synced && onStatus) onStatus('synced');
  return synced;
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

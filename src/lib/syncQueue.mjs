/**
 * Pure offline sync-queue helpers (no window/localStorage access).
 * Items are stored as PLAIN JSON STRINGS in a per-user array — serialization
 * and retrieval always match (regression: previous implementation stored
 * objects and parsed the whole item, so retries failed forever).
 */

export function queueStorageKey(uid) {
  return `resumora_sync_queue_v1:${uid || 'anon'}`;
}

/** Append a draft (already JSON-stringified) and keep the newest `max` items. */
export function enqueueItem(list, draftJson, max = 10) {
  if (typeof draftJson !== 'string' || !draftJson) return list;
  return [...list, draftJson].slice(-max);
}

/** Remove every queued item whose payload matches `draftJson`. */
export function removeItem(list, draftJson) {
  return list.filter((x) => x !== draftJson);
}

/** Parse queued strings back into draft objects, skipping corrupt entries. */
export function parseItems(list) {
  const out = [];
  for (const raw of list) {
    if (typeof raw !== 'string' || !raw) continue;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') out.push({ raw, draft: parsed });
    } catch {
      /* corrupt entry is skipped, not fatal */
    }
  }
  return out;
}

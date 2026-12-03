/**
 * Global feature flags — single source of truth in Firestore `settings/features`.
 * Read-only on the client; toggled by the admin (or Admin SDK).
 *
 *   settings/features → { videos_enabled: boolean }
 *
 * When `videos_enabled === false`, all video surfaces (nav, routes, signed URLs)
 * are shut down until the real videos are ready.
 */
import { useEffect, useState } from 'react';
import { db } from './firebase';
import { doc, getDoc } from 'firebase/firestore';

/** Resolve the video-library flag. Defaults to enabled when the doc is missing/unreadable. */
export async function isVideosEnabled() {
  try {
    const snap = await getDoc(doc(db, 'settings', 'features'));
    if (!snap.exists()) return true;
    return (snap.data() || {}).videos_enabled !== false;
  } catch {
    return true;
  }
}

/** React hook — returns null while loading, then true/false. */
export function useVideosEnabled() {
  const [enabled, setEnabled] = useState(null);
  useEffect(() => {
    let cancelled = false;
    isVideosEnabled().then((v) => {
      if (!cancelled) setEnabled(v);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return enabled;
}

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

/** Resolve the video-library flag. Videos are PAUSED: they are reserved for the
 * paused Enterprise plan and are OFF for Basic/Pro/Business. Defaults to
 * DISABLED unless an admin explicitly enables the flag. */
export async function isVideosEnabled() {
  try {
    const snap = await getDoc(doc(db, 'settings', 'features'));
    if (!snap.exists()) return false;
    return (snap.data() || {}).videos_enabled === true;
  } catch {
    return false;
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

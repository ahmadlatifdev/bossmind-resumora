/**
 * Attribution capture — persist UTM params + Google/Meta click IDs so checkout
 * and the revenue ledger can attribute spend to channel/campaign.
 * Reads once from the URL, stores in localStorage/sessionStorage; never PII.
 */

const KEY = 'resumora_attribution';

function readFromUrl() {
  if (typeof window === 'undefined') return {};
  try {
    const p = new URLSearchParams(window.location.search);
    const out = {};
    for (const k of [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_content',
      'utm_term',
      'gclid',
      'fbclid',
      'msclkid',
    ]) {
      const v = p.get(k);
      if (v) out[k] = String(v).slice(0, 120);
    }
    return out;
  } catch {
    return {};
  }
}

export function captureAttribution() {
  if (typeof window === 'undefined') return {};
  const fresh = readFromUrl();
  if (Object.keys(fresh).length === 0) return getAttribution();
  try {
    const merged = { ...getAttribution(), ...fresh };
    window.localStorage.setItem(KEY, JSON.stringify(merged));
    window.sessionStorage.setItem(KEY, JSON.stringify(merged));
  } catch {
    /* ignore storage failures */
  }
  return fresh;
}

export function getAttribution() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(KEY) || window.localStorage.getItem(KEY) || '{}';
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

/** URL-query fragment to append to checkout links so attribution survives redirects. */
export function attributionQuery() {
  const a = getAttribution();
  const p = new URLSearchParams();
  for (const k of Object.keys(a)) if (a[k]) p.set(k, a[k]);
  return p.toString();
}

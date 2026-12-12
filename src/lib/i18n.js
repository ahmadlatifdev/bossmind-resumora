import en from '../../locales/en.json';
import fr from '../../locales/fr.json';
import es from '../../locales/es.json';

const LANG_KEY = 'resumora_lang';
const SUPPORTED = Object.freeze(['en', 'fr', 'es']);
const DICTS = Object.freeze({ en, fr, es });

export function normalizeLang(lang) {
  const raw = String(lang || '')
    .toLowerCase()
    .slice(0, 2);
  return SUPPORTED.includes(raw) ? raw : 'en';
}

export function getLang() {
  try {
    // Path-based localization is authoritative (/fr/... → fr, /es/... → es), so the
    // localized entry pages (fr/pricing.html, es/pricing.html) render in their own
    // language regardless of browser locale or saved preference.
    const path = String(window.location.pathname || '').toLowerCase();
    if (path.startsWith('/fr')) return 'fr';
    if (path.startsWith('/es')) return 'es';
    const q = new URLSearchParams(window.location.search).get('lang');
    if (q && SUPPORTED.includes(q.toLowerCase())) return q.toLowerCase();
  } catch (_) {
    /* ignore */
  }
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (SUPPORTED.includes(saved)) return saved;
  } catch (_) {
    /* ignore */
  }
  const nav = (navigator.language || 'en').toLowerCase();
  if (nav.startsWith('fr')) return 'fr';
  if (nav.startsWith('es')) return 'es';
  return 'en';
}

export function setLang(lang) {
  const next = normalizeLang(lang);
  try {
    localStorage.setItem(LANG_KEY, next);
  } catch (_) {
    /* ignore */
  }
  try {
    document.documentElement.lang = next;
  } catch (_) {
    /* ignore */
  }
  return next;
}

export function t(lang, key) {
  const code = normalizeLang(lang);
  return DICTS[code]?.[key] || DICTS.en[key] || key;
}

/** Replace `{name}`-style placeholders in translated strings. */
export function tFormat(lang, key, vars = {}) {
  let out = t(lang, key);
  for (const [k, v] of Object.entries(vars)) {
    out = out.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v ?? ''));
  }
  return out;
}

export { SUPPORTED as LANGS };

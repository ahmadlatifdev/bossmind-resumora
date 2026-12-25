/**
 * Resumora Reels — single source of truth for the customer-facing reel list.
 *
 * Every reel maps to a VERIFIED published Facebook Reel (permalink). Embedded
 * playback uses a local MP4 when one exists; otherwise the visitor is pointed
 * to Facebook via the "Watch on Facebook" link.
 *
 * Each language version may also carry an `instagram` and/or `tiktok` URL once
 * the reel is published on those platforms. These are nullable — until a URL is
 * populated, the matching "Watch on Instagram / TikTok" button is hidden.
 *
 * Language coverage is per-reel: `tailor-resume` has en/fr/es, while the
 * earlier reels are English-only. The UI must show a clear message when the
 * selected language has no version (see ReelsPage).
 */

export const REEL_LANGS = Object.freeze(['en', 'fr', 'es']);

export const REEL_LANG_LABELS = Object.freeze({
  en: 'English',
  fr: 'Français',
  es: 'Español',
});

/** A reel topic with its localized title and the available language versions. */
// Live TikTok profile (verified). The per-reel `tiktok` field falls back to this
// profile URL until each reel's specific public video URL is confirmed, so the
// "Watch on TikTok" button never dead-ends.
export const TIKTOK_PROFILE_URL = 'https://www.tiktok.com/@resumora.com';

export const REELS = Object.freeze([
  {
    id: 'welcome-resumora',
    topic: 'welcome-resumora',
    title: {
      en: 'Welcome to Resumora',
      fr: 'Bienvenue chez Resumora',
      es: 'Bienvenido a Resumora',
    },
    versions: {
      en: {
        permalink: 'https://www.facebook.com/reel/1448885603614868',
        mp4: null,
        instagram: null,
        tiktok: null,
      },
    },
  },
  {
    id: 'duty-to-achievement',
    topic: 'duty-to-achievement',
    title: {
      en: 'From Duty to Achievement',
      fr: 'Du devoir à l’accomplissement',
      es: 'Del deber al logro',
    },
    versions: {
      en: {
        permalink: 'https://www.facebook.com/reel/1949972216364602',
        mp4: null,
        instagram: null,
        tiktok: null,
      },
    },
  },
  {
    id: 'tailor-resume',
    topic: 'tailor-resume',
    title: {
      en: 'Tailor your résumé to a job posting — without copying it',
      fr: 'Adaptez votre CV à une offre d’emploi — sans la copier',
      es: 'Adapta tu currículum a una oferta de empleo — sin copiarla',
    },
    transcript: {
      en: 'Does your resume look a little too much like the job posting? Recruiters notice that quickly. Here’s a better way. Let’s make it your own. A simple three-step way to tailor your resume without copying it. Step one: pick one requirement you genuinely meet. Don’t stretch. Step two: choose real evidence from your own experience. A number, a project, a result. Step three: rewrite one bullet in your own words. Show what you did, how you did it, and what changed. That’s how you turn a job description into your own story. Same job, your own words. You’ve got this. Ready to rewrite yours? Visit Resumora dot net.',
      fr: 'Votre CV ressemble-t-il un peu trop à l’offre d’emploi ? Les recruteurs le remarquent vite. Voici une meilleure façon de faire. Faisons-en le vôtre. Une méthode simple en trois étapes pour adapter votre CV sans le copier. Première étape : choisissez une exigence à laquelle vous répondez vraiment. Ne forcez pas. Deuxième étape : trouvez un exemple concret dans votre expérience. Un chiffre, un projet, un résultat. Troisième étape : reformulez un point avec vos propres mots. Montrez ce que vous avez fait, comment, et ce qui a changé. C’est ainsi que vous transformez une description de poste en votre propre histoire. Même poste, vos propres mots. Vous allez y arriver. Prêt à réécrire le vôtre ? Visitez Resumora point net.',
      es: '¿Tu currículum se parece demasiado a la oferta de empleo? Los reclutadores lo notan rápido. Aquí tienes una mejor forma de hacerlo. Hagámoslo tuyo. Un método sencillo de tres pasos para adaptar tu currículum sin copiarlo. Paso uno: elige un requisito que cumplas de verdad. No fuerces. Paso dos: busca una prueba real de tu experiencia. Un número, un proyecto, un resultado. Paso tres: reescribe un punto con tus propias palabras. Muestra qué hiciste, cómo y qué cambió. Así conviertes una descripción de puesto en tu propia historia. Mismo trabajo, tus propias palabras. Tú puedes. ¿Listo para reescribir el tuyo? Visita Resumora punto net.',
    },
    versions: {
      en: {
        permalink: 'https://www.facebook.com/reel/1098157976587427',
        mp4: '/reels/tailor-en.mp4',
        instagram: 'https://www.instagram.com/reel/DhF-m2jhy7k/',
        tiktok: TIKTOK_PROFILE_URL,
      },
      fr: {
        permalink: 'https://www.facebook.com/reel/29547388424915598',
        mp4: '/reels/tailor-fr.mp4',
        instagram: 'https://www.instagram.com/reel/DhGY7a0O6XM/',
        tiktok: TIKTOK_PROFILE_URL,
      },
      es: {
        permalink: 'https://www.facebook.com/reel/1135004305977175',
        mp4: '/reels/tailor-es.mp4',
        instagram: 'https://www.instagram.com/reel/DhGazyoqROC/',
        tiktok: TIKTOK_PROFILE_URL,
      },
    },
  },
]);

/** @returns {string[]} the language codes a reel is available in. */
export function availableLangs(reel) {
  return REEL_LANGS.filter((code) => reel.versions && reel.versions[code]);
}

/** Localized title with graceful English fallback. */
export function reelTitle(reel, lang) {
  return reel.title?.[lang] || reel.title?.en || reel.id;
}

/** @returns {{ permalink: string, mp4: string|null, instagram?: string|null, tiktok?: string|null } | null} version for lang, or null. */
export function reelVersion(reel, lang) {
  return (reel.versions && reel.versions[lang]) || null;
}

/**
 * The "Watch on Facebook" URL for a reel in the selected language; if that
 * language has no version, fall back to the first available version so the
 * visitor still reaches the reel.
 */
export function reelFacebookUrl(reel, lang) {
  const direct = reelVersion(reel, lang);
  if (direct) return direct.permalink;
  const first = availableLangs(reel)[0];
  return first ? reel.versions[first].permalink : null;
}

/**
 * The "Watch on Instagram" URL for a reel, or null when it has not yet been
 * published on Instagram. Falls back to the first available version.
 */
export function reelInstagramUrl(reel, lang) {
  const direct = reelVersion(reel, lang);
  if (direct && direct.instagram) return direct.instagram;
  const first = availableLangs(reel)[0];
  return first && reel.versions[first].instagram ? reel.versions[first].instagram : null;
}

/**
 * The "Watch on TikTok" URL for a reel, or null when it has not yet been
 * published on TikTok. Falls back to the first available version.
 */
export function reelTikTokUrl(reel, lang) {
  const direct = reelVersion(reel, lang);
  if (direct && direct.tiktok) return direct.tiktok;
  const first = availableLangs(reel)[0];
  return first && reel.versions[first].tiktok ? reel.versions[first].tiktok : null;
}

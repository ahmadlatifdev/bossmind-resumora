import { useState } from 'react';
import './ReelPlayerPage.css';

/**
 * Resumora "Tailor Your Résumé" Reel player — one entry, three localized
 * versions. Each button switches the actual video (voice + on-screen captions)
 * and the transcript. The `key` prop remounts the <video>, which stops the old
 * audio before the new track loads, keeping the visitor on the same page.
 */
type Lang = 'en' | 'fr' | 'es';

const TRACKS: Record<Lang, { src: string; label: string; title: string; transcript: string }> = {
  en: {
    src: '/reels/tailor-en.mp4',
    label: 'English',
    title: 'Tailor your résumé to a job posting — without copying it',
    transcript:
      'Does your resume look a little too much like the job posting? Recruiters notice that quickly. Here’s a better way. Let’s make it your own. A simple three-step way to tailor your resume without copying it. Step one: pick one requirement you genuinely meet. Don’t stretch. Step two: choose real evidence from your own experience. A number, a project, a result. Step three: rewrite one bullet in your own words. Show what you did, how you did it, and what changed. That’s how you turn a job description into your own story. Same job, your own words. You’ve got this. Ready to rewrite yours? Visit Resumora dot net.',
  },
  fr: {
    src: '/reels/tailor-fr.mp4',
    label: 'Français',
    title: 'Adaptez votre CV à une offre d’emploi — sans la copier',
    transcript:
      'Votre CV ressemble-t-il un peu trop à l’offre d’emploi ? Les recruteurs le remarquent vite. Voici une meilleure façon de faire. Faisons-en le vôtre. Une méthode simple en trois étapes pour adapter votre CV sans le copier. Première étape : choisissez une exigence à laquelle vous répondez vraiment. Ne forcez pas. Deuxième étape : trouvez un exemple concret dans votre expérience. Un chiffre, un projet, un résultat. Troisième étape : reformulez un point avec vos propres mots. Montrez ce que vous avez fait, comment, et ce qui a changé. C’est ainsi que vous transformez une description de poste en votre propre histoire. Même poste, vos propres mots. Vous allez y arriver. Prêt à réécrire le vôtre ? Visitez Resumora point net.',
  },
  es: {
    src: '/reels/tailor-es.mp4',
    label: 'Español',
    title: 'Adapta tu currículum a una oferta de empleo — sin copiarla',
    transcript:
      '¿Tu currículum se parece demasiado a la oferta de empleo? Los reclutadores lo notan rápido. Aquí tienes una mejor forma de hacerlo. Hagámoslo tuyo. Un método sencillo de tres pasos para adaptar tu currículum sin copiarlo. Paso uno: elige un requisito que cumplas de verdad. No fuerces. Paso dos: busca una prueba real de tu experiencia. Un número, un proyecto, un resultado. Paso tres: reescribe un punto con tus propias palabras. Muestra qué hiciste, cómo y qué cambió. Así conviertes una descripción de puesto en tu propia historia. Mismo trabajo, tus propias palabras. Tú puedes. ¿Listo para reescribir el tuyo? Visita Resumora punto net.',
  },
};

const ORDER: Lang[] = ['en', 'fr', 'es'];

export default function ReelPlayerPage() {
  const [lang, setLang] = useState<Lang>('en');
  const track = TRACKS[lang];

  return (
    <div className="reel-player" role="main">
      <h1 className="reel-player__title">{track.title}</h1>

      <video
        key={lang}
        className="reel-player__video"
        src={track.src}
        controls
        playsInline
        preload="metadata"
        poster="/resumora-logo.png"
        aria-label={track.title}
      />

      <div className="reel-player__lang" role="group" aria-label="Language">
        {ORDER.map((code) => (
          <button
            key={code}
            type="button"
            className={`reel-lang-btn${lang === code ? ' is-active' : ''}`}
            aria-pressed={lang === code}
            onClick={() => setLang(code)}
          >
            {TRACKS[code].label}
          </button>
        ))}
      </div>

      <p className="reel-player__cta">
        English · Français · Español → <a href="/pricing">https://resumora.net/pricing</a>
      </p>
    </div>
  );
}

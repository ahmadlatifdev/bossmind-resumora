import { useEffect, useMemo, useState } from 'react';
import { useLang } from '../i18n/LangContext';
import { getLang, normalizeLang, t, tFormat } from '../lib/i18n.js';
import {
  REELS,
  REEL_LANGS,
  REEL_LANG_LABELS,
  availableLangs,
  reelTitle,
  reelVersion,
  reelFacebookUrl,
  reelInstagramUrl,
  reelTikTokUrl,
} from '../lib/reels.js';
import './ReelPlayerPage.css';

/**
 * Resumora Reels — a customer-facing reel list with an EN/FR/ES language
 * switcher. Each reel maps to a verified published Facebook Reel; embedded
 * playback uses a local MP4 when one exists, and every reel links out to
 * "Watch on Facebook" so playback is never fully blocked.
 *
 * Defaults to the visitor's current Resumora site language (from the header
 * switcher / path), remembers their in-page choice via localStorage, and shows
 * a clear message when the selected language has no reel version.
 */
const REEL_LANG_KEY = 'resumora_reel_lang';

function readSavedReelLang(): string {
  try {
    const v = localStorage.getItem(REEL_LANG_KEY);
    if (v && REEL_LANGS.includes(v)) return v;
  } catch {
    /* ignore */
  }
  return '';
}

export default function ReelPlayerPage() {
  const { lang: siteLang } = useLang();

  const [lang, setLangState] = useState<string>(() => {
    const saved = readSavedReelLang();
    const base = saved || normalizeLang(siteLang || getLang()) || 'en';
    return REEL_LANGS.includes(base) ? base : 'en';
  });

  // Keep in sync if the visitor uses the global header switcher while here.
  useEffect(() => {
    const saved = readSavedReelLang();
    if (!saved) {
      const base = normalizeLang(siteLang || getLang()) || 'en';
      setLangState(REEL_LANGS.includes(base) ? base : 'en');
    }
  }, [siteLang]);

  const hasSelectionForEveryReel = useMemo(
    () => REELS.every((r) => availableLangs(r).includes(lang)),
    [lang]
  );

  function chooseLang(code: string) {
    const next = REEL_LANGS.includes(code) ? code : 'en';
    setLangState(next);
    try {
      localStorage.setItem(REEL_LANG_KEY, next);
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="reel-player" role="main">
      <h1 className="reel-player__title">{t(lang, 'reels.title')}</h1>

      {/* Language switcher — above the reel list */}
      <div className="reel-player__lang" role="group" aria-label={t(lang, 'reels.langAria')}>
        {REEL_LANGS.map((code) => (
          <button
            key={code}
            type="button"
            className={`reel-lang-btn${lang === code ? ' is-active' : ''}`}
            aria-pressed={lang === code}
            onClick={() => chooseLang(code)}
          >
            {REEL_LANG_LABELS[code]}
          </button>
        ))}
      </div>

      {!hasSelectionForEveryReel && (
        <p className="reel-player__note">{t(lang, 'reels.someUnavailable')}</p>
      )}

      <ul className="reel-list">
        {REELS.map((reel) => {
          const version = reelVersion(reel, lang);
          const langs = availableLangs(reel);
          const fbUrl = reelFacebookUrl(reel, lang);
          const igUrl = reelInstagramUrl(reel, lang);
          const ttUrl = reelTikTokUrl(reel, lang);
          const title = reelTitle(reel, lang);
          const transcript = reel.transcript?.[lang] || reel.transcript?.en || '';

          return (
            <li key={reel.id} className="reel-card" data-reel-id={reel.id}>
              <div className="reel-card__head">
                <h2 className="reel-card__title">{title}</h2>
                <span className="reel-card__langs">
                  {REEL_LANGS.map((code) => (
                    <span
                      key={code}
                      className={`reel-avail${langs.includes(code) ? ' is-avail' : ' is-missing'}`}
                    >
                      {REEL_LANG_LABELS[code]}
                    </span>
                  ))}
                </span>
              </div>

              {version && version.mp4 ? (
                <video
                  key={reel.id + ':' + lang}
                  className="reel-player__video"
                  src={version.mp4}
                  controls
                  playsInline
                  preload="metadata"
                  poster="/resumora-logo.png"
                  aria-label={title}
                />
              ) : (
                <div className="reel-card__unavailable" role="status">
                  {version ? (
                    <p className="reel-card__msg">{t(lang, 'reels.embeddedUnavailable')}</p>
                  ) : (
                    <>
                      <p className="reel-card__msg">
                        {tFormat(lang, 'reels.notAvailable', { lang: REEL_LANG_LABELS[lang] })}
                      </p>
                      <p className="reel-card__avail">
                        {t(lang, 'reels.availableIn')}{' '}
                        {langs.map((c) => REEL_LANG_LABELS[c]).join(', ')}
                      </p>
                    </>
                  )}
                </div>
              )}

              {transcript && (
                <details className="reel-card__transcript">
                  <summary>{t(lang, 'reels.transcriptToggle')}</summary>
                  <p>{transcript}</p>
                </details>
              )}

              <div className="reel-card__links">
                <a
                  className="reel-card__fb"
                  href={fbUrl || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t(lang, 'reels.watchOnFacebook')} ↗
                </a>
                {igUrl ? (
                  <a
                    className="reel-card__fb"
                    href={igUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t(lang, 'reels.watchOnInstagram')} ↗
                  </a>
                ) : null}
                {ttUrl ? (
                  <a
                    className="reel-card__fb"
                    href={ttUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t(lang, 'reels.watchOnTikTok')} ↗
                  </a>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <p className="reel-player__cta">
        English · Français · Español → <a href="/pricing">https://resumora.net/pricing</a>
      </p>
    </div>
  );
}

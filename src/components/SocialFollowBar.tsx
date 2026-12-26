/**
 * SocialFollowBar - centered brand-logo icon buttons for the homepage (icons only).
 * Active/reactive: hover scale + glow, focus-visible ring, active press, reduced-motion.
 * No heading and no visible text labels; each link keeps an accessible aria-label/title.
 */
import { SOCIAL_PROFILES, SOCIAL_ICON_PATHS } from '../lib/social.js';
import { t } from '../lib/i18n.js';
import './SocialFollowBar.css';

function httpHref(value: string | undefined): string | null {
  const raw = String(value || '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.href;
  } catch {
    return null;
  }
}

export default function SocialFollowBar({ lang = 'en' }: { lang?: string }) {
  const profiles = SOCIAL_PROFILES.map((p) => ({ ...p, href: httpHref(p.href) })).filter(
    (p): p is typeof p & { href: string } => Boolean(p.href)
  );
  if (profiles.length === 0) return null;

  return (
    <section
      className="social-follow-bar"
      aria-label={t(lang, 'footer.socialNav')}
      data-ssot="social-follow-bar"
    >
      <div className="social-follow-bar__list">
        {profiles.map((profile) => {
          const name = t(lang, profile.labelKey) || profile.label;
          return (
            <a
              key={profile.id}
              className="social-follow-bar__link"
              href={profile.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={name}
              title={name}
            >
              <svg
                viewBox="0 0 24 24"
                width="24"
                height="24"
                fill="currentColor"
                aria-hidden="true"
                focusable="false"
              >
                <path d={SOCIAL_ICON_PATHS[profile.id]} />
              </svg>
            </a>
          );
        })}
      </div>
    </section>
  );
}

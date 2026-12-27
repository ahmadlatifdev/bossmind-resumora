import { t } from '../lib/i18n.js';
import { SOCIAL_ICON_PATHS } from '../lib/social.js';

type SiteFooterProps = {
  lang?: string;
};

type SocialLink = {
  id: string;
  href: string;
  labelKey: string;
};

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

const SOCIAL_DEFS: SocialLink[] = [
  {
    id: 'facebook',
    href:
      import.meta.env.VITE_SOCIAL_FACEBOOK ||
      'https://www.facebook.com/people/Resumora/61581318818344/',
    labelKey: 'footer.social.facebook',
  },
  {
    id: 'instagram',
    href: import.meta.env.VITE_SOCIAL_INSTAGRAM || 'https://www.instagram.com/resumora_global/',
    labelKey: 'footer.social.instagram',
  },
  {
    id: 'tiktok',
    href: import.meta.env.VITE_SOCIAL_TIKTOK || 'https://www.tiktok.com/@resumora.com',
    labelKey: 'footer.social.tiktok',
  },
  { id: 'x', href: import.meta.env.VITE_SOCIAL_X, labelKey: 'footer.social.x' },
  { id: 'youtube', href: import.meta.env.VITE_SOCIAL_YOUTUBE, labelKey: 'footer.social.youtube' },
];

/**
 * Global footer — SSoT chrome. Must only be rendered from Layout.
 */
export default function SiteFooter({ lang = 'en' }: SiteFooterProps) {
  const year = new Date().getFullYear();
  const langPrefix = lang && lang !== 'en' ? `/${lang}` : '';
  const social = SOCIAL_DEFS.map((item) => ({ ...item, href: httpHref(item.href) })).filter(
    (item): item is SocialLink & { href: string } => Boolean(item.href)
  );

  return (
    <footer className="site-footer" data-ssot="site-footer" role="contentinfo">
      <div className="site-footer__inner">
        <a href="/" className="site-footer__brand" aria-label={t(lang, 'common.brand')}>
          {t(lang, 'common.brand')}
        </a>
        <nav className="site-footer__nav" aria-label={t(lang, 'footer.navAria')}>
          <a href={`${langPrefix}/pricing`}>{t(lang, 'nav.pricing')}</a>
          <a href={`${langPrefix}/studio`}>{t(lang, 'nav.studio')}</a>
          <a href={`${langPrefix}/blog`}>{t(lang, 'nav.blog')}</a>
          <a href={`${langPrefix}/about`}>{t(lang, 'nav.about')}</a>
          <a href={`${langPrefix}/faq`}>{t(lang, 'nav.faq')}</a>
          <a href={`${langPrefix}/contact`}>{t(lang, 'nav.contact')}</a>
          <a href={`${langPrefix}/account`}>{t(lang, 'nav.account')}</a>
          <a href={`${langPrefix}/privacy`}>{t(lang, 'footer.privacy')}</a>
          <a href={`${langPrefix}/terms`}>{t(lang, 'footer.terms')}</a>
          <a href={`${langPrefix}/cookie-policy`}>{t(lang, 'footer.cookiePolicy')}</a>
          <a href={`${langPrefix}/refund-policy`}>{t(lang, 'footer.refundPolicy')}</a>
        </nav>
        {social.length > 0 ? (
          <nav className="site-footer__social" aria-label={t(lang, 'footer.socialNav')}>
            {social.map((item) => (
              <a
                key={item.id}
                className="social-icon"
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t(lang, item.labelKey)}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d={SOCIAL_ICON_PATHS[item.id]} />
                </svg>
              </a>
            ))}
          </nav>
        ) : (
          <p className="site-footer__social-empty muted small">{t(lang, 'footer.socialEmpty')}</p>
        )}
        <p className="site-footer__copy">
          © {year} Resumora · {t(lang, 'nav.home')}
        </p>
      </div>
    </footer>
  );
}

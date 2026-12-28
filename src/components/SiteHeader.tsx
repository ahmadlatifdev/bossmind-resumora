import React, { useState } from 'react';
import LanguageSwitcher from './LanguageSwitcher';
import { t } from '../lib/i18n.js';
import { useAuth } from '../auth/AuthContext';

/**
 * Shared top header — SSoT chrome (single Resumora mark + nav + EN/FR/ES).
 * Brand mark: /resumora-logo.png only. Never third-party platform badges.
 * Render only from Layout — do not duplicate per page.
 */
export default function SiteHeader({
  lang,
  onLangChange,
  currentPath = '',
  showLang = true,
  extraLinks = null,
}) {
  const [open, setOpen] = useState(false);
  const { user, loading, signOut } = useAuth();
  const langPrefix = lang && lang !== 'en' ? `/${lang}` : '';
  // Authenticated navigation is simplified to Home · Dashboard · Language · Log Out.
  // Pricing, Reels and Studio remain public marketing surfaces for signed-out
  // visitors; their services stay fully accessible inside the dashboard.
  const publicOnlyLinks = [
    { href: `${langPrefix}/pricing`, key: 'nav.pricing', match: ['/pricing'] },
    { href: `${langPrefix}/reels`, key: 'nav.reels', match: ['/reels'] },
    { href: `${langPrefix}/studio`, key: 'nav.studio', match: ['/studio', '/resume-studio'] },
  ];
  const alwaysLinks = [{ href: `${langPrefix}/`, key: 'nav.home', match: ['/'] }];
  // Video Library temporarily disabled (global kill switch — videos not ready yet).
  const memberLinks = [];

  function isCurrent(match: string[]) {
    return match.some((m) => currentPath === m || (m !== '/' && currentPath.startsWith(m)));
  }

  async function handleSignOut() {
    await signOut();
    window.location.href = '/';
  }

  return (
    <header className="app-header site-header" role="banner" data-ssot="site-header">
      <a
        href="/"
        className="site-logo"
        aria-label={t(lang || 'en', 'common.brandHome')}
        title={t(lang || 'en', 'common.brand')}
      >
        <img
          className="site-logo__mark"
          src="/resumora-logo.png"
          alt=""
          width={56}
          height={56}
          decoding="async"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
        <span className="site-logo__text">{t(lang || 'en', 'common.brand')}</span>
      </a>

      <button
        type="button"
        className="nav-toggle"
        aria-expanded={open}
        aria-controls="site-primary-nav"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? t(lang || 'en', 'nav.close') : t(lang || 'en', 'nav.menu')}
      </button>

      <nav
        id="site-primary-nav"
        className={`header-actions main-nav-links${open ? ' is-open' : ''}`}
        aria-label={t(lang || 'en', 'nav.primaryAria')}
      >
        {alwaysLinks.map((link) => (
          <a
            key={link.href}
            href={link.href}
            aria-current={isCurrent(link.match) ? 'page' : undefined}
          >
            {t(lang || 'en', link.key)}
          </a>
        ))}

        {!loading && !user
          ? publicOnlyLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                aria-current={isCurrent(link.match) ? 'page' : undefined}
              >
                {t(lang || 'en', link.key)}
              </a>
            ))
          : null}

        {!loading && user ? (
          <>
            {memberLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                aria-current={isCurrent(link.match) ? 'page' : undefined}
              >
                {t(lang || 'en', link.key)}
              </a>
            ))}
            <a href="/account" className="nav-login nav-login--ghost">
              {t(lang || 'en', 'nav.dashboard')}
            </a>
            <button type="button" className="nav-logout" onClick={handleSignOut}>
              {t(lang || 'en', 'nav.logOut')}
            </button>
          </>
        ) : null}

        {!loading && !user ? (
          <>
            <a
              href="/login"
              className="nav-login nav-login--gold"
              style={{
                background: 'var(--color-gold)',
                color: '#0a1f3d',
                fontWeight: 800,
                border: '2px solid #b28a1c',
                borderRadius: 999,
              }}
            >
              {t(lang || 'en', 'nav.clientLogin')}
            </a>
          </>
        ) : null}

        {extraLinks}
      </nav>

      {showLang && lang && onLangChange ? (
        <div className="site-header__lang">
          <LanguageSwitcher lang={lang} onChange={onLangChange} />
        </div>
      ) : null}
    </header>
  );
}

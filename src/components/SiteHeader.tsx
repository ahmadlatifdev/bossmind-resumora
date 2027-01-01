import { useEffect, useRef, useState, type ReactNode } from 'react';
import LanguageSwitcher from './LanguageSwitcher';
import { t } from '../lib/i18n.js';
import { useAuth } from '../auth/AuthContext';
import { getPlanById, localize } from '../lib/plans.js';

const HEADER_COPY = {
  en: {
    planLabel: 'Plan',
    noPlan: 'No plan',
    active: 'Active',
    inactive: 'Inactive',
    profileMenu: 'Profile and account',
    signedInAs: 'Signed in as',
    logOut: 'Log Out',
    openProfile: 'Open profile menu',
    closeProfile: 'Close profile menu',
  },
  fr: {
    planLabel: 'Forfait',
    noPlan: 'Aucun forfait',
    active: 'Actif',
    inactive: 'Inactif',
    profileMenu: 'Profil et compte',
    signedInAs: 'Connecté en tant que',
    logOut: 'Se déconnecter',
    openProfile: 'Ouvrir le menu du profil',
    closeProfile: 'Fermer le menu du profil',
  },
  es: {
    planLabel: 'Plan',
    noPlan: 'Sin plan',
    active: 'Activo',
    inactive: 'Inactivo',
    profileMenu: 'Perfil y cuenta',
    signedInAs: 'Sesión iniciada como',
    logOut: 'Cerrar sesión',
    openProfile: 'Abrir menú de perfil',
    closeProfile: 'Cerrar menú de perfil',
  },
};

/**
 * Shared top header — SSoT chrome (single Resumora mark + nav + EN/FR/ES).
 * Brand mark: /resumora-logo.png only. Never third-party platform badges.
 * Render only from Layout — do not duplicate per page.
 *
 * Signed-in chrome is intentionally minimal: brand, language switcher, a
 * display-only plan pill, and the profile/logout menu. Workspace navigation
 * lives in ClientSidebar so there is only one navigation model.
 */
type SiteHeaderProps = {
  lang?: string;
  onLangChange?: (nextLang: string) => void;
  currentPath?: string;
  showLang?: boolean;
  extraLinks?: ReactNode;
};

export default function SiteHeader({
  lang,
  onLangChange,
  currentPath = '',
  showLang = true,
  extraLinks = null,
}: SiteHeaderProps) {
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const { user, loading, signOut, subscriptionActive, planId } = useAuth();
  const langKey: 'en' | 'fr' | 'es' = lang === 'fr' || lang === 'es' ? lang : 'en';
  const C = HEADER_COPY[langKey];
  const langPrefix = lang && lang !== 'en' ? `/${lang}` : '';
  const isAuthed = !loading && !!user;

  // Pricing, Reels and Studio remain public marketing surfaces for signed-out
  // visitors; their services stay fully accessible inside the dashboard.
  const publicOnlyLinks = [
    { href: `${langPrefix}/pricing`, key: 'nav.pricing', match: ['/pricing'] },
    { href: `${langPrefix}/reels`, key: 'nav.reels', match: ['/reels'] },
    { href: `${langPrefix}/studio`, key: 'nav.studio', match: ['/studio', '/resume-studio'] },
  ];
  const alwaysLinks = [{ href: `${langPrefix}/`, key: 'nav.home', match: ['/'] }];

  const plan = isAuthed && planId ? getPlanById(planId) : null;
  const planName = plan ? localize(plan.name, langKey) : C.noPlan;
  const planState = subscriptionActive ? C.active : C.inactive;
  const rawDisplayName =
    String(user?.displayName || '').trim() || String(user?.email || '').split('@')[0] || '';
  const displayName = rawDisplayName || user?.email || '';
  const initial = displayName ? displayName.slice(0, 1).toUpperCase() : 'U';

  function isCurrent(match: string[]) {
    return match.some((m) => currentPath === m || (m !== '/' && currentPath.startsWith(m)));
  }

  useEffect(() => {
    if (!profileOpen) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (!profileRef.current) return;
      if (!profileRef.current.contains(event.target as Node)) setProfileOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [profileOpen]);

  useEffect(() => {
    if (!isAuthed) setProfileOpen(false);
    setOpen(false);
  }, [isAuthed]);

  async function handleSignOut() {
    setProfileOpen(false);
    await signOut();
    window.location.href = '/';
  }

  return (
    <header
      className={`app-header site-header${isAuthed ? ' site-header--auth' : ''}`}
      role="banner"
      data-ssot="site-header"
    >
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

      {isAuthed ? (
        <div className="site-header__auth-tools">
          {showLang && lang && onLangChange ? (
            <div className="site-header__lang">
              <LanguageSwitcher lang={lang} onChange={onLangChange} />
            </div>
          ) : null}

          <span
            className="site-plan-pill"
            data-active={subscriptionActive ? 'true' : 'false'}
            title={`${C.planLabel}: ${planName} (${planState})`}
          >
            <span className="site-plan-pill__dot" aria-hidden="true" />
            <span className="site-plan-pill__name">{planName}</span>
            <span className="site-plan-pill__state">{planState}</span>
          </span>

          <div className="account-menu site-profile" ref={profileRef}>
            <button
              type="button"
              className="account-menu__trigger site-profile__trigger"
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              aria-controls="site-profile-menu"
              aria-label={profileOpen ? C.closeProfile : C.openProfile}
              onClick={() => setProfileOpen((value) => !value)}
            >
              <span className="site-profile__avatar" aria-hidden="true">
                {initial}
              </span>
              <span className="site-profile__name">{displayName}</span>
              <span className="account-menu__caret" aria-hidden="true">
                ▾
              </span>
            </button>

            {profileOpen ? (
              <div
                id="site-profile-menu"
                className="account-menu__dropdown site-profile-menu"
                role="menu"
                aria-label={C.profileMenu}
              >
                <div className="site-profile-menu__identity">
                  <span>{C.signedInAs}</span>
                  <strong>{displayName || user?.email}</strong>
                  {user?.email && displayName !== user.email ? <small>{user.email}</small> : null}
                </div>
                <button type="button" role="menuitem" onClick={handleSignOut}>
                  {C.logOut}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <>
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

            {!loading && !user ? (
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
            ) : null}

            {extraLinks}
          </nav>

          {showLang && lang && onLangChange ? (
            <div className="site-header__lang">
              <LanguageSwitcher lang={lang} onChange={onLangChange} />
            </div>
          ) : null}
        </>
      )}
    </header>
  );
}

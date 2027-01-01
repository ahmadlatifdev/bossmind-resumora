import { useEffect, useRef, type ReactNode } from 'react';
import './client-sidebar.css';

export type ClientView =
  'dashboard' | 'resume' | 'job' | 'career' | 'account' | 'billing' | 'support';

type SidebarCopy = {
  brandSub: string;
  navAria: string;
  menu: string;
  closeMenu: string;
  collapse: string;
  expand: string;
  items: Record<ClientView, string>;
};

const COPY: Record<'en' | 'fr' | 'es', SidebarCopy> = {
  en: {
    brandSub: 'Client Suite',
    navAria: 'Client dashboard navigation',
    menu: 'Menu',
    closeMenu: 'Close menu',
    collapse: 'Collapse menu',
    expand: 'Expand menu',
    items: {
      dashboard: 'Dashboard',
      resume: 'My Resume',
      job: 'Job Application Assistant',
      career: 'Career Coach',
      account: 'My Account',
      billing: 'Billing & Receipts',
      support: 'Support',
    },
  },
  fr: {
    brandSub: 'Espace client',
    navAria: 'Navigation du tableau de bord client',
    menu: 'Menu',
    closeMenu: 'Fermer le menu',
    collapse: 'Réduire le menu',
    expand: 'Développer le menu',
    items: {
      dashboard: 'Tableau de bord',
      resume: 'Mon CV',
      job: 'Assistant de candidature',
      career: 'Coach de carrière',
      account: 'Mon compte',
      billing: 'Facturation et reçus',
      support: 'Assistance',
    },
  },
  es: {
    brandSub: 'Suite de cliente',
    navAria: 'Navegación del panel de cliente',
    menu: 'Menú',
    closeMenu: 'Cerrar menú',
    collapse: 'Contraer menú',
    expand: 'Expandir menú',
    items: {
      dashboard: 'Panel',
      resume: 'Mi currículum',
      job: 'Asistente de solicitudes',
      career: 'Orientación profesional',
      account: 'Mi cuenta',
      billing: 'Facturación y recibos',
      support: 'Soporte',
    },
  },
};

const ICONS: Record<ClientView, ReactNode> = {
  dashboard: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.6" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6" />
    </svg>
  ),
  resume: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h6" />
    </svg>
  ),
  job: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
      <path d="M3 12h18" />
    </svg>
  ),
  career: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M15.5 8.5l-2.1 5.2-5 1.9 2.1-5.2 5-1.9z" />
    </svg>
  ),
  account: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-3.9 3.6-6 8-6s8 2.1 8 6" />
    </svg>
  ),
  billing: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 2h14v20l-3.5-2-3.5 2-3.5-2L5 22z" />
      <path d="M9 7h6M9 11h6M9 15h3" />
    </svg>
  ),
  support: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12a8 8 0 0 1 16 0" />
      <path d="M4 12v4a2 2 0 0 0 2 2h1v-6H6a2 2 0 0 0-2 2z" />
      <path d="M20 12v4a2 2 0 0 1-2 2h-1v-6h1a2 2 0 0 1 2 2z" />
      <path d="M17 18c0 1.7-1.8 3-4 3" />
    </svg>
  ),
};

const ITEMS: ClientView[] = [
  'dashboard',
  'resume',
  'job',
  'career',
  'account',
  'billing',
  'support',
];

type ClientSidebarProps = {
  lang: string;
  activeView: ClientView;
  collapsed: boolean;
  onToggleCollapse: () => void;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onNavigate: (view: ClientView) => void;
};

export default function ClientSidebar({
  lang,
  activeView,
  collapsed,
  onToggleCollapse,
  open,
  onOpen,
  onClose,
  onNavigate,
}: ClientSidebarProps) {
  const L = COPY[lang === 'fr' || lang === 'es' ? lang : 'en'];
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const getFocusable = () => {
      const root = sidebarRef.current;
      if (!root) return [] as HTMLElement[];
      return Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        menuBtnRef.current?.focus();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && !!sidebarRef.current?.contains(active);
      if (event.shiftKey) {
        if (!inside || active === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    const timer = window.setTimeout(() => closeBtnRef.current?.focus(), 80);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
    };
  }, [open, onClose]);

  return (
    <>
      <div className="rm-mobile-bar">
        <button
          type="button"
          className="rm-mobile-menu"
          onClick={onOpen}
          aria-expanded={open}
          aria-controls="rm-sidebar"
          aria-label={L.menu}
          ref={menuBtnRef}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          <span>{L.menu}</span>
        </button>
        <span className="rm-mobile-bar__brand" aria-hidden="true">
          RESUMORA
        </span>
      </div>

      <button
        type="button"
        className={`rm-sidebar-backdrop${open ? ' is-open' : ''}`}
        onClick={onClose}
        tabIndex={-1}
        aria-label={L.closeMenu}
      />

      <aside
        id="rm-sidebar"
        className={`rm-sidebar${open ? ' is-open' : ''}`}
        aria-label={L.navAria}
        role={open ? 'dialog' : undefined}
        aria-modal={open ? 'true' : undefined}
        ref={sidebarRef}
      >
        <div className="rm-sidebar__head">
          <a
            href="/account"
            className="rm-sidebar__brand"
            onClick={(event) => {
              event.preventDefault();
              onNavigate('dashboard');
              onClose();
            }}
            aria-label={`RESUMORA — ${L.items.dashboard}`}
          >
            <span className="rm-sidebar__emblem" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M3 8l4.4 4L12 5l4.6 7L21 8l-1.7 10H4.7L3 8z" />
              </svg>
            </span>
            <span className="rm-sidebar__brandtext">
              <strong>RESUMORA</strong>
              <small>{L.brandSub}</small>
            </span>
          </a>
          <button
            type="button"
            className="rm-sidebar__close"
            onClick={onClose}
            aria-label={L.closeMenu}
            ref={closeBtnRef}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <nav className="rm-sidebar__nav" aria-label={L.navAria}>
          {ITEMS.map((key) => {
            const label = L.items[key];
            const isActive = activeView === key;
            return (
              <button
                key={key}
                type="button"
                className="rm-sidebar__item"
                data-view={key}
                aria-current={isActive ? 'page' : undefined}
                title={collapsed ? label : undefined}
                onClick={() => {
                  if (key === 'support') {
                    window.dispatchEvent(new Event('resumora:open-support'));
                    onClose();
                    return;
                  }
                  onNavigate(key);
                  onClose();
                }}
              >
                <span className="rm-sidebar__icon">{ICONS[key]}</span>
                <span className="rm-sidebar__label">{label}</span>
                {isActive ? <span className="rm-sidebar__dot" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </nav>

        <div className="rm-sidebar__foot">
          <button
            type="button"
            className="rm-sidebar__collapse"
            onClick={onToggleCollapse}
            aria-label={collapsed ? L.expand : L.collapse}
            aria-expanded={!collapsed}
            title={collapsed ? L.expand : L.collapse}
          >
            <span className="rm-sidebar__icon rm-sidebar__chevron" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </span>
            <span className="rm-sidebar__label">{collapsed ? L.expand : L.collapse}</span>
          </button>
        </div>
      </aside>
    </>
  );
}

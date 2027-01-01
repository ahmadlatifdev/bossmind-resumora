import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useLangOptional } from '../i18n/LangContext';
import { t, tFormat } from '../lib/i18n.js';
import { resolveLocalFaqReply, resolveSupportEmail, SUPPORT_EMAIL } from '../lib/chatFaq.js';
import './ClientChat.css';

type ChatLine = { role: 'user' | 'support'; text: string };

const CHAT_ENDPOINTS = ['/api/chat/message', '/api/chat/send'] as const;

const QUICK = [
  { intent: 'payment', key: 'chat.quick.payments' },
  { intent: 'resume', key: 'chat.quick.studio' },
  { intent: 'technical', key: 'chat.quick.interview' },
  { intent: 'human', key: 'chat.quick.human' },
] as const;

const SUPPORT_COPY = {
  en: {
    eyebrow: 'Concierge',
    trigger: 'Support',
    triggerAria: 'Open support and help',
    triggerAriaClose: 'Close support and help',
    panelTitle: 'Support & Help',
    panelSubtitle: 'Quick answers, account help and direct support.',
    guestHelp: 'Sign in to open your support workspace, or email our team anytime.',
    memberHelp: 'How can we help with your resume, plan or account today?',
    openSupport: 'Open Support Workspace',
    faq: 'Help Center & FAQ',
    signIn: 'Sign in',
  },
  fr: {
    eyebrow: 'Conciergerie',
    trigger: 'Aide',
    triggerAria: "Ouvrir l'aide et le support",
    triggerAriaClose: "Fermer l'aide et le support",
    panelTitle: 'Aide et support',
    panelSubtitle: 'Réponses rapides, aide au compte et support direct.',
    guestHelp: 'Connectez-vous pour ouvrir votre espace assistance, ou écrivez-nous à tout moment.',
    memberHelp:
      "Comment pouvons-nous vous aider pour votre CV, votre forfait ou votre compte aujourd'hui ?",
    openSupport: "Ouvrir l'espace assistance",
    faq: 'Centre d’aide et FAQ',
    signIn: 'Se connecter',
  },
  es: {
    eyebrow: 'Conserjería',
    trigger: 'Soporte',
    triggerAria: 'Abrir soporte y ayuda',
    triggerAriaClose: 'Cerrar soporte y ayuda',
    panelTitle: 'Soporte y ayuda',
    panelSubtitle: 'Respuestas rápidas, ayuda con la cuenta y soporte directo.',
    guestHelp: 'Inicie sesión para abrir su espacio de soporte o escríbanos en cualquier momento.',
    memberHelp: '¿Cómo podemos ayudarle hoy con su currículum, plan o cuenta?',
    openSupport: 'Abrir espacio de soporte',
    faq: 'Centro de ayuda y preguntas frecuentes',
    signIn: 'Iniciar sesión',
  },
};

function isJsonContentType(value: string | null) {
  return String(value || '')
    .toLowerCase()
    .includes('application/json');
}

/**
 * Unified Support / Help trigger. This is the single floating helper for the
 * whole app: it replaces the old paid-only "Client Chat" FAB and the separate
 * "?" harness bubble so there are never two overlapping bottom-right triggers.
 */
export default function ClientChat() {
  const { lang } = useLangOptional();
  const { user, loading, planId } = useAuth();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [showEmailCallback, setShowEmailCallback] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const langKey = lang === 'fr' || lang === 'es' ? lang : 'en';
  const C = SUPPORT_COPY[langKey];
  const langPrefix = langKey === 'en' ? '' : `/${langKey}`;
  const isAdminPath =
    typeof window !== 'undefined' && String(window.location.pathname || '').startsWith('/admin');
  const isClientDashboard =
    typeof window !== 'undefined' &&
    /^\/(?:(?:fr|es)\/)?account\/?$/i.test(
      String(window.location.pathname || '/').split(/[?#]/)[0] || '/'
    );

  const userEmail = user?.email || 'guest';

  function supportMailto() {
    const email = resolveSupportEmail(planId, lang, SUPPORT_EMAIL);
    const subject = encodeURIComponent(`Support Request - ${userEmail}`);
    const body = encodeURIComponent(tFormat(lang, 'chat.emailBodyTemplate', { email: userEmail }));
    return `mailto:${email}?subject=${subject}&body=${body}`;
  }

  function closePanel() {
    setOpen(false);
    setDraft('');
    setSending(false);
    setShowEmailCallback(false);
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  }

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePanel();
    };
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current) return;
      if (!rootRef.current.contains(event.target as Node)) closePanel();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointerDown);
    const timer = window.setTimeout(() => closeBtnRef.current?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointerDown);
      window.clearTimeout(timer);
    };
    // closePanel only touches stable state setters and refs.
  }, [open]);

  useEffect(() => {
    if (!user) {
      setOpen(false);
      setDraft('');
      setLines([]);
      setShowEmailCallback(false);
    }
  }, [user]);

  // Sidebar Support opens this unified panel without a floating trigger.
  useEffect(() => {
    const onOpenSupport = () => setOpen(true);
    window.addEventListener('resumora:open-support', onOpenSupport);
    return () => window.removeEventListener('resumora:open-support', onOpenSupport);
  }, []);

  if (loading || isAdminPath) return null;

  function localReply(text: string, intentHint?: string) {
    return resolveLocalFaqReply({ message: text, lang, intentHint, planId, t });
  }

  async function postMessage(text: string, intentHint?: string) {
    if (!user) return { ...localReply(text, intentHint), escalate: true };
    let token = '';
    try {
      token = await user.getIdToken();
    } catch {
      return localReply(text, intentHint);
    }

    const payload = JSON.stringify({
      message: text,
      lang,
      intent: intentHint || '',
      planId: planId || '',
    });

    for (const path of CHAT_ENDPOINTS) {
      try {
        const res = await fetch(path, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: payload,
        });
        const contentType = res.headers.get('content-type');
        const raw = await res.text();

        // Hosting mis-route: SPA HTML with 200 instead of the Cloud Function.
        if (!isJsonContentType(contentType) || raw.trimStart().startsWith('<!DOCTYPE')) {
          continue;
        }

        let data: Record<string, unknown> = {};
        try {
          data = JSON.parse(raw);
        } catch {
          continue;
        }

        if (res.status === 401 || res.status === 403) {
          return {
            ...localReply(text, intentHint),
            escalate: true,
            reply: t(lang, 'chat.sendUnauthorized'),
          };
        }

        if (!res.ok) {
          continue;
        }

        return {
          reply: String(data.reply || t(lang, 'chat.faq.fallback')),
          escalate: Boolean(data.escalate) || data.intent === 'human' || data.intent === 'fallback',
          intent: String(data.intent || 'fallback'),
          source: 'api',
        };
      } catch {
        /* try next endpoint */
      }
    }

    // Permanent resilience: FAQ still answers when Cloud Function rewrite is missing.
    return localReply(text, intentHint);
  }

  async function submitText(text: string, intentHint?: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setShowEmailCallback(false);
    setLines((prev) => [...prev, { role: 'user', text: trimmed }]);
    setDraft('');
    try {
      const result = await postMessage(trimmed, intentHint);
      setLines((prev) => [...prev, { role: 'support', text: result.reply }]);
      if (result.escalate || intentHint === 'human') {
        setShowEmailCallback(true);
      }
    } catch {
      const fallback = localReply(trimmed, intentHint);
      setLines((prev) => [...prev, { role: 'support', text: fallback.reply }]);
      setShowEmailCallback(true);
    } finally {
      setSending(false);
    }
  }

  async function onSend(e: FormEvent) {
    e.preventDefault();
    await submitText(draft);
  }

  return (
    <div className="client-chat" data-ssot="support-help" ref={rootRef}>
      {open ? (
        <section
          id="client-support-panel"
          className="client-chat__panel"
          role="dialog"
          aria-labelledby="client-chat-title"
        >
          <header className="client-chat__header">
            <div className="client-chat__heading">
              <span className="client-chat__eyebrow">{C.eyebrow}</span>
              <h2 id="client-chat-title">{C.panelTitle}</h2>
              <p>{user ? C.memberHelp : C.guestHelp}</p>
            </div>
            <button
              type="button"
              className="client-chat__close"
              onClick={closePanel}
              aria-label={t(lang, 'chat.close')}
              ref={closeBtnRef}
            >
              ×
            </button>
          </header>

          <div className="client-chat__links">
            {user ? (
              <a className="client-chat__history" href="/account?view=support">
                {C.openSupport}
              </a>
            ) : (
              <a className="client-chat__history" href="/login">
                {C.signIn}
              </a>
            )}
            <a className="client-chat__contact" href={`${langPrefix}/faq`}>
              {C.faq}
            </a>
            <a className="client-chat__contact" href={supportMailto()}>
              {t(lang, 'chat.contactSupport')}
            </a>
          </div>

          {user ? (
            <>
              <p className="client-chat__welcome">{t(lang, 'chat.welcome')}</p>
              <div
                className="client-chat__quick"
                role="group"
                aria-label={t(lang, 'chat.quickAria')}
              >
                {QUICK.map((q) => (
                  <button
                    key={q.intent}
                    type="button"
                    className="client-chat__chip"
                    disabled={sending}
                    onClick={() => void submitText(t(lang, q.key), q.intent)}
                  >
                    {t(lang, q.key)}
                  </button>
                ))}
              </div>
              <div className="client-chat__thread" aria-live="polite">
                {lines.map((line, i) => (
                  <p
                    key={`${line.role}-${i}`}
                    className={
                      line.role === 'user'
                        ? 'client-chat__bubble client-chat__bubble--user'
                        : 'client-chat__bubble'
                    }
                  >
                    {line.text}
                  </p>
                ))}
                {sending ? (
                  <p className="client-chat__typing" role="status">
                    <span className="client-chat__dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    {t(lang, 'chat.typing')}
                  </p>
                ) : null}
              </div>
              {showEmailCallback ? (
                <div
                  className="client-chat__escalate"
                  role="region"
                  aria-label={t(lang, 'chat.emailSupport')}
                >
                  <a className="client-chat__email-btn" href={supportMailto()}>
                    {t(lang, 'chat.emailSupport')}
                  </a>
                  <p className="client-chat__sla">{t(lang, 'chat.responseSla')}</p>
                </div>
              ) : null}
              <form className="client-chat__form" onSubmit={onSend}>
                <label className="sr-only" htmlFor="client-chat-input">
                  {t(lang, 'chat.placeholder')}
                </label>
                <textarea
                  id="client-chat-input"
                  rows={2}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={t(lang, 'chat.placeholder')}
                  disabled={sending}
                />
                <button type="submit" className="primary" disabled={sending || !draft.trim()}>
                  {sending ? t(lang, 'chat.sending') : t(lang, 'chat.send')}
                </button>
              </form>
            </>
          ) : (
            <div className="client-chat__escalate">
              <a className="client-chat__email-btn" href={supportMailto()}>
                {t(lang, 'chat.emailSupport')}
              </a>
              <p className="client-chat__sla">{t(lang, 'chat.responseSla')}</p>
            </div>
          )}
        </section>
      ) : null}

      {isClientDashboard ? null : (
        <button
          type="button"
          className="client-chat__fab"
          onClick={() => (open ? closePanel() : setOpen(true))}
          aria-label={open ? C.triggerAriaClose : C.triggerAria}
          aria-expanded={open}
          aria-controls="client-support-panel"
          title={C.triggerAria}
          ref={triggerRef}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 5.5h16v10.5H9l-5 4V5.5z" />
            <path d="M8 10h8M8 13h5" />
          </svg>
          <span className="client-chat__fab-label">{C.trigger}</span>
        </button>
      )}
    </div>
  );
}

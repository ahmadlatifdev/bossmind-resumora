import React, { useEffect, useMemo, useState } from 'react';
import { Elements } from '@stripe/react-stripe-js';
import { getStripe, startStripeCheckoutForPlan } from '../lib/stripeCheckout.js';
import {
  SERVICE_PLANS,
  subscribePlans,
  localize,
  rememberSelectedPlan,
  getPlanById,
  readSelectedPlan,
  isStripeTestMode,
  PUBLIC_PLAN_IDS,
} from '../lib/plans.js';
import { t, tFormat } from '../lib/i18n.js';
import { useLangOptional } from '../i18n/LangContext';
import { useAuth } from '../auth/AuthContext';
import { setNextToast, consumeNextToast } from '../lib/toast.js';
import { Joyride, STATUS, type Step } from 'react-joyride';

function initialSelectedPlanId() {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('plan');
    if (fromUrl && PUBLIC_PLAN_IDS.includes(getPlanById(fromUrl)?.id)) return fromUrl;
  } catch (_) {
    /* ignore */
  }
  const remembered = readSelectedPlan();
  if (remembered && PUBLIC_PLAN_IDS.includes(getPlanById(remembered)?.id)) return remembered;
  return SERVICE_PLANS.find((plan) => plan.highlighted)?.id ?? SERVICE_PLANS[0].id;
}

function PlanCard({ plan, lang, selected, busyPlanId, onSelect, onChoose }) {
  const isBusy = busyPlanId === plan.id;
  const name = localize(plan.name, lang);
  const features = localize(plan.features, lang);
  const badge = plan.badge ? localize(plan.badge, lang) : null;
  const comingSoon = plan.comingSoon ? localize(plan.comingSoon, lang) : '';
  return (
    <article
      className={`plan-card pricing-plan${plan.highlighted ? ' plan-card--featured' : ''}${selected ? ' plan-card--selected active' : ''}`}
      aria-labelledby={`plan-title-${plan.id}`}
      aria-pressed={selected}
      data-plan-id={plan.id}
      data-price={plan.priceLabel}
      data-stripe-price-id={plan.stripePriceId}
      id={`plan-${plan.stripePriceId}`}
      onClick={() => onSelect(plan.stripePriceId)}
    >
      <div className="plan-card__badge-slot" aria-hidden={badge ? 'false' : 'true'}>
        {badge ? <div className="plan-badge">{badge}</div> : null}
      </div>
      <header className="plan-card__header">
        <h2 id={`plan-title-${plan.id}`}>{name}</h2>
        <div className="plan-price">
          <span className="plan-price-value">{plan.priceLabel}</span>
          <span className="plan-price-interval">{localize(plan.intervalLabel, lang)}</span>
        </div>
        <p className="plan-blurb">{localize(plan.blurb, lang)}</p>
      </header>
      <ul className="plan-features">
        {(Array.isArray(features) ? features : []).map((f) => (
          <li key={`${plan.id}-${f}`}>{f}</li>
        ))}
      </ul>
      <div className="plan-card__footer">
        <button
          type="button"
          className="plan-cta"
          disabled={Boolean(busyPlanId) || Boolean(comingSoon)}
          aria-label={comingSoon || localize(plan.cta, lang)}
          onClick={(event) => {
            event.stopPropagation();
            if (comingSoon) return;
            onSelect(plan.stripePriceId);
            onChoose(plan.stripePriceId);
          }}
        >
          {comingSoon || (isBusy ? t(lang, 'pricing.redirecting') : localize(plan.cta, lang))}
        </button>
      </div>
    </article>
  );
}

function ServiceBreakdown({ plan, lang, onCheckout, busy }) {
  if (!plan) return null;
  const name = localize(plan.name, lang);
  const features = localize(plan.features, lang) || [];
  const rows = localize(plan.servicesBreakdown, lang) || [];
  const comingSoon = plan.comingSoon ? localize(plan.comingSoon, lang) : '';
  return (
    <section
      className="plan-breakdown"
      aria-live="polite"
      data-selected-plan={plan.id}
      data-selected-price={plan.priceLabel}
    >
      <h3>
        {t(lang, 'pricing.selectedTitle')}: <span>{name}</span>{' '}
        <strong>
          {plan.priceLabel} {localize(plan.intervalLabel, lang)}
        </strong>
      </h3>
      <ul
        className="plan-breakdown__features"
        aria-label={tFormat(lang, 'pricing.featuresAria', { name })}
      >
        {(Array.isArray(features) ? features : []).map((f) => (
          <li key={`${plan.id}-feat-${f}`}>
            <strong>{f}</strong>
          </li>
        ))}
      </ul>
      <ul
        className="plan-breakdown__services"
        aria-label={tFormat(lang, 'pricing.servicesAria', { name })}
      >
        {rows.map((row) => (
          <li key={`${plan.id}-svc-${row.title}`}>
            <strong>{row.title}</strong>
            <span>{row.detail}</span>
          </li>
        ))}
      </ul>
      <div className="plan-breakdown-actions">
        <button
          type="button"
          className="primary"
          id="checkout-button-text"
          disabled={busy || Boolean(comingSoon)}
          data-stripe-price-id={plan.stripePriceId}
          onClick={() => onCheckout(plan.stripePriceId)}
        >
          {comingSoon
            ? comingSoon
            : busy
              ? t(lang, 'pricing.redirecting')
              : `${t(lang, 'pricing.chooseCheckout')} (${plan.priceLabel})`}
        </button>
        <a className="plan-secondary-link" href="/studio">
          {t(lang, 'pricing.continueStudio')}
        </a>
      </div>
    </section>
  );
}

function PricingInner() {
  const { lang } = useLangOptional();
  const { user, loading, subscriptionActive } = useAuth();
  const [toast, setToast] = useState<string | null>(() => consumeNextToast());
  const [selectedPlanId, setSelectedPlanId] = useState(initialSelectedPlanId);
  const [busyPlanId, setBusyPlanId] = useState(null);
  const [error, setError] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [plans, setPlans] = useState(SERVICE_PLANS);
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const checkoutState = params.get('checkout');
  const selectedPlan = useMemo(() => getPlanById(selectedPlanId), [selectedPlanId, plans]);
  const selectedStripePriceId = selectedPlan?.stripePriceId || '';

  // Smart route guard — already has a plan → straight to the studio.
  useEffect(() => {
    if (!loading && user && subscriptionActive) {
      setNextToast("You're all set! Let's build your resume.");
      window.location.replace('/resume-studio');
    }
  }, [loading, user, subscriptionActive]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => subscribePlans(setPlans), []);

  const [pricingTourOpen, setPricingTourOpen] = useState(() => {
    try {
      return localStorage.getItem('resumora_tour_v2_pricing') !== '1';
    } catch {
      return false;
    }
  });

  const pricingSteps: Step[] = useMemo(() => {
    const steps: Step[] = [];
    if (!loading && !user) {
      steps.push({
        target: '.nav-login',
        title: 'Log in first',
        content: 'Log in or sign up to get started.',
        placement: 'bottom',
      });
    }
    steps.push({
      target: '.plans-grid',
      title: 'Step 1: Choose your plan',
      content: 'Choose the plan that fits your career goals.',
      placement: 'top',
    });
    return steps;
  }, [loading, user]);

  function handlePricingTour(data: { status: string }) {
    const { status } = data;
    if (status === STATUS.FINISHED || status === STATUS.SKIPPED) {
      setPricingTourOpen(false);
      try {
        localStorage.setItem('resumora_tour_v2_pricing', '1');
      } catch {
        /* ignore */
      }
    }
  }

  function handleSelect(planId) {
    // Selection only changes highlight + breakdown — never mutates SERVICE_PLANS prices/features.
    // Enterprise (advanced) is paused: it can never be selected or purchased.
    const plan = getPlanById(planId);
    if (!plan || !PUBLIC_PLAN_IDS.includes(plan.id)) return;
    setSelectedPlanId(plan.id);
    rememberSelectedPlan(plan.id);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('plan', plan.id);
      window.history.replaceState({}, '', url.toString());
    } catch (_) {
      /* ignore */
    }
  }

  async function handleChoose(planId) {
    const plan = getPlanById(planId);
    if (!plan || !plan.stripePriceId) {
      setError(t(lang, 'home.selectPlanFirst'));
      return;
    }
    if (plan.comingSoon) return;
    if (!agreed) {
      setError(t(lang, 'legal.agreeRequired'));
      return;
    }
    setError('');
    handleSelect(plan.id);
    setBusyPlanId(plan.id);
    try {
      await startStripeCheckoutForPlan(plan.id);
    } catch (err) {
      setError(err?.message || t(lang, 'pricing.checkoutStartFailed'));
      setBusyPlanId(null);
    }
  }

  return (
    <div className="pricing-page page-content">
      {toast ? (
        <div className="pricing-banner pricing-banner--ok" role="status">
          {toast}
        </div>
      ) : null}

      <Joyride
        steps={pricingSteps}
        run={pricingTourOpen && !loading}
        continuous
        showSkipButton
        callback={handlePricingTour}
        styles={{ options: { zIndex: 10000 } }}
      />

      <header className="pricing-hero">
        <p className="pricing-kicker">{t(lang, 'pricing.kicker')}</p>
        <h1>{t(lang, 'pricing.title')}</h1>
        <p className="pricing-sub">{t(lang, 'pricing.sub')}</p>
        <p className="pricing-advisory">{t(lang, 'pricing.advisory')}</p>
      </header>

      {isStripeTestMode() ? (
        <div className="pricing-banner pricing-banner--warn" role="status">
          {t(lang, 'pricing.sandboxBanner')}
        </div>
      ) : null}

      {checkoutState === 'success' ? (
        <div className="pricing-banner pricing-banner--ok" role="status">
          {t(lang, 'pricing.checkoutOk')}
        </div>
      ) : null}
      {checkoutState === 'canceled' ? (
        <div className="pricing-banner pricing-banner--warn" role="status">
          {t(lang, 'pricing.checkoutCancel')}
        </div>
      ) : null}
      {error ? (
        <div className="pricing-banner pricing-banner--err" role="alert">
          {error}
        </div>
      ) : null}

      <section className="plans-grid plans-grid--3" aria-label={t(lang, 'pricing.title')}>
        {plans
          .filter((plan) => PUBLIC_PLAN_IDS.includes(plan.id))
          .map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              lang={lang}
              selected={selectedPlanId === plan.id}
              busyPlanId={busyPlanId}
              onSelect={handleSelect}
              onChoose={handleChoose}
            />
          ))}
      </section>

      {selectedPlan ? (
        <div className="pricing-sticky-bar" role="region" aria-label={t(lang, 'pricing.title')}>
          <div className="pricing-sticky-bar__info">
            <strong>{localize(selectedPlan.name, lang)}</strong>
            <span>{selectedPlan.priceLabel}</span>
          </div>
          <label className="flex items-start gap-2 text-xs opacity-90 cursor-pointer">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5"
              aria-required="true"
            />
            <span>
              {t(lang, 'legal.agreeTerms')}{' '}
              <a href="/terms" className="underline hover:text-[color:var(--color-gold)]">
                {t(lang, 'footer.terms')}
              </a>{' '}
              &{' '}
              <a href="/privacy" className="underline hover:text-[color:var(--color-gold)]">
                {t(lang, 'footer.privacy')}
              </a>
            </span>
          </label>
          <button
            type="button"
            className="pricing-sticky-bar__cta"
            disabled={Boolean(busyPlanId) || Boolean(selectedPlan.comingSoon) || !agreed}
            onClick={() => handleChoose(selectedPlan.id)}
          >
            {busyPlanId
              ? t(lang, 'pricing.redirecting')
              : selectedPlan.comingSoon
                ? localize(selectedPlan.comingSoon, lang)
                : t(lang, 'pricing.proceedCheckout')}
          </button>
        </div>
      ) : null}

      <p className="pricing-foot">
        <a href="/">{t(lang, 'pricing.backHome')}</a>
        {' · '}
        <a href="/reset-password">{t(lang, 'nav.reset')}</a>
      </p>
    </div>
  );
}

export default function PricingPage() {
  // Never let Stripe.js init crash the render tree (loadStripe can throw synchronously
  // on a malformed publishable key). A null stripe degrades to the session-URL flow.
  const stripePromise = useMemo(() => {
    try {
      return getStripe().catch(() => null);
    } catch (_) {
      return Promise.resolve(null);
    }
  }, []);
  return (
    <Elements stripe={stripePromise}>
      <PricingInner />
    </Elements>
  );
}

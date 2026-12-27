import { useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import {
  trackPageView,
  ensureMetaPixelLoaded,
  ensureLinkedInInsightLoaded,
} from './lib/analytics.js';
import { captureAttribution } from './lib/attribution.js';
import { ThemeProvider } from './theme/ThemeContext';
import { AuthProvider, useAuth } from './auth/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import { AppLayout } from './components/Layout';
import ClientHarnessWidget from './components/ClientHarness/ClientHarnessWidget';
import LoginPage from './pages/Login';
import VideosPage from './pages/VideosPage';
import VideoDemoPage from './pages/VideoDemoPage';
import { useVideosEnabled } from './lib/features';
import AccountPage from './pages/AccountPage';
import InterviewSeriesPage from './pages/InterviewSeriesPage';
import BlogPage from './pages/BlogPage';
import BlogPostPage from './pages/BlogPostPage';
import AboutPage from './pages/AboutPage';
import FaqPage from './pages/FaqPage';
import ContactPage from './pages/ContactPage';
import PrivacyPolicy from './pages/PrivacyPolicy';
import TermsOfService from './pages/TermsOfService';
import CookiePolicy from './pages/CookiePolicy';
import RefundPolicy from './pages/RefundPolicy';
import ReelPlayerPage from './pages/ReelPlayerPage';
import CheckoutSuccessPage from './pages/CheckoutSuccessPage';
import SocialFollowBar from './components/SocialFollowBar';
import { useLang } from './i18n/LangContext';
import { t, tFormat } from './lib/i18n.js';
import {
  CANONICAL_STRIPE_PRICE_IDS,
  getExpectedCentsForPlan,
  getStripePaymentLinkForPlan,
} from './lib/plans.js';
import { buildPaymentLinkUrl } from './lib/stripeCheckout.js';
import './styles/tokens.css';
import './v6-luxury.css';
import './app-shell.css';

/**
 * Gate for /video-library — when the global `videos_enabled` flag is false,
 * redirect home instead of rendering the library.
 */
function VideosGate() {
  const enabled = useVideosEnabled();
  if (enabled === null) return null;
  return enabled ? <VideosPage /> : <Navigate to="/" replace />;
}

/** Prefer Firebase Hosting rewrite → Cloud Run; then regional Cloud Functions URL. */
const CHECKOUT_ENDPOINTS = [
  '/api/create-checkout-session',
  'https://us-central1-resumora-live.cloudfunctions.net/createCheckoutSession',
] as const;

const PLAN_ID_MAP: Record<string, string> = {
  price_29: 'basic',
  price_49: 'balanced',
  price_79: 'professional',
  price_110: 'advanced',
};

function HomePage() {
  const { lang } = useLang();
  const { user } = useAuth();
  const [selectedStripePriceId, setSelectedStripePriceId] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);

  const handlePlanClick = (priceId: string) => {
    setSelectedStripePriceId(priceId);
    document.querySelectorAll('.pricing-plan').forEach((el) => el.classList.remove('active'));
    const activeElement = document.getElementById(`plan-${priceId}`);
    if (activeElement) activeElement.classList.add('active');
  };

  const displayPriceMap: Record<string, string> = {
    price_29: '$29',
    price_49: '$49',
    price_79: '$79',
    price_110: '$110',
  };

  const checkoutButtonText = selectedStripePriceId
    ? tFormat(lang, 'home.proceedPaymentWithPrice', {
        price: displayPriceMap[selectedStripePriceId],
      })
    : t(lang, 'home.selectPlan');

  const redirectToStripe = async () => {
    if (selectedStripePriceId === 'price_110') return;
    if (!selectedStripePriceId) {
      alert(t(lang, 'home.selectPlanFirst'));
      return;
    }
    if (!agreed) {
      alert(t(lang, 'legal.agreeRequired'));
      return;
    }
    if (!user) {
      window.location.href = `/login?from=${encodeURIComponent('/')}`;
      return;
    }
    console.log(
      'Sandbox checkout: if asked for a confirmation code, type `000000` to continue testing. Real emails/SMS apply in live mode.'
    );
    try {
      const planId = PLAN_ID_MAP[selectedStripePriceId];
      const priceId =
        CANONICAL_STRIPE_PRICE_IDS[planId as keyof typeof CANONICAL_STRIPE_PRICE_IDS] ||
        selectedStripePriceId;
      const expectedCents = getExpectedCentsForPlan(planId);
      const body = JSON.stringify({
        planId,
        priceId,
        expectedCents,
        firebaseUid: user?.uid || null,
        successUrl: `${window.location.origin}/?checkout=success&plan=${encodeURIComponent(planId)}`,
        cancelUrl: `${window.location.origin}/?checkout=canceled&plan=${encodeURIComponent(planId)}`,
      });

      let session: { url?: string; error?: string } = {};
      for (const endpoint of CHECKOUT_ENDPOINTS) {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body,
        });
        session = await response.json().catch(() => ({}));
        if (response.ok && session.url) break;
      }
      console.log('Backend session response:', session);
      if (session.url) {
        window.location.href = session.url;
        return;
      }

      const paymentLink = getStripePaymentLinkForPlan(planId);
      if (paymentLink) {
        window.location.href = buildPaymentLinkUrl(paymentLink, {
          clientReferenceId: user?.uid || '',
          prefilledEmail: user?.email || '',
        });
        return;
      }

      alert(session.error || t(lang, 'home.checkoutFailed'));
    } catch (error) {
      console.error('Checkout Error:', error);
      try {
        const planId = PLAN_ID_MAP[selectedStripePriceId];
        const paymentLink = getStripePaymentLinkForPlan(planId);
        if (paymentLink) {
          window.location.href = buildPaymentLinkUrl(paymentLink, {
            clientReferenceId: user?.uid || '',
            prefilledEmail: user?.email || '',
          });
          return;
        }
      } catch {
        /* fall through */
      }
      alert(t(lang, 'home.checkoutError'));
    }
  };

  const homePlans = [
    { id: 'price_29', price: '$29', nameKey: 'plans.basic.name', blurbKey: 'plans.basic.blurb' },
    { id: 'price_49', price: '$49', nameKey: 'plans.pro.name', blurbKey: 'plans.pro.blurb' },
    {
      id: 'price_79',
      price: '$79',
      nameKey: 'plans.business.name',
      blurbKey: 'plans.business.blurb',
    },
    {
      id: 'price_110',
      price: '$110',
      nameKey: 'plans.enterprise.name',
      blurbKey: 'plans.enterprise.blurb',
    },
  ] as const;

  return (
    <section className="home-page v6-hero-panel flex flex-col items-center w-full px-4 py-16 mx-auto">
      <h1 className="v6-heading text-4xl md:text-5xl mb-4 text-center">
        {t(lang, 'home.heroTitle')}
      </h1>
      <p className="v6-subhead text-lg text-center opacity-80 mb-10 max-w-2xl">
        {t(lang, 'home.heroSub')}
      </p>

      <div className="v6-pricing-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 w-full mb-12">
        {homePlans.map((plan) => (
          <div
            key={plan.id}
            id={`plan-${plan.id}`}
            className="pricing-plan cursor-pointer border-2 border-gray-200/40 dark:border-gray-700 bg-white/80 dark:bg-gray-900/70 rounded-2xl p-6 text-center"
            aria-disabled={plan.id === 'price_110' || undefined}
            onClick={plan.id === 'price_110' ? undefined : () => handlePlanClick(plan.id)}
          >
            <h3 className="text-xl font-semibold mb-2 tracking-wide">
              {t(lang, plan.nameKey)}
              {plan.id === 'price_110' && (
                <small style={{ display: 'block', color: '#e8c456' }}>
                  {t(lang, 'home.comingSoonBtn')}
                </small>
              )}
            </h3>
            <p className="home-price text-3xl font-bold text-[color:var(--color-gold)]">
              {plan.price}{' '}
              <span className="text-sm font-normal opacity-70">
                {t(lang, 'home.intervalOneTime')}
              </span>
            </p>
            <p className="mt-4 text-sm opacity-75">{t(lang, plan.blurbKey)}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col items-center gap-4 w-full max-w-md">
        <label className="flex items-start gap-2 text-xs opacity-90 cursor-pointer text-left w-full">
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
          id="checkout-button"
          onClick={redirectToStripe}
          className="v6-cta w-full px-10 py-4 rounded-full font-bold text-lg"
          disabled={!agreed}
        >
          <span id="checkout-button-text">{checkoutButtonText}</span>
        </button>
        <a
          id="create-resume-cta"
          href="/studio"
          className="text-center font-semibold underline underline-offset-4 opacity-90 hover:opacity-100"
        >
          {t(lang, 'home.createResume')}
        </a>
      </div>
      <SocialFollowBar lang={lang} />
    </section>
  );
}

function AnalyticsRouteTracker() {
  const location = useLocation();
  const skipInitial = useRef(true);
  useEffect(() => {
    captureAttribution();
    ensureMetaPixelLoaded();
    ensureLinkedInInsightLoaded();
    if (skipInitial.current) {
      skipInitial.current = false;
      return;
    }
    trackPageView(`${location.pathname}${location.search}`);
  }, [location.pathname, location.search]);
  return null;
}

function ClientHarnessMount() {
  const location = useLocation();
  if (location.pathname.startsWith('/admin')) return null;
  return <ClientHarnessWidget />;
}

function AppRoutes() {
  return (
    <>
      <AnalyticsRouteTracker />
      <Routes>
        <Route element={<AppLayout shell="v6" />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/checkout-success" element={<CheckoutSuccessPage />} />
          <Route path="/video-demo" element={<VideoDemoPage />} />
          <Route path="/interview-series" element={<InterviewSeriesPage />} />
          <Route path="/blog" element={<BlogPage />} />
          <Route path="/blog/:slug" element={<BlogPostPage />} />
          <Route path="/fr/blog" element={<BlogPage />} />
          <Route path="/fr/blog/:slug" element={<BlogPostPage />} />
          <Route path="/es/blog" element={<BlogPage />} />
          <Route path="/es/blog/:slug" element={<BlogPostPage />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsOfService />} />
          <Route path="/cookie-policy" element={<CookiePolicy />} />
          <Route path="/refund-policy" element={<RefundPolicy />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/faq" element={<FaqPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/fr/about" element={<AboutPage />} />
          <Route path="/es/about" element={<AboutPage />} />
          <Route path="/fr/faq" element={<FaqPage />} />
          <Route path="/es/faq" element={<FaqPage />} />
          <Route path="/fr/contact" element={<ContactPage />} />
          <Route path="/es/contact" element={<ContactPage />} />
          <Route path="/fr/privacy" element={<PrivacyPolicy />} />
          <Route path="/es/privacy" element={<PrivacyPolicy />} />
          <Route path="/fr/terms" element={<TermsOfService />} />
          <Route path="/es/terms" element={<TermsOfService />} />
          <Route path="/fr/cookie-policy" element={<CookiePolicy />} />
          <Route path="/es/cookie-policy" element={<CookiePolicy />} />
          <Route path="/fr/refund-policy" element={<RefundPolicy />} />
          <Route path="/es/refund-policy" element={<RefundPolicy />} />
          <Route path="/reels" element={<ReelPlayerPage />} />
          <Route path="/fr/reels" element={<ReelPlayerPage />} />
          <Route path="/es/reels" element={<ReelPlayerPage />} />
          <Route path="/reel/tailor-resume" element={<ReelPlayerPage />} />
          <Route
            path="/account"
            element={
              <ProtectedRoute>
                <AccountPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/video-library"
            element={
              <ProtectedRoute>
                <VideosGate />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      <ClientHarnessMount />
    </>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;

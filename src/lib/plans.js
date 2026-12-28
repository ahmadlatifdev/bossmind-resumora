/**
 * Resumora service plan catalog — Basic / Pro / Business / Enterprise.
 * Multilingual: EN / FR / ES.
 *
 * Stripe: each plan has a canonical Price ID + Payment Link verified against
 * unit_amount (2900 / 4900 / 7900 / 11000). Env overrides are allowed only when
 * they resolve to the same amount on the server.
 */

import { db } from './firebase';
import { collection, getDocs, onSnapshot } from 'firebase/firestore';

export const PLAN_IDS = Object.freeze(['basic', 'balanced', 'professional', 'advanced']);

/** Verified Stripe Price IDs (live mode) — amount-matched to UI labels. */
export const CANONICAL_STRIPE_PRICE_IDS = Object.freeze({
  basic: 'price_1UWzcnKDmqaZUHNogqJyfWrH', // $29
  balanced: 'price_1UWzcoKDmqaZUHNo9rXhTedQ', // $49
  professional: 'price_1UWzcpKDmqaZUHNov1LULtQi', // $79
  advanced: 'price_1UWzcpKDmqaZUHNoVE1Jm46M', // $110
});

/** UI aliases only — never send these to Stripe Checkout. */
export const PRICE_ALIASES = Object.freeze({
  price_29: 'basic',
  price_49: 'balanced',
  price_79: 'professional',
  price_110: 'advanced',
});

/** Verified Live Payment Links matching the same amounts (fallback if Checkout API is blocked). */
export const CANONICAL_STRIPE_PAYMENT_LINKS = Object.freeze({
  basic: 'https://buy.stripe.com/3cI00k6Pn6ih6FweXyg7e05',
  balanced: 'https://buy.stripe.com/5kQeVec9H7ml2pg16Ig7e00',
  professional: 'https://buy.stripe.com/fZu6oIa1z7ml7JA3eQg7e06',
  advanced: 'https://buy.stripe.com/14AbJ27TreONe7Y5mYg7e04',
});

export const SERVICE_PLANS = Object.freeze([
  {
    id: 'basic',
    name: { en: 'Basic', fr: 'Basic', es: 'Básico' },
    priceLabel: '$29',
    priceCents: 2900,
    stripePriceId: CANONICAL_STRIPE_PRICE_IDS.basic,
    stripePaymentLink: CANONICAL_STRIPE_PAYMENT_LINKS.basic,
    intervalLabel: { en: 'One-time', fr: 'Paiement unique', es: 'Pago único' },
    blurb: {
      en: 'Resume Studio — structured résumé draft.',
      fr: 'Studio CV — brouillon de CV structuré.',
      es: 'Estudio de CV — borrador de CV estructurado.',
    },
    badge: null,
    highlighted: false,
    features: {
      en: [
        'Resume Studio — structured resume draft',
        'Resume analysis & improvement',
        'ATS optimization',
        'Professional resume PDF',
        'EN / FR / ES delivery',
        '1 free edit',
      ],
      fr: [
        'Studio CV — brouillon de CV structuré',
        'Analyse et amélioration du CV',
        'Optimisation ATS',
        'CV PDF professionnel',
        'Livraison EN / FR / ES',
        '1 modification gratuite',
      ],
      es: [
        'Estudio de CV — borrador de CV estructurado',
        'Análisis y mejora del CV',
        'Optimización ATS',
        'CV PDF profesional',
        'Entrega EN / FR / ES',
        '1 edición gratuita',
      ],
    },
    servicesBreakdown: {
      en: [
        {
          title: 'Resume Studio',
          detail: 'Upload or paste your resume to get a structured draft.',
        },
      ],
      fr: [
        {
          title: 'Studio CV',
          detail: 'Téléversez ou collez votre CV pour obtenir un brouillon structuré.',
        },
      ],
      es: [
        {
          title: 'Estudio de CV',
          detail: 'Sube o pega tu CV para obtener un borrador estructurado.',
        },
      ],
    },
    cta: { en: 'Start Building', fr: 'Commencer maintenant', es: 'Empezar ahora' },
    envPriceKeys: [
      'VITE_STRIPE_PRICE_BASIC',
      'NEXT_PUBLIC_STRIPE_PRICE_BASIC',
      'STRIPE_RESUMORA_BASIC_PRICE_ID',
      'STRIPE_PRICE_BASIC',
    ],
  },
  {
    id: 'balanced',
    name: { en: 'Pro', fr: 'Pro', es: 'Pro' },
    priceLabel: '$49',
    priceCents: 4900,
    stripePriceId: CANONICAL_STRIPE_PRICE_IDS.balanced,
    stripePaymentLink: CANONICAL_STRIPE_PAYMENT_LINKS.balanced,
    intervalLabel: { en: 'One-time', fr: 'Paiement unique', es: 'Pago único' },
    blurb: {
      en: 'Everything in Basic, plus Luxury PDF templates and career guides.',
      fr: 'Tout le plan Basic, plus modèles PDF premium et guides carrière.',
      es: 'Todo el plan Básico, más plantillas PDF premium y guías de carrera.',
    },
    badge: { en: 'Most Popular', fr: 'Le plus populaire', es: 'Más popular' },
    highlighted: true,
    features: {
      en: [
        'Everything in Basic',
        'Job description analysis & resume customization',
        'Qualification comparison & missing skills',
        'Personalized cover letter',
        'Interview preparation (Standard)',
        '2 free edits',
      ],
      fr: [
        'Tout le plan Basic',
        'Analyse d’offres et personnalisation du CV',
        'Comparaison des qualifications et compétences manquantes',
        'Lettre de motivation personnalisée',
        'Préparation aux entretiens (Standard)',
        '2 modifications gratuites',
      ],
      es: [
        'Todo el plan Básico',
        'Análisis de ofertas y personalización del CV',
        'Comparación de cualificaciones y habilidades faltantes',
        'Carta de presentación personalizada',
        'Preparación de entrevistas (Estándar)',
        '2 ediciones gratuitas',
      ],
    },
    servicesBreakdown: {
      en: [
        {
          title: 'Everything in Basic',
          detail: 'Resume Studio plus premium PDF templates.',
        },
        { title: 'Luxury PDFs', detail: 'Premium templates and career guides.' },
      ],
      fr: [
        {
          title: 'Tout le plan Basic',
          detail: 'Studio CV plus modèles PDF premium.',
        },
        { title: 'PDF premium', detail: 'Modèles premium et guides carrière.' },
      ],
      es: [
        {
          title: 'Todo el plan Básico',
          detail: 'Estudio de CV más plantillas PDF premium.',
        },
        { title: 'PDF premium', detail: 'Plantillas premium y guías de carrera.' },
      ],
    },
    cta: { en: 'Get Hired Faster', fr: 'Décrochez un entretien', es: 'Consiga una entrevista' },
    envPriceKeys: [
      'VITE_STRIPE_PRICE_BALANCED',
      'STRIPE_PRICE_BALANCED',
      'STRIPE_RESUMORA_BALANCED_PRICE_ID',
    ],
  },
  {
    id: 'professional',
    name: { en: 'Business', fr: 'Business', es: 'Negocio' },
    priceLabel: '$79',
    priceCents: 7900,
    stripePriceId: CANONICAL_STRIPE_PRICE_IDS.professional,
    stripePaymentLink: CANONICAL_STRIPE_PAYMENT_LINKS.professional,
    intervalLabel: { en: 'One-time', fr: 'Paiement unique', es: 'Pago único' },
    blurb: {
      en: 'Everything in Pro, plus a complete career development suite.',
      fr: 'Tout le plan Pro, plus une suite complète de développement de carrière.',
      es: 'Todo el plan Pro, más una suite completa de desarrollo profesional.',
    },
    badge: null,
    highlighted: false,
    features: {
      en: [
        'Everything in Pro',
        'Advanced interview preparation & personalized answers',
        'Career background analysis & action plan',
        'LinkedIn optimization & salary negotiation',
        'Follow-up and thank-you emails',
        '3 free edits',
      ],
      fr: [
        'Tout le plan Pro',
        'Préparation avancée aux entretiens et réponses personnalisées',
        'Analyse du parcours et plan d’action de carrière',
        'Optimisation LinkedIn et négociation salariale',
        'Courriels de suivi et de remerciement',
        '3 modifications gratuites',
      ],
      es: [
        'Todo el plan Pro',
        'Preparación avanzada de entrevistas y respuestas personalizadas',
        'Análisis de trayectoria y plan de acción profesional',
        'Optimización de LinkedIn y negociación salarial',
        'Correos de seguimiento y agradecimiento',
        '3 ediciones gratuitas',
      ],
    },
    servicesBreakdown: {
      en: [
        {
          title: 'Everything in Pro',
          detail: 'Resume Studio plus the full career development suite.',
        },
      ],
      fr: [
        {
          title: 'Tout le plan Pro',
          detail: 'Studio CV plus la suite complète de développement de carrière.',
        },
      ],
      es: [
        {
          title: 'Todo el plan Pro',
          detail: 'Estudio de CV más la suite completa de desarrollo profesional.',
        },
      ],
    },
    cta: {
      en: 'Upgrade to Business',
      fr: 'Passez à Business',
      es: 'Actualice a Negocio',
    },
    envPriceKeys: [
      'VITE_STRIPE_PRICE_PROFESSIONAL_TIER',
      'STRIPE_PRICE_PROFESSIONAL_TIER',
      'VITE_STRIPE_PRICE_ELITE',
      'NEXT_PUBLIC_STRIPE_PRICE_ELITE',
      'STRIPE_RESUMORA_EXECUTIVE_PRICE_ID',
    ],
  },
  {
    id: 'advanced',
    name: { en: 'Enterprise', fr: 'Enterprise', es: 'Empresa' },
    // PAUSED: Enterprise is hidden from all public pricing/checkout surfaces
    // until explicit owner authorization. Config is preserved internally.
    hidden: true,
    priceLabel: '$110',
    priceCents: 11000,
    stripePriceId: CANONICAL_STRIPE_PRICE_IDS.advanced,
    stripePaymentLink: CANONICAL_STRIPE_PAYMENT_LINKS.advanced,
    intervalLabel: { en: 'One-time', fr: 'Paiement unique', es: 'Pago único' },
    blurb: {
      en: 'Interactive role-play simulations and a downloadable career tip library.',
      fr: 'Simulations interactives de mise en situation et bibliothèque de conseils téléchargeable.',
      es: 'Simulaciones interactivas de rol y biblioteca de consejos descargable.',
    },
    badge: null,
    comingSoon: { en: 'Coming Soon', fr: 'Bientôt disponible', es: 'Próximamente' },
    highlighted: false,
    features: {
      en: [
        'Interactive role-play simulations',
        'Downloadable tip library',
        'Covers 8 common jobs',
        'One-time payment',
      ],
      fr: [
        'Simulations interactives de mise en situation',
        'Bibliothèque de conseils téléchargeable',
        'Couvre 8 métiers courants',
        'Paiement unique',
      ],
      es: [
        'Simulaciones interactivas de rol',
        'Biblioteca de consejos descargable',
        'Cubre 8 empleos comunes',
        'Pago único',
      ],
    },
    servicesBreakdown: {
      en: [
        { title: 'Simulations', detail: 'Interactive role-play paths covering 8 common jobs.' },
        { title: 'Tip library', detail: 'Downloadable career tip library.' },
      ],
      fr: [
        { title: 'Simulations', detail: 'Parcours interactifs couvrant 8 métiers courants.' },
        { title: 'Conseils', detail: 'Bibliothèque de conseils téléchargeable.' },
      ],
      es: [
        { title: 'Simulaciones', detail: 'Rutas interactivas que cubren 8 empleos comunes.' },
        { title: 'Consejos', detail: 'Biblioteca de consejos descargable.' },
      ],
    },
    cta: { en: 'Get Enterprise', fr: 'Obtenir Enterprise', es: 'Obtener Empresa' },
    envPriceKeys: [
      'VITE_STRIPE_PRICE_ADVANCED',
      'NEXT_PUBLIC_STRIPE_PRICE_ESSENTIAL_ADVANCED',
      'STRIPE_RESUMORA_ESSENTIAL_ADVANCED_PRICE_ID',
    ],
  },
]);

function firstEnv(keys) {
  for (const key of keys) {
    const value = import.meta.env[key];
    if (value && String(value).trim()) return String(value).trim();
  }
  return '';
}

export function localize(field, lang = 'en') {
  if (field == null) return '';
  if (typeof field === 'string') return field;
  if (Array.isArray(field)) return field;
  return field[lang] || field.en || '';
}

// ---- Firestore-backed dynamic plans (single source of truth) ----

let fetchedPlansCache = null;

/** Map a Firestore `plans` doc → the shape PlanCard/ServiceBreakdown expect. */
function mapPlanDoc(doc) {
  const planId = String(doc.planId || doc.id || '');
  const lc = doc.localizedContent || {};
  const overlay = SERVICE_PLANS.find((p) => p.id === planId) || {};
  const priceCents = Number(doc.priceAmount || 0);
  const priceLabel = `$${priceCents % 100 === 0 ? priceCents / 100 : (priceCents / 100).toFixed(2)}`;
  return {
    id: planId,
    name: { en: lc.en?.name, fr: lc.fr?.name, es: lc.es?.name },
    blurb: { en: lc.en?.description, fr: lc.fr?.description, es: lc.es?.description },
    features: { en: lc.en?.features, fr: lc.fr?.features, es: lc.es?.features },
    priceLabel,
    priceCents,
    stripePriceId: String(doc.stripePriceId || ''),
    currency: String(doc.currency || 'usd'),
    isActive: doc.isActive !== false,
    intervalLabel: overlay.intervalLabel || {
      en: 'One-time',
      fr: 'Paiement unique',
      es: 'Pago único',
    },
    badge: overlay.badge || null,
    highlighted: Boolean(overlay.highlighted),
    cta: overlay.cta || null,
    comingSoon: overlay.comingSoon || null,
    servicesBreakdown: overlay.servicesBreakdown || {},
  };
}

/** Read active plans from Firestore, falling back to the static catalog. */
export async function fetchPlans() {
  try {
    const snap = await getDocs(collection(db, 'plans'));
    const plans = snap.docs
      .map((d) => mapPlanDoc({ id: d.id, ...d.data() }))
      .filter((p) => p.isActive !== false && p.id && p.priceCents > 0)
      .sort((a, b) => (a.priceCents || 0) - (b.priceCents || 0));
    if (plans.length > 0) {
      fetchedPlansCache = plans;
      return plans;
    }
  } catch (err) {
    console.warn('[plans] Firestore read failed, using static fallback.', err);
  }
  fetchedPlansCache = null;
  return SERVICE_PLANS;
}

export function getFetchedPlans() {
  return fetchedPlansCache || SERVICE_PLANS;
}

/**
 * Live-subscribe to the `plans` collection. Calls `callback` with the active,
 * mapped plans on every change (so the pricing page updates instantly when the
 * admin edits a plan). Falls back to the static catalog when empty/unreadable.
 * Returns an unsubscribe function.
 */
export function subscribePlans(callback) {
  try {
    const unsub = onSnapshot(
      collection(db, 'plans'),
      (snap) => {
        const plans = snap.docs
          .map((d) => mapPlanDoc({ id: d.id, ...d.data() }))
          .filter((p) => p.isActive !== false && p.id && p.priceCents > 0)
          .sort((a, b) => (a.priceCents || 0) - (b.priceCents || 0));
        if (plans.length > 0) {
          fetchedPlansCache = plans;
          callback(plans);
        } else {
          fetchedPlansCache = null;
          callback(SERVICE_PLANS);
        }
      },
      (err) => {
        console.warn('[plans] Firestore subscribe failed, using static fallback.', err);
        fetchedPlansCache = null;
        callback(SERVICE_PLANS);
      }
    );
    return unsub;
  } catch (err) {
    console.warn('[plans] subscribe error', err);
    fetchedPlansCache = null;
    callback(SERVICE_PLANS);
    return () => {};
  }
}

export function getStripePriceIdForPlan(planId) {
  const fetched = fetchedPlansCache?.find((p) => p.id === planId);
  if (fetched && fetched.stripePriceId) return fetched.stripePriceId;
  const plan = SERVICE_PLANS.find((p) => p.id === planId);
  if (!plan) return '';
  // Prefer canonical verified Price ID so UI $29/$49/$79/$110 always match Checkout.
  // Env overrides are intentionally ignored here when they historically pointed at wrong amounts.
  return plan.stripePriceId || CANONICAL_STRIPE_PRICE_IDS[planId] || firstEnv(plan.envPriceKeys);
}

export function getStripePaymentLinkForPlan(planId) {
  const plan = SERVICE_PLANS.find((p) => p.id === planId);
  if (!plan) return '';
  // Exact plan links only — no cross-alias (e.g. balanced → old "professional" link).
  const envMap = {
    basic: ['VITE_STRIPE_PAYMENT_LINK_BASIC'],
    balanced: ['VITE_STRIPE_PAYMENT_LINK_BALANCED'],
    professional: ['VITE_STRIPE_PAYMENT_LINK_PROFESSIONAL_TIER', 'VITE_STRIPE_PAYMENT_LINK_ELITE'],
    advanced: ['VITE_STRIPE_PAYMENT_LINK_ADVANCED'],
  };
  return (
    firstEnv(envMap[planId] || []) ||
    plan.stripePaymentLink ||
    CANONICAL_STRIPE_PAYMENT_LINKS[planId] ||
    ''
  );
}

export function getExpectedCentsForPlan(planId) {
  const fetched = fetchedPlansCache?.find((p) => p.id === planId);
  if (fetched && fetched.priceCents) return fetched.priceCents;
  const plan = SERVICE_PLANS.find((p) => p.id === planId);
  return plan ? plan.priceCents : 0;
}

// Per-tier delivery limits — Basic / Pro / Business deliver different amounts.
// `advanced` (Enterprise) is Coming Soon; its limits mirror Pro until launch.
export const TIER_LIMITS = Object.freeze({
  // Public plans no longer include video downloads (videos are reserved for
  // the paused Enterprise plan). maxDownloads is kept in the structure for
  // internal/Enterprise use only.
  basic: { maxDownloads: 0, hasLuxuryPdfs: false, editsLimit: 1 },
  balanced: { maxDownloads: 0, hasLuxuryPdfs: true, editsLimit: 2 },
  professional: { maxDownloads: 0, hasLuxuryPdfs: true, editsLimit: 3 },
  advanced: { maxDownloads: 5, hasLuxuryPdfs: true, editsLimit: 3 },
});

/**
 * Plans publicly visible and purchasable. Enterprise (`advanced`) is paused
 * and must never appear in pricing cards, comparisons or checkout.
 */
export const PUBLIC_PLAN_IDS = Object.freeze(['basic', 'balanced', 'professional']);

export function getTierLimits(planId) {
  return TIER_LIMITS[planId] || TIER_LIMITS.basic;
}

export function getMaxDownloads(planId) {
  return getTierLimits(planId).maxDownloads;
}

// Number of free AI edits included per plan (lifetime per one-time purchase).
export function getMaxEdits(planId) {
  return getTierLimits(planId).editsLimit;
}

export function getStripePublishableKey() {
  const raw = firstEnv(['VITE_STRIPE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY']);
  // Guard against corrupted env values where another secret was concatenated onto the PK.
  const match = String(raw || '').match(/^(pk_(?:test|live)_[A-Za-z0-9]+)/);
  return match ? match[1] : '';
}

export function isStripeTestMode() {
  return getStripePublishableKey().startsWith('pk_test_');
}

export function getPlanById(planId) {
  if (!planId) return null;
  const fetched = fetchedPlansCache?.find((p) => p.id === planId || p.stripePriceId === planId);
  if (fetched) return fetched;
  const alias = PRICE_ALIASES[planId];
  if (alias) return SERVICE_PLANS.find((p) => p.id === alias) || null;
  return (
    SERVICE_PLANS.find((p) => p.id === planId) ||
    SERVICE_PLANS.find((p) => p.stripePriceId === planId) ||
    null
  );
}

export function rememberSelectedPlan(planId) {
  try {
    localStorage.setItem('resumora_selected_plan', planId);
  } catch (_) {
    /* ignore */
  }
}

export function readSelectedPlan() {
  try {
    return localStorage.getItem('resumora_selected_plan') || '';
  } catch (_) {
    return '';
  }
}

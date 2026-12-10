#!/usr/bin/env node
/**
 * seed-plans.mjs — populate Firestore `plans` (the single source of truth for
 * pricing) with Resumora's current tiers:
 *   Basic $29 · Pro $49 · Business $79 · Enterprise $110
 *
 * planIds preserve the existing checkout convention:
 *   basic | balanced (Pro) | professional (Business) | advanced (Enterprise)
 *
 * Each plan seeds the EXISTING Stripe Price ID so checkout continuity is
 * preserved (no duplicate products/prices). The syncPlansToStripe trigger then
 * derives the product + verifies the amount on its next run.
 *
 * Auth: firebase-admin with Application Default Credentials (gcloud). This
 * bypasses Firestore rules (plans write is Admin SDK only).
 *
 * Usage: node scripts/seed-plans.mjs
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const admin = require('../functions/node_modules/firebase-admin');

admin.initializeApp({ credential: admin.credential.applicationDefault() });
const db = admin.firestore();

const CANONICAL_PRICE_IDS = {
  basic: 'price_1UWzcnKDmqaZUHNogqJyfWrH', // $29
  balanced: 'price_1UWzcoKDmqaZUHNo9rXhTedQ', // $49
  professional: 'price_1UWzcpKDmqaZUHNov1LULtQi', // $79
  advanced: 'price_1UWzcpKDmqaZUHNoVE1Jm46M', // $110
};

const PLANS = [
  {
    planId: 'basic',
    priceAmount: 2900,
    currency: 'usd',
    isActive: true,
    localizedContent: {
      en: {
        name: 'Basic',
        description: 'Resume Studio — structured résumé draft.',
        features: [
          'Resume Studio — structured resume draft',
          'ATS optimization',
          'EN / FR / ES delivery',
        ],
      },
      fr: {
        name: 'Basic',
        description: 'Studio CV — brouillon de CV structuré.',
        features: [
          'Studio CV — brouillon de CV structuré',
          'Optimisation ATS',
          'Livraison EN / FR / ES',
        ],
      },
      es: {
        name: 'Básico',
        description: 'Estudio de CV — borrador de CV estructurado.',
        features: [
          'Estudio de CV — borrador de CV estructurado',
          'Optimización ATS',
          'Entrega EN / FR / ES',
        ],
      },
    },
  },
  {
    planId: 'balanced',
    priceAmount: 4900,
    currency: 'usd',
    isActive: true,
    localizedContent: {
      en: {
        name: 'Pro',
        description: 'Everything in Basic, plus Luxury PDF templates and career guides.',
        features: ['Everything in Basic', 'Luxury PDF templates & career guides'],
      },
      fr: {
        name: 'Pro',
        description: 'Tout le plan Basic, plus modèles PDF premium et guides carrière.',
        features: ['Tout le plan Basic', 'Modèles PDF premium et guides carrière'],
      },
      es: {
        name: 'Pro',
        description: 'Todo el plan Básico, más plantillas PDF premium y guías de carrera.',
        features: ['Todo el plan Básico', 'Plantillas PDF premium y guías de carrera'],
      },
    },
  },
  {
    planId: 'professional',
    priceAmount: 7900,
    currency: 'usd',
    isActive: true,
    localizedContent: {
      en: {
        name: 'Business',
        description: 'Everything in Pro, plus Luxury PDF templates and career guides.',
        features: ['Everything in Pro', 'Luxury PDF templates & career guides'],
      },
      fr: {
        name: 'Business',
        description: 'Tout le plan Pro, plus modèles PDF premium et guides carrière.',
        features: ['Tout le plan Pro', 'Modèles PDF premium et guides carrière'],
      },
      es: {
        name: 'Negocio',
        description: 'Todo el plan Pro, más plantillas PDF premium y guías de carrera.',
        features: ['Todo el plan Pro', 'Plantillas PDF premium y guías de carrera'],
      },
    },
  },
  {
    planId: 'advanced',
    priceAmount: 11000,
    currency: 'usd',
    isActive: true,
    localizedContent: {
      en: {
        name: 'Enterprise',
        description: 'Interactive role-play simulations and a downloadable career tip library.',
        features: [
          'Interactive role-play simulations',
          'Downloadable tip library',
          'Covers 8 common jobs',
          'One-time payment',
        ],
      },
      fr: {
        name: 'Enterprise',
        description:
          'Simulations interactives de mise en situation et bibliothèque de conseils téléchargeable.',
        features: [
          'Simulations interactives de mise en situation',
          'Bibliothèque de conseils téléchargeable',
          'Couvre 8 métiers courants',
          'Paiement unique',
        ],
      },
      es: {
        name: 'Empresa',
        description: 'Simulaciones interactivas de rol y biblioteca de consejos descargable.',
        features: [
          'Simulaciones interactivas de rol',
          'Biblioteca de consejos descargable',
          'Cubre 8 empleos comunes',
          'Pago único',
        ],
      },
    },
  },
];

async function main() {
  const now = new Date().toISOString();
  for (const plan of PLANS) {
    const ref = db.collection('plans').doc(plan.planId);
    const existing = await ref.get();
    const prev = existing.exists ? existing.data() || {} : {};
    const doc = {
      ...plan,
      // Preserve existing Stripe IDs (owned by the syncPlansToStripe trigger) so a
      // re-run does not reset an already-synced price back to a canonical ID.
      stripePriceId: prev.stripePriceId || CANONICAL_PRICE_IDS[plan.planId] || '',
      createdAt: prev.createdAt || now,
      updatedAt: now,
    };
    if (prev.stripeProductId) doc.stripeProductId = prev.stripeProductId;
    if (prev.stripePriceAmount) doc.stripePriceAmount = prev.stripePriceAmount;
    await ref.set(doc, { merge: true });
    console.log(`✓ seeded plan "${plan.planId}" ($${plan.priceAmount / 100}, ${doc.stripePriceId})`);
  }
  console.log(`\nDone: ${PLANS.length} plans written to Firestore \`plans\`.`);
  console.log('Deploy syncPlansToStripe to reconcile Stripe products/prices on next write.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Seed failed:', err.message);
    process.exit(1);
  });

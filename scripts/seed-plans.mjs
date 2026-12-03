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
        description: 'Resume Studio, Video Library (4 masterclasses), and 3 video downloads.',
        features: [
          'Resume Studio — structured resume draft',
          'Video Library — 4 interview masterclasses',
          '3 video downloads',
          'EN / FR / ES delivery',
        ],
      },
      fr: {
        name: 'Basic',
        description: 'Studio CV, bibliothèque vidéo (4 masterclass) et 3 téléchargements vidéo.',
        features: [
          'Studio CV — brouillon de CV structuré',
          'Bibliothèque vidéo — 4 masterclass entretien',
          '3 téléchargements vidéo',
          'Livraison EN / FR / ES',
        ],
      },
      es: {
        name: 'Básico',
        description: 'Estudio de CV, biblioteca de videos (4 masterclass) y 3 descargas de video.',
        features: [
          'Estudio de CV — borrador de CV estructurado',
          'Biblioteca de videos — 4 masterclass de entrevista',
          '3 descargas de video',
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
        description: 'Everything in Basic, plus 5 downloads and Luxury PDF templates.',
        features: ['Everything in Basic', '5 video downloads', 'Luxury PDF templates & career guides'],
      },
      fr: {
        name: 'Pro',
        description: 'Tout le plan Basic, plus 5 téléchargements et modèles PDF premium.',
        features: [
          'Tout le plan Basic',
          '5 téléchargements vidéo',
          'Modèles PDF premium et guides carrière',
        ],
      },
      es: {
        name: 'Pro',
        description: 'Todo el plan Básico, más 5 descargas y plantillas PDF premium.',
        features: [
          'Todo el plan Básico',
          '5 descargas de video',
          'Plantillas PDF premium y guías de carrera',
        ],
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
        description: 'Everything in Pro, plus unlimited downloads.',
        features: [
          'Everything in Pro',
          'Unlimited video downloads',
          'Luxury PDF templates & career guides',
        ],
      },
      fr: {
        name: 'Business',
        description: 'Tout le plan Pro, plus des téléchargements illimités.',
        features: [
          'Tout le plan Pro',
          'Téléchargements vidéo illimités',
          'Modèles PDF premium et guides carrière',
        ],
      },
      es: {
        name: 'Negocio',
        description: 'Todo el plan Pro, más descargas ilimitadas.',
        features: [
          'Todo el plan Pro',
          'Descargas de video ilimitadas',
          'Plantillas PDF premium y guías de carrera',
        ],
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
        description:
          'Cinematic 3D AI avatar interviews (EN/FR/ES), role-play simulations, and a downloadable tip library.',
        features: [
          'Cinematic 3D AI avatar interviews (EN/FR/ES)',
          'Interactive role-play simulations',
          'Downloadable tip library',
          '5-video library access',
          'Covers 8 common jobs',
          'One-time payment',
        ],
      },
      fr: {
        name: 'Enterprise',
        description:
          'Entretiens avatar IA 3D cinématiques (EN/FR/ES), simulations de mise en situation et bibliothèque téléchargeable.',
        features: [
          'Entretiens avatar IA 3D cinématiques (EN/FR/ES)',
          'Simulations interactives de mise en situation',
          'Bibliothèque de conseils téléchargeable',
          'Accès bibliothèque (5 téléchargements)',
          'Couvre 8 métiers courants',
          'Paiement unique',
        ],
      },
      es: {
        name: 'Empresa',
        description:
          'Entrevistas avatar IA 3D cinematográficas (EN/FR/ES), simulaciones de rol y biblioteca de consejos descargable.',
        features: [
          'Entrevistas avatar IA 3D cinematográficas (EN/FR/ES)',
          'Simulaciones interactivas de rol',
          'Biblioteca de consejos descargable',
          'Acceso a biblioteca (5 descargas)',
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

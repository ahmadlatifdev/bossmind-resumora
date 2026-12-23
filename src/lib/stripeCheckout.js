import { loadStripe } from '@stripe/stripe-js';
import { auth } from './firebase';
import {
  getStripePublishableKey,
  getStripePriceIdForPlan,
  getStripePaymentLinkForPlan,
  getPlanById,
  getExpectedCentsForPlan,
} from './plans.js';
import { attributionQuery } from './attribution.js';
import { hasCookieConsent } from './consent.js';
import { trackBeginCheckout } from './analytics.js';

function checkoutAttributionQuery() {
  const params = new URLSearchParams(attributionQuery());
  if (hasCookieConsent()) params.set('marketing_consent', '1');
  return params.toString();
}

let stripePromise = null;

export function getStripe() {
  const pk = getStripePublishableKey();
  if (!pk) {
    return Promise.reject(
      new Error('Checkout is temporarily unavailable. Please contact support.')
    );
  }
  if (!stripePromise) {
    stripePromise = loadStripe(pk);
  }
  return stripePromise;
}

/**
 * Build a Payment Link URL carrying the buyer's identity. When signed in,
 * `client_reference_id` holds the Firebase UID (optionally `uid|utm...` when
 * attribution is present) and `prefilled_email` holds the account email, so the
 * webhook can attach the purchase to the right user + attribute the channel.
 */
export function buildPaymentLinkUrl(
  baseUrl,
  { clientReferenceId = '', prefilledEmail = '', attribution = '' } = {}
) {
  if (!baseUrl) return '';
  try {
    const url = new URL(baseUrl);
    // Compound client_reference_id: "uid|attribution-query" (webhook splits on first `|`).
    const ref = attribution
      ? `${clientReferenceId}|${String(attribution)}`.slice(0, 200)
      : clientReferenceId;
    if (ref) url.searchParams.set('client_reference_id', String(ref));
    if (prefilledEmail) url.searchParams.set('prefilled_email', String(prefilledEmail));
    return url.toString();
  } catch (_) {
    return baseUrl;
  }
}

/** Current signed-in identity (empty strings when anonymous). */
export function getCurrentUserIdentity() {
  const u = auth.currentUser;
  if (!u) return { clientReferenceId: '', prefilledEmail: '' };
  return { clientReferenceId: u.uid || '', prefilledEmail: u.email || '' };
}

/**
 * Start checkout for a selected plan.
 *
 * Priority:
 * 1) Amount-matched Payment Link carrying client_reference_id + prefilled_email
 *    (the webhook resolves plan from amount_total and UID from client_reference_id).
 * 2) Checkout Session API with planId + verified priceId + expectedCents + firebaseUid
 *    (fallback when no Payment Link is configured).
 */
export async function startStripeCheckoutForPlan(planId) {
  const plan = getPlanById(planId);
  if (!plan) {
    throw new Error(`Unknown plan: ${planId}`);
  }

  // Require sign-in BEFORE checkout: the webhook attaches the purchase to the
  // Firebase UID via client_reference_id. An anonymous buyer would be charged
  // with no entitlement, so redirect them to sign in first.
  if (!auth.currentUser) {
    window.location.assign(`/login?from=${encodeURIComponent('/pricing')}`);
    throw new Error('Please sign in to continue to checkout.');
  }

  // Consent-gated checkout initiation (not a purchase).
  try {
    trackBeginCheckout({
      planLabel: plan.id || planId,
      value: Number(plan.priceCents || 0) / 100,
      currency: 'USD',
    });
  } catch {
    /* analytics must never block checkout */
  }

  // Primary: the verified amount-matched Payment Link.
  const paymentLink = getStripePaymentLinkForPlan(planId);
  if (paymentLink) {
    // Keep identity separate from attribution: `client_reference_id` becomes
    // "uid|utm_source=...&fbclid=..." (webhook splits on first `|`).
    const attribution = checkoutAttributionQuery();
    const url = buildPaymentLinkUrl(paymentLink, {
      ...getCurrentUserIdentity(),
      attribution,
    });
    window.location.assign(url);
    return { redirected: true, planId, via: 'payment_link' };
  }

  // Fallback: Checkout Session API (only when no Payment Link is configured).
  const priceId = getStripePriceIdForPlan(planId);
  const expectedCents = getExpectedCentsForPlan(planId);
  const origin = window.location.origin;
  const firebaseUid = auth.currentUser?.uid || null;
  const attribution = checkoutAttributionQuery();

  if (!priceId) {
    throw new Error(
      `Checkout unavailable for plan "${planId}" (expected ${plan.priceLabel}). Please contact support.`
    );
  }

  const endpoints = [
    '/api/create-checkout-session',
    'https://us-central1-resumora-live.cloudfunctions.net/createCheckoutSession',
  ];

  let payload = null;
  let lastError = null;
  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'omit',
        body: JSON.stringify({
          planId,
          priceId,
          expectedCents,
          firebaseUid,
          ...(attribution ? { attribution } : {}),
          marketingConsent: hasCookieConsent(),
          successUrl: `${origin}/checkout-success?session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${origin}/pricing?checkout=canceled&plan=${encodeURIComponent(planId)}`,
        }),
      });
      payload = await res.json().catch(() => ({}));
      if (res.ok) break;
      lastError = payload.error || `Checkout session failed (${res.status})`;
      payload = null;
    } catch (err) {
      lastError = err?.message || 'Network error creating checkout session';
      payload = null;
    }
  }

  if (payload?.url) {
    window.location.assign(payload.url);
    return {
      redirected: true,
      planId,
      priceId,
      sessionId: payload.sessionId || null,
      via: 'session_url',
    };
  }

  if (payload?.sessionId) {
    const stripe = await getStripe();
    if (!stripe) throw new Error('Checkout failed to initialize.');
    const { error } = await stripe.redirectToCheckout({ sessionId: payload.sessionId });
    if (error) throw new Error(error.message || 'Checkout redirect failed.');
    return {
      redirected: true,
      planId,
      priceId,
      sessionId: payload.sessionId,
      via: 'redirectToCheckout',
    };
  }

  throw new Error(
    lastError || `Checkout unavailable for plan "${planId}" (expected ${plan.priceLabel}).`
  );
}

import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { trackPurchase } from '../lib/analytics.js';

type Verification = {
  verified: boolean;
  reason?: string;
  transactionId?: string;
  amount?: number;
  currency?: string;
  planId?: string;
  paymentStatus?: string;
};

type PageState = 'idle' | 'verifying' | 'verified' | 'pending' | 'error';

/**
 * Verified purchase confirmation page.
 * The purchase conversion is fired ONLY after /api/verify-checkout-session
 * validates the Stripe Checkout Session server-side (paid status + owner UID)
 * and returns the actual transaction ID, amount and currency.
 */
export default function CheckoutSuccessPage() {
  const [params] = useSearchParams();
  const sessionId = String(params.get('session_id') || '').trim();
  const { user, loading } = useAuth();
  const [state, setState] = useState<PageState>('idle');
  const [details, setDetails] = useState<Verification | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const trackedRef = useRef(false);

  useEffect(() => {
    if (loading) return;
    if (!sessionId) {
      setState('error');
      setError('Missing checkout session reference.');
      return;
    }
    if (!user) {
      setState('pending');
      return;
    }
    let cancelled = false;
    setState('verifying');
    setError('');
    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/verify-checkout-session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ sessionId }),
        });
        const data = (await res.json().catch(() => ({}))) as Verification & { error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setState('error');
          setError(data.error || 'Unable to verify this payment.');
          return;
        }
        if (data.verified === true && data.transactionId) {
          setDetails(data);
          setState('verified');
          if (!trackedRef.current) {
            trackedRef.current = true;
            trackPurchase({
              transactionId: data.transactionId,
              planLabel: data.planId || 'plan',
              amountUsd: Number(data.amount) || 0,
              currency: data.currency || 'USD',
            });
          }
          return;
        }
        setDetails(data);
        setState('pending');
      } catch {
        if (!cancelled) {
          setState('error');
          setError('Payment verification failed. Please try again.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loading, user, sessionId, attempt]);

  return (
    <main className="app-main page-content">
      <section className="panel" aria-live="polite">
        {state === 'verifying' || state === 'idle' || loading ? (
          <>
            <h1>Verifying your payment</h1>
            <p role="status">Please wait while we confirm your purchase with Stripe.</p>
          </>
        ) : null}

        {state === 'verified' && details ? (
          <>
            <h1>Payment confirmed</h1>
            <p role="status">
              Thank you! Your purchase is verified. Amount: $
              {Number(details.amount || 0).toFixed(2)} {details.currency || 'USD'}
              {details.planId ? ` · Plan: ${details.planId}` : ''}.
            </p>
            <p>
              Transaction ID: <code>{details.transactionId}</code>
            </p>
            <p>
              <Link
                className="btn-primary"
                to={`/resume-studio?session_id=${encodeURIComponent(sessionId)}`}
              >
                Continue to Resume Studio
              </Link>
            </p>
          </>
        ) : null}

        {state === 'pending' && !user ? (
          <>
            <h1>Sign in to confirm your purchase</h1>
            <p>
              Please sign in with the account used at checkout so we can securely verify your
              payment.
            </p>
            <p>
              <Link
                className="btn-primary"
                to={`/login?from=${encodeURIComponent(
                  `/checkout-success?session_id=${sessionId}`
                )}`}
              >
                Sign in
              </Link>
            </p>
          </>
        ) : null}

        {state === 'pending' && user ? (
          <>
            <h1>Payment still processing</h1>
            <p>
              We could not confirm your payment yet. If you just completed checkout, wait a few
              seconds and retry.
            </p>
            <p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => setAttempt((n) => n + 1)}
              >
                Retry verification
              </button>
            </p>
          </>
        ) : null}

        {state === 'error' ? (
          <>
            <h1>Unable to confirm payment</h1>
            <p role="alert">{error}</p>
          </>
        ) : null}
      </section>
    </main>
  );
}

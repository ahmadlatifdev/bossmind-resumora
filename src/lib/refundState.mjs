/**
 * Select the receipt that belongs to the verified current purchase.
 * 1. The server-preview `chargeId` is authoritative (exact match).
 * 2. Otherwise prefer the most recent succeeded (non-refunded) charge receipt.
 * 3. Never fall back to a refunded/partial historical charge receipt.
 */
export function selectCurrentReceipt(payments, verifiedChargeId = null) {
  const list = Array.isArray(payments) ? payments.filter((p) => p && p.receipt_url) : [];
  if (verifiedChargeId) {
    const exact = list.find((p) => p.id === verifiedChargeId);
    if (exact) return exact;
  }
  const succeeded = list.filter((p) => String(p.status || '') === 'succeeded');
  if (!succeeded.length) return null;
  return succeeded
    .slice()
    .sort((a, b) => new Date(b.created || 0).getTime() - new Date(a.created || 0).getTime())[0];
}

/**
 * Refund button state engine - pure, unit-testable.
 * Determines the customer-visible refund control from verified server inputs.
 * NEVER fabricates amounts or exposes raw errors.
 */
export function refundButtonState({
  hasActivePaidPlan = false,
  eligible = null, // null = verification not yet complete
  verificationUnavailable = false,
  refundCents = 0,
  refunds = [], // verified refund history
  paymentStatus = '',
}) {
  if (!hasActivePaidPlan) {
    return { state: 'no_plan', labelKey: 'refund.state.noPlan', disabled: true };
  }
  const anyRefund = Array.isArray(refunds) && refunds.length > 0;
  const lastRefund = anyRefund ? refunds[refunds.length - 1] : null;
  const processing = lastRefund && ['pending', 'processing'].includes(String(lastRefund.status || ''));
  // A COMPLETED refund record may be partial — full-refund state derives from
  // the remaining balance/payment status, never from a completed record alone.
  const fullyRefunded = paymentStatus === 'refunded' || refundCents <= 0;
  const partialAvailable = anyRefund && !fullyRefunded && refundCents > 0;

  if (verificationUnavailable) {
    return { state: 'retry', labelKey: 'refund.state.retryVerification', disabled: false };
  }
  if (eligible === null) {
    return { state: 'verifying', labelKey: 'refund.state.verifying', disabled: true };
  }
  if (!eligible) {
    return {
      state: fullyRefunded ? 'refunded' : 'ineligible',
      labelKey: fullyRefunded ? 'refund.state.viewDetails' : 'refund.state.viewEligibility',
      disabled: true,
    };
  }
  if (processing) {
    return { state: 'processing', labelKey: 'refund.state.track', disabled: false };
  }
  if (fullyRefunded) {
    return { state: 'refunded', labelKey: 'refund.state.viewDetails', disabled: true };
  }
  if (partialAvailable) {
    return { state: 'partial', labelKey: 'refund.state.remaining', disabled: false };
  }
  return { state: 'eligible', labelKey: 'refund.state.request', disabled: false };
}

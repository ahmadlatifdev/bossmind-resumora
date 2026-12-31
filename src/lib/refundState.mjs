// Only a unique match for the verified purchase can provide its receipt.
export function selectCurrentReceipt(payments, verifiedChargeId = null) {
  if (!Array.isArray(payments) || typeof verifiedChargeId !== 'string' || !verifiedChargeId.trim())
    return null;
  const matches = payments.filter((payment) => payment?.id === verifiedChargeId);
  return matches.length === 1 && matches[0].receipt_url ? matches[0] : null;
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

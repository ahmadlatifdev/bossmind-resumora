/**
 * Refund Policy — focused refund disclosure for the Resumora platform.
 * Consistent with the "One-Time Payments and Refund Policy" section of the
 * Terms of Service.
 *
 * NOTE: This is a working draft intended for review by qualified counsel.
 */

import type { ReactNode } from 'react';

const CONTACT_EMAIL = 'bossmind369@gmail.com';
const COMPANY = 'Resumora';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-semibold mt-8 mb-3 tracking-wide">{title}</h2>
      <div className="space-y-3 text-sm opacity-90 leading-relaxed">{children}</div>
    </section>
  );
}

export default function RefundPolicy() {
  return (
    <section className="legal-page max-w-3xl mx-auto px-4 py-12 text-left">
      <h1 className="v6-heading text-3xl md:text-4xl mb-2">Refund Policy</h1>
      <p className="text-sm opacity-70 mb-6">Last updated: December 17, 2026</p>

      <p className="text-sm opacity-90 leading-relaxed">
        This Refund Policy explains how refunds work for purchases made on the {COMPANY} Service
        (resumora.net). It is part of, and should be read together with, our Terms of Service.
      </p>

      <Section title="1. One-Time Payments">
        <p>
          Our plans are sold as <strong>one-time payments</strong> and are <strong>not</strong>{' '}
          auto-renewing subscriptions. You will not be charged on a recurring basis for a one-time
          plan.
        </p>
      </Section>

      <Section title="2. Refunds">
        <p>
          Refunds are offered at our discretion and, where applicable, as required by applicable
          consumer-protection law. Because our services involve digital content that is delivered or
          made available immediately upon purchase, we generally do not provide refunds once the
          relevant service has been delivered or substantially performed.
        </p>
        <p>
          To request a refund, contact us at{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>{' '}
          with your account email and order details. Any refund we issue will be credited to the
          original payment method.
        </p>
        <p>
          This Refund Policy does not limit any refund rights you may have that cannot be waived
          under applicable law.
        </p>
      </Section>

      <Section title="3. Contact Us">
        <p>
          Questions about this Refund Policy? Email us at{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </Section>
    </section>
  );
}

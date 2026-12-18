/**
 * Cookie Policy — focused cookie/consent disclosure for the Resumora platform.
 * Consistent with src/lib/consent.js + src/components/CookieConsent.tsx
 * (non-essential analytics is gated on consent and disabled by default).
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

export default function CookiePolicy() {
  return (
    <section className="legal-page max-w-3xl mx-auto px-4 py-12 text-left">
      <h1 className="v6-heading text-3xl md:text-4xl mb-2">Cookie Policy</h1>
      <p className="text-sm opacity-70 mb-6">Last updated: December 17, 2026</p>

      <p className="text-sm opacity-90 leading-relaxed">
        This Cookie Policy explains how {COMPANY} (&ldquo;we&rdquo;, &ldquo;our&rdquo;,
        &ldquo;us&rdquo;) uses cookies and similar technologies on resumora.net (the
        &ldquo;Service&rdquo;), and the choices you have. It is part of, and should be read together
        with, our Privacy Policy.
      </p>

      <Section title="1. What Cookies Are">
        <p>
          Cookies are small text files stored on your device when you visit a website. Similar
          technologies include local storage and pixels. They help the Service recognize your
          device, remember your preferences, keep you signed in, and understand how the Service is
          used.
        </p>
      </Section>

      <Section title="2. Essential Cookies">
        <p>
          These are strictly necessary for the Service to function and are always enabled. They
          include cookies and local storage used to keep you signed in (authentication), to secure
          your session, and to process checkout through our payment provider (Stripe). Essential
          cookies do not require your consent and cannot be disabled.
        </p>
      </Section>

      <Section title="3. Non-Essential Cookies (Analytics)">
        <p>
          Non-essential cookies and similar technologies (such as analytics) are used only to
          understand aggregate usage and improve the Service. They are{' '}
          <strong>disabled by default</strong> and are enabled only after you provide consent via
          the cookie banner. You may withdraw or change your consent at any time.
        </p>
      </Section>

      <Section title="4. Managing Your Choices">
        <p>
          You can accept or decline non-essential cookies through the cookie banner shown on the
          Service. You can also control and delete cookies through your browser settings. Disabling
          non-essential cookies will not affect the core functionality of the Service, including
          sign-in and checkout.
        </p>
      </Section>

      <Section title="5. Third-Party Technologies">
        <p>
          Some essential functionality is provided by third parties (for example, payment processing
          by Stripe). These providers may set their own cookies or similar technologies that are
          necessary to provide those services. Our Privacy Policy describes how we share information
          with these providers.
        </p>
      </Section>

      <Section title="6. Changes to This Policy">
        <p>
          We may update this Cookie Policy from time to time. Material changes will be posted on
          this page with an updated &ldquo;Last updated&rdquo; date.
        </p>
      </Section>

      <Section title="7. Contact Us">
        <p>
          Questions about this Cookie Policy? Email us at{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </Section>
    </section>
  );
}

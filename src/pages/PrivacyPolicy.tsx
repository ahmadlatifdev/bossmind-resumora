/**
 * Privacy Policy — comprehensive policy for a global AI SaaS platform.
 * Frameworks: PIPEDA (Canada), GDPR (EU/UK), CCPA/CPRA (California),
 * Quebec Law 25 (privacy officer, portability, incident notification).
 *
 * NOTE: This is a working draft intended for review by qualified counsel in
 * Ontario (Canada), the United States, and the European Union before reliance.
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

export default function PrivacyPolicy() {
  return (
    <section className="legal-page max-w-3xl mx-auto px-4 py-12 text-left">
      <h1 className="v6-heading text-3xl md:text-4xl mb-2">Privacy Policy</h1>
      <p className="text-sm opacity-70 mb-6">Last updated: December 14, 2026</p>

      <p className="text-sm opacity-90 leading-relaxed">
        {COMPANY} (&ldquo;we&rdquo;, &ldquo;our&rdquo;, &ldquo;us&rdquo;) respects your privacy.
        This Privacy Policy explains what personal information we collect, how we use and disclose
        it, and the rights you have. It is designed to comply with applicable data protection laws,
        including the Personal Information Protection and Electronic Documents Act (
        <strong>PIPEDA</strong>, Canada), the EU/UK General Data Protection Regulation (
        <strong>GDPR</strong>), the California Consumer Privacy Act and California Privacy Rights
        Act (<strong>CCPA/CPRA</strong>), and Quebec&rsquo;s <strong>Law 25</strong> (An Act
        respecting the protection of personal information in the private sector).
      </p>

      <Section title="1. Information We Collect">
        <p>
          <strong>Account information</strong> — name, email address, and authentication identifiers
          when you create an account or sign in.
        </p>
        <p>
          <strong>Usage information</strong> — pages visited, features used, and interactions with
          the platform, collected via cookies and analytics.
        </p>
        <p>
          <strong>Content you provide</strong> — resumes, cover letters, and other documents and
          text you upload or create on the platform (&ldquo;Your Content&rdquo;).
        </p>
        <p>
          <strong>Payment information</strong> — billing details processed by our payment provider
          (Stripe). We do not store full card numbers on our servers.
        </p>
        <p>
          <strong>Communications</strong> — messages you send to us, including support requests.
        </p>
      </Section>

      <Section title="2. How We Use Your Information">
        <p>To provide, operate, maintain, and improve the platform and its AI features.</p>
        <p>To process payments and manage your plan.</p>
        <p>
          To send service communications, including password resets, receipts, and security notices.
        </p>
        <p>To personalize your experience and provide customer support.</p>
        <p>
          To maintain the security and integrity of the platform and to prevent fraud and abuse.
        </p>
        <p>
          To develop and improve our AI models using{' '}
          <strong>anonymized, aggregated, or de-identified</strong> data only.
        </p>
      </Section>

      <Section title="3. Legal Bases for Processing (GDPR / UK GDPR)">
        <p>
          <strong>Performance of a contract</strong> — to deliver the services you request.
        </p>
        <p>
          <strong>Legitimate interests</strong> — to secure the platform, prevent fraud, and improve
          our products, balanced against your rights and freedoms.
        </p>
        <p>
          <strong>Consent</strong> — where required, such as for non-essential cookies and marketing
          communications, which you may withdraw at any time.
        </p>
        <p>
          <strong>Legal obligation</strong> — to comply with applicable law and respond to lawful
          requests.
        </p>
      </Section>

      <Section title="4. Cookies and Similar Technologies">
        <p>
          We use cookies and similar technologies for essential functionality, analytics, and
          performance. Non-essential cookies are only enabled with your consent, which you can
          manage or withdraw at any time via the cookie banner and your browser settings.
        </p>
      </Section>

      <Section title="5. Sharing and Third-Party Providers">
        <p>
          We share personal information only with service providers who help us operate the platform
          (for example, payment processing via Stripe, hosting, AI model providers, email delivery,
          and analytics) and only to the extent necessary for them to perform those services. These
          providers are bound by contractual obligations to process personal information only on our
          instructions and to protect it appropriately. We do not sell your personal information,
          and we do not share it for cross-context behavioral advertising.
        </p>
      </Section>

      <Section title="6. Third-Party Advertising (Google AdSense)">
        <p>
          When enabled, we may display advertising served by Google AdSense and other third-party
          advertising partners. These partners may use cookies, web beacons, and similar
          technologies to collect information about your visits to this and other websites in order
          to serve personalized or non-personalized ads and to measure ad performance. This
          advertising data is processed by the ad partner and is not combined with your Resumora
          account or payment information.
        </p>
        <p>
          Advertising is served <strong>only when enabled</strong> and only on content pages.
          Resumora does not currently display third-party advertising; this section applies once
          AdSense advertising is activated.
        </p>
        <p>You can opt out of personalized advertising and manage your ad preferences at:</p>
        <p>
          <strong>Google Ads Settings</strong>:{' '}
          <a
            className="underline"
            href="https://adssettings.google.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            https://adssettings.google.com
          </a>
        </p>
        <p>
          <strong>Digital Advertising Alliance (US/Canada)</strong>:{' '}
          <a
            className="underline"
            href="https://aboutads.info"
            target="_blank"
            rel="noopener noreferrer"
          >
            https://aboutads.info
          </a>
        </p>
        <p>
          <strong>European Interactive Digital Advertising Alliance (EU)</strong>:{' '}
          <a
            className="underline"
            href="https://youronlinechoices.eu"
            target="_blank"
            rel="noopener noreferrer"
          >
            https://youronlinechoices.eu
          </a>
        </p>
        <p>
          Where required, non-essential advertising cookies are set only with your consent via the
          cookie banner, which you can manage or withdraw at any time.
        </p>
      </Section>

      <Section title="7. Data Ownership and Data Processing Addendum">
        <p>
          <strong>Your data is yours.</strong> You retain full ownership of Your Content. Where we
          process personal data on your behalf, we act as a data processor and you remain the data
          controller. Our data-processing terms are set out in this Policy and, where applicable, a
          separately executed Data Processing Addendum (DPA), which includes the Standard
          Contractual Clauses (SCCs) where required for international transfers.
        </p>
      </Section>

      <Section title="8. International Data Transfers">
        <p>
          Your information may be processed in countries outside your own, including Canada and the
          United States. Where we transfer personal information across borders, we rely on
          appropriate safeguards as required by law, such as the EU Standard Contractual Clauses,
          adequacy decisions, or other recognized transfer mechanisms.
        </p>
      </Section>

      <Section title="9. Data Retention">
        <p>
          We retain personal information for as long as necessary to provide the services, comply
          with legal, accounting, and security obligations, and resolve disputes, after which it is
          deleted or anonymized. You may request deletion of Your Content as described below.
        </p>
      </Section>

      <Section title="10. Your Rights">
        <p>Depending on your jurisdiction, you may have the right to:</p>
        <p>
          <strong>Access</strong> your personal information and receive a copy;
        </p>
        <p>
          <strong>Rectify</strong> inaccurate or incomplete information;
        </p>
        <p>
          <strong>Erase</strong> your personal information (&ldquo;right to be forgotten&rdquo;);
        </p>
        <p>
          <strong>Restrict or object</strong> to certain processing;
        </p>
        <p>
          <strong>Data portability</strong> — receive your personal information in a structured,
          commonly used, and machine-readable format (GDPR and Quebec Law 25);
        </p>
        <p>
          <strong>Withdraw consent</strong> where processing is based on consent.
        </p>
        <p>
          California residents additionally have the right to know the categories and specific
          pieces of personal information we collect, to request deletion, and to opt out of the
          &ldquo;sale&rdquo; or &ldquo;sharing&rdquo; of personal information (we do not sell or
          share personal information as defined under the CCPA/CPRA). We will not discriminate
          against you for exercising your rights.
        </p>
        <p>
          To exercise any right, contact us at{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          . We will respond within the timeframes required by applicable law. We may need to verify
          your identity before fulfilling certain requests.
        </p>
      </Section>

      <Section title="11. Privacy Officer and Contact (Quebec Law 25)">
        <p>
          In accordance with Quebec Law 25, we have designated a privacy officer responsible for the
          protection of personal information. You may contact the privacy officer with any
          questions, requests, or complaints regarding the handling of your personal information at{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          . We maintain an incident log and, where a confidentiality incident presents a risk of
          serious harm, we will notify the affected individuals and the Commission d&rsquo;accès à
          l&rsquo;information (CAI) as required by law.
        </p>
      </Section>

      <Section title="12. Children's Privacy">
        <p>
          The platform is not directed to children under 16, and we do not knowingly collect
          personal information from children. If you believe a child has provided us personal
          information, please contact us and we will take steps to delete it.
        </p>
      </Section>

      <Section title="13. Changes to This Policy">
        <p>
          We may update this Privacy Policy from time to time. Material changes will be posted on
          this page with an updated &ldquo;Last updated&rdquo; date, and we will provide additional
          notice where required by law.
        </p>
      </Section>

      <Section title="14. Contact Us">
        <p>
          Questions about this policy, or requests to exercise your rights? Email our privacy
          officer at{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </Section>
    </section>
  );
}

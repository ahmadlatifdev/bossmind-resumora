/**
 * Terms of Service — comprehensive terms for a global AI SaaS platform.
 * Governing law: Ontario, Canada. Privacy frameworks: PIPEDA (Canada),
 * GDPR (EU/UK), CCPA/CPRA (California), Quebec Law 25.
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

export default function TermsOfService() {
  return (
    <section className="legal-page max-w-3xl mx-auto px-4 py-12 text-left">
      <h1 className="v6-heading text-3xl md:text-4xl mb-2">Terms of Service</h1>
      <p className="text-sm opacity-70 mb-6">Last updated: December 14, 2026</p>

      <p className="text-sm opacity-90 leading-relaxed">
        These Terms of Service (&ldquo;Terms&rdquo;) govern your access to and use of the {COMPANY}
        platform, including resumora.net and all related services, features, software, and content
        (collectively, the &ldquo;Service&rdquo;). These Terms form a binding legal agreement
        between you (&ldquo;you&rdquo; or &ldquo;User&rdquo;) and {COMPANY} (&ldquo;{COMPANY}
        &rdquo;, &ldquo;we&rdquo;, &ldquo;our&rdquo;, or &ldquo;us&rdquo;). By creating an account,
        checking an agreement box, or otherwise accessing or using the Service, you confirm that you
        have read, understood, and agree to be bound by these Terms and our Privacy Policy. If you
        do not agree, do not access or use the Service.
      </p>

      <Section title="1. Acceptance of Terms and Electronic Agreement">
        <p>
          By clicking &ldquo;I agree&rdquo; (or a similar consent control), creating an account, or
          using the Service, you enter into a binding contract with us. You represent that you are
          at least 16 years old (or the minimum age of digital consent in your jurisdiction, if
          higher) and that you have the legal capacity to enter into these Terms. Your electronic
          acceptance has the same legal effect as a handwritten signature.
        </p>
      </Section>

      <Section title="2. Description of Service">
        <p>
          {COMPANY} provides artificial-intelligence-assisted tools to create, edit, and manage
          resumes, cover letters, and related career documents, including premium features available
          through paid plans. The Service may change over time, and we may add, modify, or remove
          features at our discretion.
        </p>
      </Section>

      <Section title="3. Accounts and Security">
        <p>
          You are responsible for maintaining the confidentiality of your account credentials and
          for all activity that occurs under your account. You agree to provide accurate and current
          information and to notify us immediately of any unauthorized use of your account. We are
          not liable for losses arising from unauthorized access to your account where you have
          failed to safeguard your credentials.
        </p>
      </Section>

      <Section title="4. Use of Artificial Intelligence; AI Disclosure">
        <p>
          <strong>AI Disclosure.</strong> The Service uses artificial intelligence and
          machine-learning technologies (including large language models such as Google Gemini and
          our &ldquo;Hermes&rdquo; assistant) to generate, summarize, and suggest content. You
          acknowledge and agree that:
        </p>
        <p>
          AI-generated outputs may be <strong>inaccurate, incomplete, outdated, or biased</strong>,
          and may reflect the limitations of the underlying models and training data.
        </p>
        <p>
          The Service is a drafting aid and does <strong>not</strong> constitute legal, financial,
          tax, medical, immigration, employment, or other professional advice. You should
          independently review all AI-generated content and consult a qualified professional where
          appropriate before relying on it for any significant decision.
        </p>
        <p>
          You are solely responsible for reviewing, verifying, and correcting any AI-generated
          content before use, and for ensuring that your final documents are truthful and accurate.
        </p>
      </Section>

      <Section title="5. No Guarantee of Outcome; DISCLAIMER">
        <p className="uppercase font-semibold">
          THE SERVICE IS PROVIDED &ldquo;AS IS&rdquo; AND &ldquo;AS AVAILABLE&rdquo;, WITHOUT
          WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING WITHOUT LIMITATION THE IMPLIED
          WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE, AND
          NON-INFRINGEMENT. WE DO NOT GUARANTEE THAT YOUR USE OF THE SERVICE WILL RESULT IN JOB
          INTERVIEWS, EMPLOYMENT, JOB OFFERS, CAREER ADVANCEMENT, SALARY INCREASES, OR ANY OTHER
          SPECIFIC OUTCOME. ANY DECISIONS YOU MAKE BASED ON THE SERVICE ARE MADE AT YOUR OWN RISK.
        </p>
      </Section>

      <Section title="6. Intellectual Property">
        <p>
          <strong>Your content.</strong> You retain all right, title, and interest in the resumes,
          cover letters, documents, and other content you upload to or create using the Service
          (&ldquo;Your Content&rdquo;). Nothing in these Terms transfers ownership of Your Content
          to us.
        </p>
        <p>
          <strong>Our platform.</strong> The Service, including all software, algorithms, models,
          source code, designs, trademarks, and other intellectual property (excluding Your
          Content), is owned by {COMPANY} and its licensors and is protected by applicable
          intellectual property laws. We grant you a limited, non-exclusive, non-transferable,
          revocable license to access and use the Service solely for your personal, non-commercial
          use in accordance with these Terms.
        </p>
        <p>
          <strong>Improving our models.</strong> We may use{' '}
          <strong>anonymized, aggregated, or de-identified</strong> data derived from your use of
          the Service to improve, train, and develop our AI models, products, and services. We will
          not use Your Content in a manner that identifies you personally without your consent,
          except as described in our Privacy Policy.
        </p>
      </Section>

      <Section title="7. Payments, Fees, and Taxes">
        <p>
          <strong>Payment processing.</strong> All payments are processed securely by{' '}
          <strong>Stripe</strong>. We do not store full payment card details on our servers. By
          purchasing a plan, you agree to Stripe&rsquo;s terms of service and authorize Stripe to
          process your payment.
        </p>
        <p>
          <strong>Currency.</strong> All prices are quoted and charged in{' '}
          <strong>United States dollars (USD)</strong>. If you pay using a card denominated in
          another currency, your card issuer may apply its own exchange rate and fees, for which we
          are not responsible.
        </p>
        <p>
          <strong>Taxes.</strong> You are responsible for any applicable taxes, including value
          added tax (VAT), goods and services tax (GST), harmonized sales tax (HST), provincial or
          state sales tax, or similar charges, levied in connection with your purchase, based on
          your location and the tax rules in effect at the time of purchase. Where required by law,
          such taxes may be added to the purchase price at checkout.
        </p>
      </Section>

      <Section title="8. One-Time Payments and Refund Policy">
        <p>
          <strong>One-time payments.</strong> Our plans are sold as{' '}
          <strong>one-time payments</strong> and are <strong>not</strong> auto-renewing
          subscriptions. You will not be charged on a recurring basis for a one-time plan.
        </p>
        <p>
          <strong>Refunds.</strong> Refunds are offered at our discretion and, where applicable, as
          required by applicable consumer-protection law. Because our services involve digital
          content that is delivered or made available immediately upon purchase, we generally do not
          provide refunds once the relevant service has been delivered or substantially performed.
          To request a refund, contact us at{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>{' '}
          with your account email and order details. Any refund we issue will be credited to the
          original payment method. This Refund Policy does not limit any refund rights you may have
          that cannot be waived under applicable law.
        </p>
      </Section>

      <Section title="9. Subscriptions and Auto-Renewal (Future Feature)">
        <p>
          We currently offer only one-time purchases. If we introduce subscription or auto-renewing
          plans in the future, we will provide clear and conspicuous disclosures of the recurring
          nature of the charges, the amount, the billing frequency, and the cancellation method
          before you are charged. We will provide an easy, online cancellation mechanism, and, to
          the extent applicable, we will comply with the United States Federal Trade
          Commission&rsquo;s &ldquo;Click-to-Cancel&rdquo; rule and applicable state auto-renewal
          laws (including California and New York). You will always be able to cancel before the
          next billing cycle to avoid further charges.
        </p>
      </Section>

      <Section title="10. Acceptable Use">
        <p>You agree not to misuse the Service, including by attempting to:</p>
        <p>Violate any applicable law, regulation, or third-party right;</p>
        <p>
          Upload, post, or transmit unlawful, infringing, defamatory, obscene, or malicious content;
        </p>
        <p>Interfere with, disrupt, or attempt to gain unauthorized access to the Service;</p>
        <p>
          Reverse-engineer, decompile, or extract the source code or models underlying the Service,
          except as expressly permitted by law;
        </p>
        <p>
          Use automated systems (bots, scrapers, or similar) to access the Service in a manner that
          imposes an unreasonable load on our infrastructure.
        </p>
      </Section>

      <Section title="11. Privacy and Data Processing">
        <p>
          Our collection, use, and disclosure of personal information is governed by our Privacy
          Policy, which is incorporated by reference into these Terms. We process personal
          information in accordance with applicable data protection laws, including:
        </p>
        <p>
          <strong>PIPEDA</strong> (Personal Information Protection and Electronic Documents Act,
          Canada);
        </p>
        <p>
          <strong>GDPR</strong> (EU/UK General Data Protection Regulation);
        </p>
        <p>
          <strong>CCPA/CPRA</strong> (California Consumer Privacy Act / California Privacy Rights
          Act);
        </p>
        <p>
          <strong>Quebec Law 25</strong> (An Act respecting the protection of personal information
          in the private sector), including the designation of a privacy officer, data portability,
          and incident-notification obligations.
        </p>
        <p>
          <strong>Data Processing Addendum.</strong> Where we act as a data processor on your
          behalf, the data-processing terms set out in our Privacy Policy (and any separately
          executed Data Processing Addendum) apply. You retain ownership of Your Content and remain
          the data controller of the personal data you upload.
        </p>
      </Section>

      <Section title="12. Limitation of Liability">
        <p>
          To the maximum extent permitted by applicable law, and notwithstanding anything to the
          contrary in these Terms, {COMPANY}&rsquo;s total aggregate liability to you for all claims
          arising out of or relating to these Terms or your use of the Service, whether in contract,
          tort (including negligence), statute, or otherwise, shall not exceed the greater of (a)
          the total amount you actually paid to us for the Service in the twelve (12) months
          immediately preceding the event giving rise to the claim, or (b) one hundred United States
          dollars (USD $100).
        </p>
        <p>
          To the maximum extent permitted by law, in no event shall {COMPANY} (or its officers,
          directors, employees, agents, or affiliates) be liable for any indirect, incidental,
          special, consequential, exemplary, or punitive damages, including lost profits, lost
          revenue, loss of data, or loss of goodwill, even if we have been advised of the
          possibility of such damages. Some jurisdictions do not allow the exclusion or limitation
          of certain damages, so the above limitations may not apply to you to the extent prohibited
          by law.
        </p>
      </Section>

      <Section title="13. Indemnification">
        <p>
          To the maximum extent permitted by law, you agree to indemnify, defend, and hold harmless{' '}
          {COMPANY} and its officers, directors, employees, agents, and affiliates from and against
          any and all claims, liabilities, damages, losses, and expenses (including reasonable
          attorneys&rsquo; fees) arising out of or relating to (a) your use of the Service, (b) your
          violation of these Terms, (c) Your Content, or (d) your violation of any applicable law or
          third-party right.
        </p>
      </Section>

      <Section title="14. Dispute Resolution; Binding Arbitration; Class Action Waiver">
        <p>
          <strong>Informal resolution.</strong> Before initiating any formal dispute, you agree to
          contact us at{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>{' '}
          and attempt to resolve the dispute informally for at least thirty (30) days.
        </p>
        <p>
          <strong>Binding arbitration.</strong> Any dispute not resolved informally shall be
          resolved by binding arbitration, on an individual basis, administered by the{' '}
          <strong>ADR Institute of Canada</strong> under its Arbitration Rules (or, for United
          States residents, the <strong>American Arbitration Association</strong> under its Consumer
          Arbitration Rules). The arbitration shall be conducted in the English language. The
          arbitrator shall apply the substantive law of Ontario, Canada, without regard to
          conflict-of-law principles, and shall have the authority to award the same damages and
          relief as a court. Judgment on the arbitration award may be entered in any court having
          jurisdiction.
        </p>
        <p>
          <strong>Class action waiver.</strong> You and {COMPANY} agree that each may bring claims
          against the other only in an individual capacity and not as a plaintiff or class member in
          any purported class, collective, consolidated, or representative proceeding. You and{' '}
          {COMPANY} expressly waive any right to a jury trial and any right to participate in a
          class action.
        </p>
        <p>
          <strong>Opt-out right.</strong> You may opt out of this binding arbitration and class
          action waiver by sending written notice of your election to opt out to{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>{' '}
          within thirty (30) days of first accepting these Terms. Your notice must include your full
          name, the email address associated with your account, and a clear statement that you wish
          to opt out of arbitration. If you timely opt out, disputes will be resolved in the courts
          of Ontario, Canada.
        </p>
      </Section>

      <Section title="15. Termination">
        <p>
          We may suspend or terminate your access to the Service, in whole or in part, at any time,
          with or without notice, for any violation of these Terms, non-payment, suspected fraud or
          illegal activity, or where required by law. Upon termination, your right to use the
          Service ceases immediately, and we may delete or deactivate your account and Your Content
          in accordance with our data-retention practices and applicable law. Provisions that by
          their nature should survive termination (including intellectual property, disclaimers,
          limitation of liability, indemnification, and dispute resolution) will survive.
        </p>
      </Section>

      <Section title="16. Governing Law and Jurisdiction">
        <p>
          These Terms and any dispute arising out of or relating to them shall be governed by and
          construed in accordance with the laws of the <strong>Province of Ontario, Canada</strong>,
          and the federal laws of Canada applicable therein, without regard to any conflict-of-law
          principles that would require the application of another jurisdiction&rsquo;s laws. This
          choice of law applies to all users, wherever located. Subject to the arbitration provision
          above, you and {COMPANY} submit to the exclusive jurisdiction of the courts of Ontario,
          Canada.
        </p>
      </Section>

      <Section title="17. Changes to These Terms">
        <p>
          We may modify these Terms from time to time. We will provide reasonable notice of material
          changes by posting the updated Terms on this page and updating the &ldquo;Last
          updated&rdquo; date. For material changes, we may also provide notice via the Service or
          email. Your continued use of the Service after the effective date of changes constitutes
          acceptance of the revised Terms. If you do not agree to the revised Terms, you must stop
          using the Service.
        </p>
      </Section>

      <Section title="18. Contact Us">
        <p>
          Questions about these Terms? Contact our privacy officer / support team at{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </Section>
    </section>
  );
}

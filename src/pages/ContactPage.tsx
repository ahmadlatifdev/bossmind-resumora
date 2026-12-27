/** Contact / support page - real contact info for AdSense content signals. */
import { Link } from 'react-router-dom';

const CONTACT_EMAIL = 'bossmind369@gmail.com';

export default function ContactPage() {
  return (
    <section className="legal-page max-w-3xl mx-auto px-4 py-12 text-left">
      <h1 className="v6-heading text-3xl md:text-4xl mb-2">Contact &amp; Support</h1>
      <p className="text-sm opacity-70 mb-6">How to reach us</p>

      <div className="space-y-4 text-sm opacity-90 leading-relaxed">
        <p>
          The fastest way to get help is email. Send your question to{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>{' '}
          and include the email address on your Resumora account so we can help you faster.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">What we can help with</h2>
        <ul className="list-disc list-inside space-y-2">
          <li>Billing and refund questions</li>
          <li>Account access and sign-in issues</li>
          <li>Questions about resume tailoring, ATS, or the plans</li>
          <li>Privacy and data requests</li>
        </ul>

        <h2 className="text-xl font-semibold mt-8 mb-3">Before you write</h2>
        <p>
          Many questions are already answered in our{' '}
          <Link className="underline" to="/faq">
            FAQ
          </Link>
          . For questions about how we handle your data, read the{' '}
          <Link className="underline" to="/privacy">
            Privacy Policy
          </Link>
          . For purchase and cancellation terms, see the{' '}
          <Link className="underline" to="/refund-policy">
            Refund Policy
          </Link>
          .
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">Response time</h2>
        <p>
          We typically respond within one business day. Support requests are processed in the order
          they are received.
        </p>
      </div>
    </section>
  );
}

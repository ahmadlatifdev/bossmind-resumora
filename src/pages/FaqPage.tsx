/** FAQ page - substantive answers for AdSense content signals. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

const CONTACT_EMAIL = 'bossmind369@gmail.com';

function Q({ q, children }: { q: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <h2 className="text-base font-semibold mt-6 mb-1">{q}</h2>
      <div className="text-sm opacity-90 leading-relaxed">{children}</div>
    </div>
  );
}

export default function FaqPage() {
  return (
    <section className="legal-page max-w-3xl mx-auto px-4 py-12 text-left">
      <h1 className="v6-heading text-3xl md:text-4xl mb-2">Frequently Asked Questions</h1>
      <p className="text-sm opacity-70 mb-6">Answers to the most common questions about Resumora</p>

      <Q q="Does Resumora copy the job description?">
        <p>
          No. Resumora does not copy or plagiarize the posting. It aligns your <em>existing</em>{' '}
          experience with the job's language - using the same nouns and verbs the employer uses -
          while keeping every claim grounded in work you actually did. Nothing is invented or
          fabricated. Read{' '}
          <Link className="underline" to="/blog/how-to-tailor-resume-to-job-description">
            how to tailor a resume without copying
          </Link>
          .
        </p>
      </Q>

      <Q q="Is the output ATS-safe?">
        <p>
          Yes. Resumora produces single-column, standard-heading, parser-friendly content that
          applicant tracking systems can read cleanly. See the{' '}
          <Link className="underline" to="/blog/ats-resume-checklist-2026">
            ATS resume checklist
          </Link>{' '}
          for the exact formatting rules.
        </p>
      </Q>

      <Q q="Which languages are supported?">
        <p>
          English, French, and Spanish. You can generate and tailor your resume and cover letter in
          any of the three, which is especially useful for bilingual job markets such as Quebec and
          Catalonia. See our guide to the{' '}
          <Link className="underline" to="/blog/resume-tailoring-french-spanish-job-markets">
            French and Spanish job markets
          </Link>
          .
        </p>
      </Q>

      <Q q="Is this a subscription? Can I cancel?">
        <p>
          No subscription. Resumora is a <strong>one-time payment</strong> - you pay once for your
          plan and keep access. If you are not satisfied, our{' '}
          <Link className="underline" to="/refund-policy">
            refund policy
          </Link>{' '}
          covers eligible refund requests within the stated window.
        </p>
      </Q>

      <Q q="What does the LAUNCH20 code do?">
        <p>
          <strong>LAUNCH20</strong> gives 20% off your plan for the first 20 customers. Enter it at
          checkout to apply the discount (Basic $29 becomes $23.20, Pro $49 becomes $39.20, Business
          $79 becomes $63.20).
        </p>
      </Q>

      <Q q="How is my data handled?">
        <p>
          Your resume and documents are your own. We process them to generate your content and do
          not sell your personal information. For the full details, read our{' '}
          <Link className="underline" to="/privacy">
            Privacy Policy
          </Link>
          .
        </p>
      </Q>

      <Q q="How do I explain a gap in my work history?">
        <p>
          A career gap is normal, and the best approach is a brief, honest note rather than silence.
          Read{' '}
          <Link className="underline" to="/blog/how-to-explain-career-gap">
            how to explain a career gap
          </Link>{' '}
          for where to put the explanation and how to frame it.
        </p>
      </Q>

      <Q q="Do I still need a cover letter?">
        <p>
          It depends on the role, but a short, specific cover letter still adds value when the fit
          is not obvious. See{' '}
          <Link className="underline" to="/blog/cover-letter-vs-resume">
            cover letter vs resume
          </Link>
          .
        </p>
      </Q>

      <Q q="How do I contact support?">
        <p>
          Email us at{' '}
          <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          , or use the{' '}
          <Link className="underline" to="/contact">
            contact page
          </Link>
          . We respond during business hours.
        </p>
      </Q>
    </section>
  );
}

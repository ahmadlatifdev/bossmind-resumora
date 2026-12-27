/** About page - real company/product description for AdSense content signals. */
import { Link } from 'react-router-dom';

export default function AboutPage() {
  return (
    <section className="legal-page max-w-3xl mx-auto px-4 py-12 text-left">
      <h1 className="v6-heading text-3xl md:text-4xl mb-2">About Resumora</h1>
      <p className="text-sm opacity-70 mb-6">Why we built it, and how it works</p>

      <div className="space-y-4 text-sm opacity-90 leading-relaxed">
        <p>
          Resumora is a resume and cover-letter platform that helps job seekers tailor their
          application to each job description - honestly, without copying the posting and without
          inventing experience. It works in English, French, and Spanish, and it is built for
          professionals who are tired of sending the same generic resume everywhere.
        </p>
        <p>
          The problem we solve is simple: recruiters and applicant tracking systems (ATS) both look
          for evidence that your resume matches the specific role. A generic resume fails that test.
          Resumora takes your real experience and rewrites the relevant bullet points in the
          language of the job posting, so the fit is obvious at a glance - while every claim stays
          grounded in work you actually did.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">How it works</h2>
        <ol className="list-decimal list-inside space-y-2">
          <li>Paste your resume and the job description.</li>
          <li>Resumora identifies the role's key requirements, tools, and keywords.</li>
          <li>
            You get honest, ATS-safe bullet rewrites in English, French, or Spanish - plus a
            tailored cover letter and interview preparation.
          </li>
        </ol>

        <h2 className="text-xl font-semibold mt-8 mb-3">What we stand for</h2>
        <p>
          <strong>Honesty over padding.</strong> We never add skills you do not have, inflate
          titles, or generate fabricated experience. A resume that gets you an interview but falls
          apart under questioning is not a win.
        </p>
        <p>
          <strong>ATS-safe by default.</strong> Single-column, standard headings, clean parsing - so
          your resume survives the screen and reaches a human.
        </p>
        <p>
          <strong>Multilingual by design.</strong> English, French, and Spanish - because the right
          words matter in each market. See our guide to the{' '}
          <Link className="underline" to="/blog/resume-tailoring-french-spanish-job-markets">
            French and Spanish job markets
          </Link>
          .
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">Pricing</h2>
        <p>
          Resumora is a <strong>one-time payment</strong>, not a subscription. Plans start at{' '}
          <strong>$29</strong> (Basic), <strong>$49</strong> (Pro - Best Value), and{' '}
          <strong>$79</strong> (Business). New customers can use code <strong>LAUNCH20</strong> for
          20% off the first 20 users. See{' '}
          <Link className="underline" to="/pricing">
            pricing
          </Link>{' '}
          for details.
        </p>

        <h2 className="text-xl font-semibold mt-8 mb-3">Learn more</h2>
        <p>
          Browse our free{' '}
          <Link className="underline" to="/blog">
            guides
          </Link>{' '}
          on resume tailoring, ATS checklists, career gaps, and cover letters - or read the{' '}
          <Link className="underline" to="/faq">
            FAQ
          </Link>
          .
        </p>
      </div>
    </section>
  );
}

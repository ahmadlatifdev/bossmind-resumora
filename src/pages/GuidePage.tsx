import React from 'react';
import { t } from '../lib/i18n.js';
import { useLangOptional } from '../i18n/LangContext';

/**
 * Client-facing Help Center / User Guide — plain-language, numbered steps.
 * Route: /guide
 */
export default function GuidePage() {
  const { lang } = useLangOptional();
  return (
    <div className="app-main page-content guide-page">
      <h1>{t(lang, 'guide.title')}</h1>
      <p className="lead">{t(lang, 'guide.lead')}</p>

      <section className="panel">
        <h2>1. How to choose a plan</h2>
        <ol>
          <li>
            Go to <a href="/pricing">Pricing</a>.
          </li>
          <li>
            Compare <strong>Basic</strong>, <strong>Pro</strong>, <strong>Business</strong>, and{' '}
            <strong>Enterprise</strong>.
          </li>
          <li>
            Click the plan you want, then <strong>Continue to secure Stripe Checkout</strong>.
          </li>
          <li>Pay with your card — it's a one-time payment, no subscription.</li>
          <li>After payment you'll be taken straight to the Resume Studio.</li>
        </ol>
      </section>

      <section className="panel">
        <h2>2. How to upload your resume</h2>
        <ol>
          <li>
            Open the <a href="/resume-studio">Resume Studio</a>.
          </li>
          <li>
            Click <strong>Choose PDF / DOCX / TXT</strong> (also supports legacy .doc).
          </li>
          <li>Pick your resume file — our AI reads it in about 5 seconds.</li>
          <li>
            Your name, email, phone, summary, experience, education, and skills are filled in
            automatically.
          </li>
          <li>Edit any field that needs a tweak.</li>
        </ol>
      </section>

      <section className="panel">
        <h2>3. How to download your final PDF</h2>
        <ol>
          <li>
            Review the <strong>Structured draft</strong> form.
          </li>
          <li>Make any final edits to your experience, education, and skills.</li>
          <li>
            Click <strong>Review &amp; Generate PDF</strong>.
          </li>
          <li>Your structured resume is saved to your account and downloaded.</li>
        </ol>
      </section>

      <p className="muted">
        Need help? Email <a href="mailto:support@resumora.net">support@resumora.net</a> (24–48
        hours).
      </p>
    </div>
  );
}

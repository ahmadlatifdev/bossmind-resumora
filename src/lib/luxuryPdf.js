/**
 * Luxury PDF download (browser → Resumora Cloud Functions).
 * Auth + subscription-gated; the endpoint streams the PDF directly.
 *
 * Every call requests a FRESH Firebase ID token (getIdToken(true)) so an
 * expired cached token can never cause a spurious 401.
 */
import { auth } from './firebase';

export const LUXURY_PDFS = Object.freeze([
  {
    key: 'resumeTemplates',
    fileName: 'luxury-resume-templates.pdf',
    label: 'Luxury Resume Templates',
  },
  {
    key: 'coverLetterGuide',
    fileName: 'luxury-cover-letter-guide.pdf',
    label: 'Luxury Cover Letter Guide',
  },
  { key: 'careerGuide', fileName: 'luxury-career-guide.pdf', label: 'Luxury Career Guide' },
]);

/** POST the asset name; returns the raw fetch Response (PDF bytes on success). */
export async function fetchLuxuryPdf(fileName) {
  let token = '';
  try {
    token = auth.currentUser ? await auth.currentUser.getIdToken(true) : '';
  } catch {
    token = '';
  }
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/pdf, application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch('/api/luxury-pdf-url', {
    method: 'POST',
    headers,
    body: JSON.stringify({ fileName }),
  });
}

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
    label: 'Generate My Professional Resume',
  },
  {
    key: 'coverLetterGuide',
    fileName: 'luxury-cover-letter-guide.pdf',
    label: 'Generate My Cover Letter',
  },
  {
    key: 'careerGuide',
    fileName: 'luxury-career-guide.pdf',
    label: 'Generate My Career Action Plan',
  },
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

/**
 * Personalized luxury document (resume / cover_letter / career_guide).
 * Fresh token every call; returns the raw Response (PDF bytes on success).
 */
export async function fetchPersonalizedLuxury(asset, inputs = {}, lang = 'en') {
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
  return fetch('/api/luxury-pdf', {
    method: 'POST',
    headers,
    body: JSON.stringify({ asset, inputs, lang }),
  });
}

/** Extract the server-set filename from Content-Disposition. */
export function pdfFilenameFromResponse(res) {
  const cd = res.headers.get('content-disposition') || '';
  const m = cd.match(/filename="([^"]+)"/i);
  return m ? m[1] : 'resumora.pdf';
}

/** Preview the generated personalized TEXT (no download consumed) for review/editing. */
export async function previewLuxuryText(asset, inputs = {}, lang = 'en') {
  let token = '';
  try {
    token = auth.currentUser ? await auth.currentUser.getIdToken(true) : '';
  } catch {
    token = '';
  }
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch('/api/luxury-pdf', {
    method: 'POST',
    headers,
    body: JSON.stringify({ asset, inputs, lang, mode: 'preview_text' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

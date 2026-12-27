/**
 * Universal Document Ingestion Pipeline — Resume Studio.
 *
 * Accepts a resume file (base64) of any common type, routes text extraction by
 * MIME type + extension (strategy pattern), structures the text into a JSON
 * schema via Gemini, validates/sanitizes with Zod, and returns the structured
 * draft (or a specific 422 for unreadable files).
 *
 * Supported: PDF (pdf-parse), DOCX (mammoth), DOC (word-extractor), TXT/RTF/MD (buffer).
 * Images (JPG/PNG OCR) are reserved as a bonus — not wired yet.
 */
'use strict';

const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { z } = require('zod');
const { rateLimit } = require('./lib/rateLimit');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { evaluateEditAllowance, canonicalPlanId } = require('./lib/editAllowance');

if (!getApps().length) initializeApp();
const db = getFirestore();
try {
  db.settings({ ignoreUndefinedProperties: true });
} catch {
  /* settings already applied */
}

const geminiApiKey = defineSecret('GEMINI_API_KEY');

async function verifyIdToken(req) {
  const header = String(req.get('authorization') || req.get('Authorization') || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  try {
    return await getAuth().verifyIdToken(match[1]);
  } catch {
    return null;
  }
}

async function getPlanId(uid) {
  if (!uid) return '';
  try {
    const snap = await db.collection('users').doc(String(uid)).get();
    if (!snap.exists) return '';
    return canonicalPlanId((snap.data() || {}).planId);
  } catch {
    return '';
  }
}

const GEMINI_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';

function env(name) {
  return String(process.env[name] || '').trim();
}

function cors(res, req) {
  const origin = String((req && req.get && req.get('origin')) || '');
  const allowed = new Set([
    'https://resumora.net',
    'https://www.resumora.net',
    'https://client-resumora-live.web.app',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);
  const allow = allowed.has(origin) ? origin : 'https://resumora.net';
  res.set('Access-Control-Allow-Origin', allow);
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  res.set('Vary', 'Origin');
}

function parseBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  return body || {};
}

// ---------------------------------------------------------------- Text extraction (strategy pattern)

async function extractPdf(buffer) {
  const pdf = require('pdf-parse');
  const data = await pdf(buffer);
  return String(data && data.text ? data.text : '').trim();
}

async function extractDocx(buffer) {
  const mammoth = require('mammoth');
  const result = await mammoth.extractRawText({ buffer });
  return String(result && result.value ? result.value : '').trim();
}

async function extractDoc(buffer) {
  const WordExtractor = require('word-extractor');
  const extractor = new WordExtractor();
  const doc = await extractor.extract(buffer);
  return String(doc && doc.getBody ? doc.getBody() : '').trim();
}

function extractText(buffer) {
  return buffer.toString('utf8').trim();
}

const MIME_EXTRACTORS = {
  'application/pdf': extractPdf,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': extractDocx,
  'application/msword': extractDoc,
  'text/plain': extractText,
  'text/rtf': extractText,
  'application/rtf': extractText,
  'text/markdown': extractText,
  'text/csv': extractText,
};

const EXT_EXTRACTORS = {
  '.pdf': extractPdf,
  '.docx': extractDocx,
  '.doc': extractDoc,
  '.txt': extractText,
  '.rtf': extractText,
  '.md': extractText,
  '.csv': extractText,
};

function resolveExtractor(mimeType, fileName) {
  const mime = String(mimeType || '')
    .toLowerCase()
    .trim();
  if (MIME_EXTRACTORS[mime]) return MIME_EXTRACTORS[mime];
  const ext = String(fileName || '').toLowerCase();
  const lastDot = ext.lastIndexOf('.');
  if (lastDot >= 0) {
    const key = ext.slice(lastDot);
    if (EXT_EXTRACTORS[key]) return EXT_EXTRACTORS[key];
  }
  return null;
}

// ---------------------------------------------------------------- AI structuring

async function askGemini(question) {
  const key = env('GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY not configured');
  const body = JSON.stringify({
    contents: [{ parts: [{ text: question }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 2048 },
  });

  let lastStatus = 0;
  let lastData = {};
  // Retry transient failures (429 quota / 5xx server) up to 3 attempts, small backoff.
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(`${GEMINI_URL}?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return String(
        data && data.candidates && data.candidates[0] && data.candidates[0].content
          ? data.candidates[0].content.parts && data.candidates[0].content.parts[0]
            ? data.candidates[0].content.parts[0].text
            : ''
          : ''
      ).trim();
    }
    lastStatus = res.status;
    lastData = data;
    if (attempt < 3 && (res.status === 429 || res.status >= 500)) {
      await new Promise((r) => setTimeout(r, 500 * attempt));
      continue;
    }
    break;
  }
  throw new Error(`Gemini ${lastStatus}: ${JSON.stringify(lastData).slice(0, 200)}`);
}

/** Pull a JSON object out of a model response (handles ``` fences + surrounding text). */
function extractJson(text) {
  const str = String(text || '').trim();
  if (!str) return null;
  const fenced = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      /* fall through */
    }
  }
  try {
    return JSON.parse(str);
  } catch {
    /* fall through */
  }
  const start = str.indexOf('{');
  const end = str.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(str.slice(start, end + 1));
    } catch {
      /* fall through */
    }
  }
  return null;
}

// Lenient schema — missing/wrong fields fall back to empty strings / arrays.
const resumeSchema = z.object({
  name: z.string().catch(''),
  email: z.string().catch(''),
  phone: z.string().catch(''),
  summary: z.string().catch(''),
  experience: z.array(z.string().catch('')).catch([]),
  education: z.array(z.string().catch('')).catch([]),
  skills: z.array(z.string().catch('')).catch([]),
});

const EMPTY_RESUME = {
  name: '',
  email: '',
  phone: '',
  summary: '',
  experience: [],
  education: [],
  skills: [],
};

const UNREADABLE_MESSAGE =
  "We couldn't read this file. Please ensure it is not password-protected and try uploading a PDF or DOCX.";

// ---------------------------------------------------------------- Endpoint

exports.parseResumeUpload = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 60,
    memory: '512MiB',
    secrets: [geminiApiKey],
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    // Abuse guard: cap resume-parsing calls (expensive text extraction + Gemini).
    if (!rateLimit('resume', req, { max: 10, windowMs: 60_000 })) {
      res.status(429).json({ error: 'Too many uploads. Please wait a minute and try again.' });
      return;
    }

    // Edit allowance enforcement: identify the user, enforce the per-plan free edit
    // limit, and increment the lifetime edit counter (never resets on page reload).
    const decoded = await verifyIdToken(req);
    if (!decoded) {
      res
        .status(401)
        .json({ error: 'Authentication required to edit your resume. Please sign in.' });
      return;
    }
    const planId = (await getPlanId(decoded.uid)) || 'basic';
    const userRef = db.collection('users').doc(String(decoded.uid));
    const userSnap = await userRef.get();
    const editsUsed = Number((userSnap.data() || {}).editsUsed || 0);
    const allowance = evaluateEditAllowance(planId, editsUsed);
    if (!allowance.allowed) {
      res.status(403).json({
        error:
          `You've used all ${allowance.limit} free edit(s) included with your plan. ` +
          'Upgrade to Pro (2 edits) or Business (3 edits) for more.',
        code: 'EDIT_LIMIT_REACHED',
        editsUsed,
        editsLimit: allowance.limit,
      });
      return;
    }
    await userRef.set({ editsUsed: FieldValue.increment(1) }, { merge: true });

    const body = parseBody(req);
    const fileName = String(body.fileName || '').trim();
    const mimeType = String(body.mimeType || body.type || '').trim();
    const data = String(body.data || body.base64 || '').trim();

    if (!data) {
      res.status(400).json({ error: 'No file data provided.' });
      return;
    }

    let buffer;
    try {
      const clean = data.replace(/^data:[^;]+;base64,/, '');
      buffer = Buffer.from(clean, 'base64');
      if (!buffer.length) throw new Error('empty buffer');
    } catch {
      res.status(422).json({ error: UNREADABLE_MESSAGE });
      return;
    }

    const extractor = resolveExtractor(mimeType, fileName);
    if (!extractor) {
      res.status(422).json({
        error: 'Unsupported file type. Please upload a PDF, DOCX, DOC, TXT, or RTF file.',
      });
      return;
    }

    let text = '';
    try {
      text = await extractor(buffer);
    } catch (err) {
      console.error('[resumeIngest] extraction failed:', err && err.message);
      res.status(422).json({ error: UNREADABLE_MESSAGE });
      return;
    }

    if (!text || text.length < 2) {
      res.status(422).json({
        error:
          "We couldn't extract any text from this file. It may be a scanned image or empty — please try a text-based PDF or DOCX.",
      });
      return;
    }

    let structured = EMPTY_RESUME;
    try {
      const prompt =
        'Extract the following resume text into a JSON object with these fields: ' +
        'name, email, phone, summary, experience (array), education (array), skills (array). ' +
        'Return ONLY valid JSON.\n\nResume text:\n' +
        text.slice(0, 12000);
      const answer = await askGemini(prompt);
      const json = extractJson(answer);
      if (json && typeof json === 'object') {
        structured = resumeSchema.parse(json);
      }
    } catch (err) {
      console.warn(
        '[resumeIngest] AI structuring failed, returning raw text fallback:',
        err && err.message
      );
      structured = { ...EMPTY_RESUME, summary: text.slice(0, 300) };
    }

    res.status(200).json({
      ok: true,
      fileName,
      mimeType,
      parsed: structured,
      rawText: text.slice(0, 12000),
    });
  }
);

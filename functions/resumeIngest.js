/**
 * Universal Document Ingestion Pipeline — Resume Studio (production grade).
 *
 * Stage 0: auth + rate limit + per-plan edit allowance (403 EDIT_LIMIT_REACHED).
 * Stage 1: upload validation (type / size / magic bytes / encrypted PDF).
 * Stage 2: full-text extraction — DOCX incl. tables, headers/footers, text
 *          boxes (zip+XML walk), PDF text layer (scanned → OCR-needed error),
 *          DOC (word-extractor), TXT (normalized).
 * Stage 3: resume confidence review — low confidence → NOT_A_RESUME with the
 *          exact missing sections (never silently empty).
 * Stage 4: deterministic canonical parsing (EN/FR/ES headings) as the
 *          zero-blank fallback.
 * Stage 5: plan-tiered AI structuring (Basic/Pro/Business) validated against
 *          the source; quality gates guarantee no section present in the file
 *          is ever returned empty and no fact is invented.
 * Stage 6: structured draft persisted server-side (users/{uid}/resumeDrafts/
 *          latest — structured JSON only, never the raw file). Non-PII audit
 *          record written for observability. No raw resume/JD content is ever
 *          logged.
 *
 * Supported: PDF, DOCX, DOC, TXT (+ RTF/MD/CSV as text).
 */
'use strict';

const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { z } = require('zod');
const { rateLimit } = require('./lib/rateLimit');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const {
  evaluateEditAllowance,
  editConsumption,
  resolveEditDecision,
} = require('./lib/editAllowance');
const { planSummary, getPlanCapabilities } = require('./lib/resumePlans');
const { runDraftEditTransaction } = require('./lib/draftEditTxn');
const { resolveActiveEntitlement } = require('./lib/entitlementGate');
const {
  buildResumePdf,
  buildResumeTwoPage,
  buildCoverLetter,
  buildCoverLetterText,
  buildCareerPack,
} = require('./lib/resumePdf');
const intake = require('./lib/resumeIntake');

if (!getApps().length) initializeApp();
const db = getFirestore();
try {
  db.settings({ ignoreUndefinedProperties: true });
} catch {
  /* settings already applied */
}

const geminiApiKey = defineSecret('GEMINI_API_KEY');

const PLAN_LABELS = Object.freeze({
  basic: 'Basic',
  balanced: 'Pro',
  professional: 'Business',
  advanced: 'Enterprise',
});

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

const strArr = () => z.array(z.string().catch('')).catch([]);
const jobMatchSchema = z.object({
  responsibilities: strArr(),
  requirements: strArr(),
  keywords: strArr(),
  matchedSkills: strArr(),
  missingSkills: strArr(),
  alignmentScore: z.number().catch(0),
  transferableSkills: strArr(),
  customizationSuggestions: strArr(),
  achievementSuggestions: strArr(),
  tailoredSummary: z.string().catch(''),
});
const resumeSchema = z.object({
  name: z.string().catch(''),
  email: z.string().catch(''),
  phone: z.string().catch(''),
  summary: z.string().catch(''),
  experience: strArr(),
  education: strArr(),
  skills: strArr(),
  certifications: strArr(),
  languages: strArr(),
  projects: strArr(),
  awards: strArr(),
  notes: z
    .object({
      weaknesses: strArr(),
      atsTips: strArr(),
      grammarNotes: strArr(),
      achievementHighlights: strArr(),
    })
    .catch(null),
});

// ---------------------------------------------------------------- persistence & audit

/** Non-PII audit record only: codes, sizes, plans, counts. Never content. */
function writeAudit(uid, entry) {
  try {
    const record = {
      at: new Date().toISOString(),
      uid: String(uid || '').slice(0, 12) + (uid ? '*' : ''),
      mime: entry.mime || '',
      bytes: Number(entry.bytes || 0),
      plan: entry.plan || '',
      outcome: entry.outcome || '',
      code: entry.code || '',
      confidence: entry.confidence || null,
      score: entry.score || null,
      sectionsFound: entry.found || [],
      sectionsMissing: entry.missing || [],
    };
    // Fire-and-forget; audit must never block the client or log PII.
    db.collection('resume_parse_audit')
      .add(record)
      .catch(() => {});
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------- error responses

function sendError(res, status, code, message, extra = {}) {
  res.status(status).json({ ok: false, code, error: message, ...extra });
}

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

    if (!rateLimit('resume', req, { max: 10, windowMs: 60_000 })) {
      sendError(res, 429, 'RATE_LIMITED', 'Too many uploads. Please wait a minute and try again.');
      return;
    }

    // ---- Stage 0: auth + per-plan edit allowance (unchanged enforcement).
    const decoded = await verifyIdToken(req);
    if (!decoded) {
      sendError(
        res,
        401,
        'AUTH_REQUIRED',
        'Authentication required to edit your resume. Please sign in.'
      );
      return;
    }
    // ACTIVE entitlement gate: a stale planId alone is never proof of access.
    // Unpaid, refunded and revoked accounts are rejected; authorized
    // complimentary access (planId 'advanced') is preserved.
    let ent;
    try {
      ent = await resolveActiveEntitlement(db, decoded.uid);
    } catch (err) {
      sendError(
        res,
        503,
        'ENTITLEMENT_LOOKUP_FAILED',
        'We could not verify your plan right now. Please try again in a moment.'
      );
      return;
    }
    if (!ent.active) {
      sendError(
        res,
        403,
        'ENTITLEMENT_INACTIVE',
        ent.reason === 'revoked'
          ? 'Your plan access has been revoked or refunded. Please purchase a plan to continue.'
          : 'An active purchased plan is required for this service.',
        { reason: ent.reason, plan: ent.plan }
      );
      return;
    }
    const planId = ent.plan || 'basic';
    const userRef = db.collection('users').doc(String(decoded.uid));
    const userSnap = await userRef.get();
    const editsUsed = Number((userSnap.data() || {}).editsUsed || 0);
    const allowance = evaluateEditAllowance(planId, editsUsed);

    const body = parseBody(req);
    const mode = String(body.mode || '').trim();
    // SECURE GATEWAY: this service is publicly invocable (hosting rewrite) and
    // enforces Firebase auth + entitlement itself. Draft read/sync/recovery-
    // grant requests route through here so customers reach them WITHOUT any
    // Cloud Run permission change on the newer private services.
    if (mode === 'draft_get' || mode === 'draft_sync' || mode === 'draft_recovery_grant') {
      await respondDraftGateway(res, {
        decoded,
        ent,
        body,
        isSync: mode === 'draft_sync',
      });
      return;
    }
    const fileName = String(body.fileName || '').trim();
    const mimeType = String(body.mimeType || body.type || '').trim();
    const data = String(body.data || body.base64 || '').trim();
    const requestId = String(body.requestId || '')
      .trim()
      .slice(0, 64);

    // Entitlement protection: the INITIAL resume creation never consumes a free
    // edit. Only a modification of an existing resume consumes one (and is gated).
    // A database READ FAILURE is never treated as "new resume creation".
    const draftRef = db
      .collection('users')
      .doc(String(decoded.uid))
      .collection('resumeDrafts')
      .doc('latest');
    let hasExistingDraft = false;
    try {
      const draftSnap = await draftRef.get();
      hasExistingDraft = draftSnap.exists;
    } catch (err) {
      console.error('[resumeIngest] draft read failed:', (err && err.code) || (err && err.message));
      sendError(
        res,
        503,
        'DB_UNAVAILABLE',
        'We could not verify your saved resume right now. Please try again in a moment.'
      );
      return;
    }
    const consumption = editConsumption(hasExistingDraft, allowance);
    if (consumption.gated) {
      sendError(
        res,
        403,
        'EDIT_LIMIT_REACHED',
        `You've used all ${allowance.limit} free edit(s) included with your plan. ` +
          'Upgrade to Pro (2 edits) or Business (3 edits) for more.',
        {
          editsUsed,
          editsLimit: allowance.limit,
          plan: PLAN_LABELS[allowance.plan] || allowance.plan,
        }
      );
      return;
    }

    if (!data) {
      sendError(res, 400, 'NO_FILE_DATA', 'No file data provided.');
      return;
    }

    let buffer;
    try {
      const clean = data.replace(/^data:[^;]+;base64,/, '');
      buffer = Buffer.from(clean, 'base64');
      if (!buffer.length) throw new Error('empty buffer');
    } catch {
      sendError(res, 422, 'CORRUPT_OR_EMPTY', UNREADABLE_MESSAGE);
      return;
    }

    // ---- Stage 1: validation (type / size / magic bytes / encryption).
    const v = intake.validateUpload(buffer, mimeType, fileName);
    if (!v.ok) {
      writeAudit(decoded.uid, {
        mime: mimeType,
        bytes: buffer.length,
        plan: planId,
        outcome: 'rejected',
        code: v.code,
      });
      if (v.code === 'FILE_TOO_LARGE') {
        sendError(res, 413, 'FILE_TOO_LARGE', v.error, { maxBytes: intake.MAX_BYTES });
      } else {
        sendError(res, 422, v.code, v.error);
      }
      return;
    }

    // ---- Stage 2: extraction.
    let extracted;
    try {
      extracted = await intake.extractByKind(v.kind, buffer);
    } catch (err) {
      console.error('[resumeIngest] extraction failed:', (err && err.code) || (err && err.message));
      writeAudit(decoded.uid, {
        mime: mimeType,
        bytes: buffer.length,
        plan: planId,
        outcome: 'rejected',
        code: 'CORRUPT_OR_EMPTY',
      });
      sendError(res, 422, 'CORRUPT_OR_EMPTY', UNREADABLE_MESSAGE);
      return;
    }

    if (extracted.scanned) {
      writeAudit(decoded.uid, {
        mime: mimeType,
        bytes: buffer.length,
        plan: planId,
        outcome: 'rejected',
        code: 'SCANNED_PDF_OCR_NEEDED',
      });
      sendError(
        res,
        422,
        'SCANNED_PDF_OCR_NEEDED',
        'This PDF is scanned (image-only) and needs OCR. Please upload a text-based PDF or DOCX.'
      );
      return;
    }

    const text = extracted.text;
    if (!text || text.length < 2) {
      writeAudit(decoded.uid, {
        mime: mimeType,
        bytes: buffer.length,
        plan: planId,
        outcome: 'rejected',
        code: 'CORRUPT_OR_EMPTY',
      });
      sendError(
        res,
        422,
        'CORRUPT_OR_EMPTY',
        "We couldn't extract any text from this file. It may be a scanned image or empty — please try a text-based PDF or DOCX."
      );
      return;
    }

    // ---- Stage 3: resume confidence review (before any AI call).
    const review = intake.scoreResume(text);
    if (review.confidence === 'low' && !review.contact) {
      const missing = review.missing.length ? review.missing : intake.CORE_SECTIONS.slice();
      writeAudit(decoded.uid, {
        mime: mimeType,
        bytes: buffer.length,
        plan: planId,
        outcome: 'rejected',
        code: 'NOT_A_RESUME',
        confidence: review.confidence,
        score: review.score,
        missing,
      });
      sendError(
        res,
        422,
        'NOT_A_RESUME',
        'This file does not appear to be a resume. Missing sections: ' +
          missing.join(', ') +
          '. Upload a resume or continue manually.',
        { confidence: review.confidence, score: review.score, missingSections: missing }
      );
      return;
    }

    // ---- Stage 4: deterministic canonical parse (zero-blank fallback).
    const deterministic = intake.parseCanonical(text);
    const lang = intake.detectLanguage(text);

    // Non-PII extraction telemetry: lengths, counts and codes only — never content.
    console.log('[resumeIngest] extract review', {
      kind: v.kind,
      bytes: buffer.length,
      textLen: text.length,
      lang,
      confidence: review.confidence,
      score: review.score,
      found: review.found,
      missing: review.missing,
    });

    // ---- Stage 5: plan-tiered AI structuring + quality gates.
    let aiJson = {};
    let aiFailed = false;
    try {
      const answer = await askGemini(intake.buildPrompt(text, planId, lang));
      const json = extractJson(answer);
      if (json && typeof json === 'object') aiJson = resumeSchema.parse(json);
    } catch (err) {
      aiFailed = true;
      console.warn(
        '[resumeIngest] AI structuring failed (deterministic fallback):',
        err && err.message
      );
    }

    const final = intake.assembleFinal(aiJson, deterministic, text);
    const notesFromAi =
      aiJson && aiJson.notes && typeof aiJson.notes === 'object' ? aiJson.notes : null;
    const analysis =
      notesFromAi &&
      (notesFromAi.weaknesses || []).length +
        (notesFromAi.atsTips || []).length +
        (notesFromAi.grammarNotes || []).length +
        (notesFromAi.achievementHighlights || []).length >
        0
        ? notesFromAi
        : intake.analyzeResumeNotes(final.parsed, text);
    if (aiFailed) {
      final.warnings.unshift('AI unavailable — draft built deterministically from your file.');
    }

    // ---- Stage 6: atomic persistence + credit deduction (Firestore transaction).
    // - Unchanged submissions never consume a credit (normalized content compare).
    // - Duplicate requestIds (retries / concurrent duplicates) never double-consume.
    // - Persistence and the counter update are atomic; failed requests never reach
    //   this point, so credits are never consumed for failures.
    const newContentHash = intake.hashString(
      JSON.stringify(intake.normalizeDraftForHash(final.parsed))
    );

    let txnResult;
    try {
      txnResult = await runDraftEditTransaction(db, {
        userRef,
        draftRef,
        requestId,
        draft: final.parsed,
        planId,
      });
    } catch (err) {
      console.error(
        '[resumeIngest] transaction failed:',
        (err && err.code) || (err && err.message)
      );
      sendError(
        res,
        503,
        'DB_UNAVAILABLE',
        'We could not save your resume right now. Please try again in a moment.'
      );
      return;
    }

    if (txnResult.kind === 'gated') {
      sendError(
        res,
        403,
        'EDIT_LIMIT_REACHED',
        `You've used all ${txnResult.limit} free edit(s) included with your plan. ` +
          'Upgrade to Pro (2 edits) or Business (3 edits) for more.',
        {
          editsUsed: txnResult.editsUsed,
          editsLimit: txnResult.limit,
          plan: PLAN_LABELS[allowance.plan] || allowance.plan,
        }
      );
      return;
    }

    const finalEditsUsed = txnResult.editsUsed;
    const downloadsUsed = Number((userSnap.data() || {}).downloadsUsed || 0);
    const planInfo = {
      ...planSummary(planId, downloadsUsed),
      editsRemaining: Math.max(0, allowance.limit - finalEditsUsed),
      editConsumed: txnResult.kind === 'consume',
      initialCreation: !hasExistingDraft,
      unchanged: txnResult.kind === 'unchanged',
      dedupe: txnResult.kind === 'dedupe',
    };
    const parsedOut = txnResult.parsed || final.parsed;

    writeAudit(decoded.uid, {
      mime: mimeType,
      bytes: buffer.length,
      plan: planId,
      outcome: 'ok',
      code: 'OK',
      confidence: review.confidence,
      score: review.score,
      found: review.found,
      missing: final.missing,
    });

    res.status(200).json({
      ok: true,
      code: 'OK',
      fileName,
      mimeType,
      lang,
      parsed: parsedOut,
      review: {
        confidence: review.confidence,
        score: review.score,
        found: review.found,
        missing: final.missing,
      },
      plan: planInfo,
      warnings: final.warnings,
      flags: final.flags,
      analysis,
    });
  }
);

// ---------------------------------------------------------------- resume draft retrieval

/**
 * CANONICAL draft document shape: { parsed: <resume>, updatedAt, contentHash }.
 * Both the edit transaction and the secure sync endpoint store this SAME shape
 * so viewers, Studio, PDF generation and recovery never see divergent formats.
 * Legacy flat documents (an earlier sync shape) are normalized on read.
 */
function canonicalDraftDoc(draft) {
  return {
    parsed: draft && typeof draft === 'object' ? draft : {},
    updatedAt: new Date().toISOString(),
    // SAME normalization the edit transaction uses, so unchanged content
    // always produces an identical hash (verified no-op syncs).
    contentHash: intake
      .hashString(JSON.stringify(intake.normalizeDraftForHash(draft || {})))
      .slice(0, 24),
  };
}

/**
 * PURE decision for a secure sync/restore request. Prevents the sync endpoint
 * from bypassing edit-credit enforcement: only content the server already
 * knows (the current draft, a version-history backup, or a first-time save)
 * is accepted — any NEW modification must go through the edit transaction.
 */
function decideSyncAction({
  hasLatest,
  latestHash,
  latestSavedAt,
  incomingHash,
  baseSavedAt,
  versionHashes,
  recoveryGrant,
}) {
  if (hasLatest && incomingHash === latestHash) return { action: 'noop' };
  if (!hasLatest) return { action: 'initial' };
  if (recoveryGrant === true) {
    // Grant validated server-side (hash + expiry + single-use) inside the
    // transaction; the client must still reference the EXACT current version
    // it is replacing — restorations never bypass version protection.
    if (latestSavedAt && baseSavedAt !== latestSavedAt) return { action: 'conflict' };
    return { action: 'restore' };
  }
  if (Array.isArray(versionHashes) && versionHashes.includes(incomingHash)) {
    // Historical restorations are version-authorized by their stored hash,
    // AND must reference the exact current version being replaced.
    if (latestSavedAt && baseSavedAt !== latestSavedAt) return { action: 'conflict' };
    return { action: 'restore' };
  }
  // MANDATORY version reference: an unversioned request never overwrites.
  if (!baseSavedAt) return { action: 'version_required' };
  if (baseSavedAt !== latestSavedAt) return { action: 'conflict' };
  return { action: 'reject' };
}

/**
 * Server-issued, ONE-TIME recovery grants. The client cannot simply declare a
 * recovery: it must first request a grant bound to { uid, contentHash, expiry },
 * and the sync transaction validates + consumes it atomically. This is what
 * authorizes legitimate free restoration without trusting client flags.
 */
const RECOVERY_GRANT_TTL_MS = 5 * 60 * 1000;

async function issueRecoveryGrant(
  db,
  uid,
  contentHash,
  { currentSavedAt = '', acknowledgedOwnership = false } = {}
) {
  if (!acknowledgedOwnership) {
    const err = new Error('Ownership confirmation is required before recovery.');
    err.code = 'OWNERSHIP_CONFIRMATION_REQUIRED';
    throw err;
  }
  const ref = db.collection('users').doc(String(uid)).collection('recoveryGrants').doc();
  const now = Date.now();
  const expiresAt = new Date(now + RECOVERY_GRANT_TTL_MS).toISOString();
  await ref.set({
    uid: String(uid),
    contentHash: String(contentHash),
    // The exact server version reviewed when the grant was requested —
    // restorations cannot replace a version that changed afterwards.
    currentSavedAt: String(currentSavedAt || ''),
    acknowledgedOwnership: true,
    expiresAt,
    used: false,
    createdAt: new Date(now).toISOString(),
  });
  return { grantId: ref.id, expiresAt };
}

/** Validate a grant inside the sync transaction (read via txn.get). */
async function validateRecoveryGrantTx(txn, uid, grantId, contentHash) {
  if (!grantId) return { ok: false, code: 'RECOVERY_GRANT_REQUIRED' };
  const ref = db
    .collection('users')
    .doc(String(uid))
    .collection('recoveryGrants')
    .doc(String(grantId));
  const snap = await txn.get(ref);
  if (!snap.exists) return { ok: false, code: 'RECOVERY_GRANT_INVALID' };
  const g = snap.data() || {};
  if (g.used === true) return { ok: false, code: 'RECOVERY_GRANT_USED' };
  if (String(g.uid || '') !== String(uid))
    return { ok: false, code: 'RECOVERY_GRANT_OWNER_MISMATCH' };
  if (String(g.contentHash || '') !== String(contentHash)) {
    return { ok: false, code: 'RECOVERY_GRANT_HASH_MISMATCH' };
  }
  if (g.acknowledgedOwnership !== true) {
    return { ok: false, code: 'RECOVERY_GRANT_OWNERSHIP_UNCONFIRMED' };
  }
  if (!g.expiresAt || new Date(g.expiresAt).getTime() < Date.now()) {
    return { ok: false, code: 'RECOVERY_GRANT_EXPIRED' };
  }
  return { ok: true, ref, currentSavedAt: String(g.currentSavedAt || '') };
}

/** Normalize ANY stored draft doc into the flat resume object clients expect. */
function normalizeDraftDoc(doc) {
  const data = doc && typeof doc === 'object' ? doc : {};
  const parsed = data.parsed && typeof data.parsed === 'object' ? data.parsed : {};
  // Legacy flat shape (no `parsed` key): the fields themselves ARE the resume.
  const hasParsedKey = 'parsed' in data;
  const resume = hasParsedKey
    ? { ...parsed }
    : {
        ...data,
        parsed: undefined,
        updatedAt: undefined,
        contentHash: undefined,
        backedUpAt: undefined,
        customizedForJd: undefined,
      };
  return {
    ...resume,
    savedAt: data.updatedAt || null,
    contentHash: data.contentHash || null,
  };
}

/**
 * getResumeDraft — returns the authenticated user's LATEST SAVED resume from
 * server-side storage so the Studio and Dashboard are populated identically on
 * every device and session (never from per-browser localStorage alone).
 * - Auth required (401 AUTH_REQUIRED).
 * - Active entitlement required (403 ENTITLEMENT_INACTIVE).
 * - Never consumes a free edit.
 */
exports.getResumeDraft = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 20,
    memory: '256MiB',
  },
  async (req, res) => {
    cors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'POST') {
      sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
      return;
    }
    const decoded = await verifyIdToken(req);
    if (!decoded) {
      sendError(res, 401, 'AUTH_REQUIRED', 'Authentication required. Please sign in.');
      return;
    }
    let ent;
    try {
      ent = await resolveActiveEntitlement(db, decoded.uid);
    } catch (err) {
      sendError(res, 503, 'ENTITLEMENT_LOOKUP_FAILED', 'We could not verify your plan right now.');
      return;
    }
    if (!ent.active) {
      sendError(res, 403, 'ENTITLEMENT_INACTIVE', 'An active purchased plan is required.');
      return;
    }

    try {
      const userRef = db.collection('users').doc(String(decoded.uid));
      const draftsRef = userRef.collection('resumeDrafts');
      const draftRef = draftsRef.doc('latest');

      if (req.method === 'POST') {
        // SECURE SYNC: explicit customer save/restore. Never consumes a free
        // edit. Atomic validation inside a transaction: empty documents are
        // rejected, conflicts are detected against the client's known save
        // time, and ONLY content the server already knows (current draft,
        // version-history backup, or first save) is accepted — new
        // modifications must go through the edit transaction.
        const body = parseBody(req);
        const draft = body.draft && typeof body.draft === 'object' ? body.draft : {};
        const baseSavedAt = String(body.baseSavedAt || '').trim();
        const recoveryRequested = body.recovery === true;
        const recoveryGrantId = String(body.recoveryGrantId || '').trim();
        const isEmpty =
          !draft ||
          (!String(draft.name || '').trim() &&
            !String(draft.summary || '').trim() &&
            !(Array.isArray(draft.experience) && draft.experience.length) &&
            !(Array.isArray(draft.skills) && draft.skills.length));
        if (isEmpty) {
          sendError(
            res,
            422,
            'EMPTY_DRAFT',
            'The document is empty. Nothing was saved — your existing resume was left untouched.'
          );
          return;
        }
        const incoming = canonicalDraftDoc(draft);

        let outcome;
        try {
          outcome = await db.runTransaction(async (txn) => {
            const latestSnap = await txn.get(draftRef);
            const latestDoc = latestSnap.exists ? latestSnap.data() || {} : null;
            const hasLatest = Boolean(latestDoc);
            const latestHash = latestDoc ? String(latestDoc.contentHash || '') : '';
            const latestSavedAt = latestDoc ? String(latestDoc.updatedAt || '') : '';
            let versionHashes = [];
            try {
              const vSnap = await txn.get(
                draftsRef.where('contentHash', '==', incoming.contentHash).limit(5)
              );
              versionHashes = vSnap.docs.map((d) => String((d.data() || {}).contentHash || ''));
            } catch {
              versionHashes = [];
            }
            let grantValid = false;
            let grantFailCode = '';
            let grantRef = null;
            let grantCurrentSavedAt = '';
            if (recoveryRequested) {
              const g = await validateRecoveryGrantTx(
                txn,
                decoded.uid,
                recoveryGrantId,
                incoming.contentHash
              );
              grantValid = g.ok;
              grantFailCode = g.code || '';
              grantRef = g.ref || null;
              grantCurrentSavedAt = g.currentSavedAt || '';
            }
            const decision = decideSyncAction({
              hasLatest,
              latestHash,
              latestSavedAt,
              incomingHash: incoming.contentHash,
              baseSavedAt,
              versionHashes,
              recoveryGrant: recoveryRequested && grantValid,
            });
            if (decision.action === 'noop') {
              return { action: 'noop' };
            }
            if (decision.action === 'version_required') {
              return { action: 'version_required' };
            }
            if (decision.action === 'reject') {
              return { action: 'reject' };
            }
            if (recoveryRequested && !grantValid) {
              return { action: 'grant_invalid', code: grantFailCode };
            }
            // The grant was issued against a specific server version — if the
            // resume changed since then, the restore must be re-reviewed.
            if (
              grantValid &&
              grantCurrentSavedAt &&
              latestSavedAt &&
              grantCurrentSavedAt !== latestSavedAt
            ) {
              return {
                action: 'conflict',
                serverDraft: normalizeDraftDoc(latestDoc || {}),
              };
            }
            if (decision.action === 'conflict') {
              return {
                action: 'conflict',
                serverDraft: normalizeDraftDoc(latestDoc || {}),
              };
            }
            // initial | restore: back up the current version first, then write.
            if (latestDoc) {
              const prev = normalizeDraftDoc(latestDoc);
              const prevEmpty = !(
                String(prev.name || '').trim() ||
                String(prev.summary || '').trim() ||
                (Array.isArray(prev.experience) && prev.experience.length) ||
                (Array.isArray(prev.skills) && prev.skills.length)
              );
              if (!prevEmpty) {
                txn.set(
                  draftsRef.doc(`versions_${new Date().toISOString().replace(/[:.]/g, '-')}`),
                  { ...latestDoc, backedUpAt: new Date().toISOString() }
                );
              }
            }
            if (grantRef) txn.set(grantRef, { used: true }, { merge: true });
            txn.set(draftRef, incoming);
            return { action: 'saved', savedAt: incoming.updatedAt };
          });
        } catch (err) {
          console.error('[resumeIngest] sync transaction failed:', (err && err.message) || err);
          sendError(res, 503, 'DB_UNAVAILABLE', 'We could not save your resume right now.');
          return;
        }

        if (outcome.action === 'conflict') {
          return res.status(409).json({
            ok: false,
            code: 'SYNC_CONFLICT',
            error: 'Your resume was updated elsewhere. Review both versions before saving.',
            serverDraft: outcome.serverDraft,
          });
        }
        if (outcome.action === 'version_required') {
          return res.status(428).json({
            ok: false,
            code: 'VERSION_REQUIRED',
            error:
              'Please refresh your saved resume before saving. Unversioned requests can never overwrite an existing resume.',
          });
        }
        if (outcome.action === 'grant_invalid') {
          return res.status(403).json({
            ok: false,
            code: outcome.code || 'RECOVERY_GRANT_INVALID',
            error:
              'The recovery authorization is missing, used, expired or does not match this document.',
          });
        }
        if (outcome.action === 'reject') {
          return res.status(403).json({
            ok: false,
            code: 'EDIT_TRANSACTION_REQUIRED',
            error:
              'This looks like a new modification. Please use Resume Studio to edit — that keeps your free-edit balance accurate.',
          });
        }
        if (outcome.action === 'noop') {
          return res.status(200).json({ ok: true, synced: true, unchanged: true });
        }
        await pruneVersions(draftsRef, 5);
        return res.status(200).json({ ok: true, synced: true, savedAt: outcome.savedAt });
      }

      const draftSnap = await draftRef.get();
      let draft = null;
      let savedAt = null;
      if (draftSnap.exists) {
        const normalized = normalizeDraftDoc(draftSnap.data() || {});
        draft = normalized;
        savedAt = normalized.savedAt || null;
      }
      const versionsSnap = await draftsRef
        .where('backedUpAt', '!=', '')
        .orderBy('backedUpAt', 'desc')
        .limit(5)
        .get()
        .catch(() => null);
      const versions = (versionsSnap ? versionsSnap.docs : [])
        .map((d) => ({
          id: d.id,
          savedAt: (d.data() || {}).backedUpAt || null,
          draft: normalizeDraftDoc(d.data() || {}),
        }))
        .filter((v) => v.savedAt);
      const userSnap = await userRef.get();
      const userData = userSnap.exists ? userSnap.data() || {} : {};
      return res.status(200).json({
        ok: true,
        found: Boolean(draft),
        draft,
        savedAt,
        versions,
        planId: ent.plan,
        editsUsed: Number(userData.editsUsed || 0),
        lastEditAt: userData.lastEditAt || null,
      });
    } catch (err) {
      console.error('[resumeIngest] getResumeDraft failed:', (err && err.message) || err);
      sendError(res, 503, 'DB_UNAVAILABLE', 'We could not load your saved resume right now.');
    }
  }
);

/** Keep at most `keep` version-history backups (oldest removed first). */
async function pruneVersions(draftsRef, keep) {
  try {
    const snap = await draftsRef
      .where('backedUpAt', '!=', '')
      .orderBy('backedUpAt', 'asc')
      .limit(20)
      .get();
    const docs = snap.docs.filter((d) => d.id.startsWith('versions_'));
    for (let i = 0; i < docs.length - keep; i += 1) {
      await docs[i].ref.delete();
    }
  } catch (err) {
    console.warn('[resumeIngest] version prune failed', (err && err.message) || err);
  }
}

// Exported for unit tests only — never used at runtime by other modules.
exports._test = { decideSyncAction, canonicalDraftDoc, normalizeDraftDoc };

/**
 * Draft gateway shared by parseResumeUpload (public service) and getResumeDraft.
 * Reads and secure-syncs the customer's own resumeDrafts/latest with the SAME
 * guards: entitlement, empty-overwrite, atomic conflict, hash allowlist.
 */
async function respondDraftGateway(res, { decoded, ent, body, isSync }) {
  const userRef = db.collection('users').doc(String(decoded.uid));
  const draftsRef = userRef.collection('resumeDrafts');
  const draftRef = draftsRef.doc('latest');

  try {
    if (String(body.mode || '') === 'draft_recovery_grant') {
      const draft = body.draft && typeof body.draft === 'object' ? body.draft : {};
      const isEmpty =
        !draft ||
        (!String(draft.name || '').trim() &&
          !String(draft.summary || '').trim() &&
          !(Array.isArray(draft.experience) && draft.experience.length) &&
          !(Array.isArray(draft.skills) && draft.skills.length));
      if (isEmpty) {
        sendError(
          res,
          422,
          'EMPTY_DRAFT',
          'The document is empty. Nothing was saved — your existing resume was left untouched.'
        );
        return;
      }
      const incoming = canonicalDraftDoc(draft);
      // Capture the exact current server version the user reviewed.
      let currentSavedAt = '';
      try {
        const curSnap = await draftRef.get();
        if (curSnap.exists) currentSavedAt = String((curSnap.data() || {}).updatedAt || '');
      } catch {
        currentSavedAt = '';
      }
      try {
        const grant = await issueRecoveryGrant(db, decoded.uid, incoming.contentHash, {
          currentSavedAt,
          acknowledgedOwnership: body.acknowledgedOwnership === true,
        });
        return res
          .status(200)
          .json({ ok: true, grantId: grant.grantId, expiresAt: grant.expiresAt });
      } catch (err) {
        if (err && err.code === 'OWNERSHIP_CONFIRMATION_REQUIRED') {
          sendError(res, 400, err.code, err.message);
          return;
        }
        throw err;
      }
    }

    if (isSync) {
      const draft = body.draft && typeof body.draft === 'object' ? body.draft : {};
      const baseSavedAt = String(body.baseSavedAt || '').trim();
      const recoveryRequested = body.recovery === true;
      const recoveryGrantId = String(body.recoveryGrantId || '').trim();
      const isEmpty =
        !draft ||
        (!String(draft.name || '').trim() &&
          !String(draft.summary || '').trim() &&
          !(Array.isArray(draft.experience) && draft.experience.length) &&
          !(Array.isArray(draft.skills) && draft.skills.length));
      if (isEmpty) {
        sendError(
          res,
          422,
          'EMPTY_DRAFT',
          'The document is empty. Nothing was saved — your existing resume was left untouched.'
        );
        return;
      }
      const incoming = canonicalDraftDoc(draft);
      let outcome;
      try {
        outcome = await db.runTransaction(async (txn) => {
          const latestSnap = await txn.get(draftRef);
          const latestDoc = latestSnap.exists ? latestSnap.data() || {} : null;
          const hasLatest = Boolean(latestDoc);
          const latestHash = latestDoc ? String(latestDoc.contentHash || '') : '';
          const latestSavedAt = latestDoc ? String(latestDoc.updatedAt || '') : '';
          let versionHashes = [];
          try {
            const vSnap = await txn.get(
              draftsRef.where('contentHash', '==', incoming.contentHash).limit(5)
            );
            versionHashes = vSnap.docs.map((d) => String((d.data() || {}).contentHash || ''));
          } catch {
            versionHashes = [];
          }
          let grantValid = false;
          let grantFailCode = '';
          let grantRef = null;
          let grantCurrentSavedAt = '';
          if (recoveryRequested) {
            const g = await validateRecoveryGrantTx(
              txn,
              decoded.uid,
              recoveryGrantId,
              incoming.contentHash
            );
            grantValid = g.ok;
            grantFailCode = g.code || '';
            grantRef = g.ref || null;
            grantCurrentSavedAt = g.currentSavedAt || '';
          }
          const decision = decideSyncAction({
            hasLatest,
            latestHash,
            latestSavedAt,
            incomingHash: incoming.contentHash,
            baseSavedAt,
            versionHashes,
            recoveryGrant: recoveryRequested && grantValid,
          });
          if (decision.action === 'noop') return { action: 'noop' };
          if (decision.action === 'version_required') return { action: 'version_required' };
          if (decision.action === 'reject') return { action: 'reject' };
          if (recoveryRequested && !grantValid) {
            return { action: 'grant_invalid', code: grantFailCode };
          }
          // The grant was issued against a specific server version — if the
          // resume changed since then, the restore must be re-reviewed.
          if (
            grantValid &&
            grantCurrentSavedAt &&
            latestSavedAt &&
            grantCurrentSavedAt !== latestSavedAt
          ) {
            return { action: 'conflict', serverDraft: normalizeDraftDoc(latestDoc || {}) };
          }
          if (decision.action === 'conflict') {
            return { action: 'conflict', serverDraft: normalizeDraftDoc(latestDoc || {}) };
          }
          if (latestDoc) {
            const prev = normalizeDraftDoc(latestDoc);
            const prevEmpty = !(
              String(prev.name || '').trim() ||
              String(prev.summary || '').trim() ||
              (Array.isArray(prev.experience) && prev.experience.length) ||
              (Array.isArray(prev.skills) && prev.skills.length)
            );
            if (!prevEmpty) {
              txn.set(draftsRef.doc(`versions_${new Date().toISOString().replace(/[:.]/g, '-')}`), {
                ...latestDoc,
                backedUpAt: new Date().toISOString(),
              });
            }
          }
          // Consume the one-time grant atomically with the write.
          if (grantRef) txn.set(grantRef, { used: true }, { merge: true });
          txn.set(draftRef, incoming);
          return { action: 'saved', savedAt: incoming.updatedAt };
        });
      } catch (err) {
        console.error('[resumeIngest] draft gateway txn failed:', (err && err.message) || err);
        sendError(res, 503, 'DB_UNAVAILABLE', 'We could not save your resume right now.');
        return;
      }
      if (outcome.action === 'conflict') {
        return res.status(409).json({
          ok: false,
          code: 'SYNC_CONFLICT',
          error: 'Your resume was updated elsewhere. Review both versions before saving.',
          serverDraft: outcome.serverDraft,
        });
      }
      if (outcome.action === 'version_required') {
        return res.status(428).json({
          ok: false,
          code: 'VERSION_REQUIRED',
          error:
            'Please refresh your saved resume before saving. Unversioned requests can never overwrite an existing resume.',
        });
      }
      if (outcome.action === 'grant_invalid') {
        return res.status(403).json({
          ok: false,
          code: outcome.code || 'RECOVERY_GRANT_INVALID',
          error:
            'The recovery authorization is missing, used, expired or does not match this document.',
        });
      }
      if (outcome.action === 'reject') {
        return res.status(403).json({
          ok: false,
          code: 'EDIT_TRANSACTION_REQUIRED',
          error:
            'This looks like a new modification. Please use Resume Studio to edit — that keeps your free-edit balance accurate.',
        });
      }
      if (outcome.action === 'noop') {
        return res.status(200).json({ ok: true, synced: true, unchanged: true });
      }
      await pruneVersions(draftsRef, 5);
      return res.status(200).json({ ok: true, synced: true, savedAt: outcome.savedAt });
    }

    // draft_get
    const draftSnap = await draftRef.get();
    let draft = null;
    let savedAt = null;
    if (draftSnap.exists) {
      const normalized = normalizeDraftDoc(draftSnap.data() || {});
      draft = normalized;
      savedAt = normalized.savedAt || null;
    }
    const versionsSnap = await draftsRef
      .where('backedUpAt', '!=', '')
      .orderBy('backedUpAt', 'desc')
      .limit(5)
      .get()
      .catch(() => null);
    const versions = (versionsSnap ? versionsSnap.docs : [])
      .map((d) => ({
        id: d.id,
        savedAt: (d.data() || {}).backedUpAt || null,
        draft: normalizeDraftDoc(d.data() || {}),
      }))
      .filter((v) => v.savedAt);
    const userSnap = await userRef.get();
    const userData = userSnap.exists ? userSnap.data() || {} : {};
    return res.status(200).json({
      ok: true,
      found: Boolean(draft),
      draft,
      savedAt,
      versions,
      planId: ent.plan,
      editsUsed: Number(userData.editsUsed || 0),
      lastEditAt: userData.lastEditAt || null,
    });
  } catch (err) {
    console.error('[resumeIngest] draft gateway failed:', (err && err.message) || err);
    sendError(res, 503, 'DB_UNAVAILABLE', 'We could not load your saved resume right now.');
  }
}

// ---------------------------------------------------------------- PDF generation

/**
 * generateResumePDF — plan-aware final PDF.
 * - Auth required (401 AUTH_REQUIRED).
 * - template 'luxury' → 403 LUXURY_TEMPLATE_UPGRADE_REQUIRED for Basic.
 * - downloads counted per plan → 403 DOWNLOAD_LIMIT_REACHED beyond limit
 *   (Basic 3 / Pro 5 / Business ∞), lifetime counter, never reset on reload.
 * - Returns an ATS-safe, text-selectable PDF in the draft's content language
 *   (EN/FR/ES localized section headings).
 */
exports.generateResumePDF = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 60,
    memory: '512MiB',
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
    if (!rateLimit('resume', req, { max: 10, windowMs: 60_000 })) {
      sendError(res, 429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again.');
      return;
    }

    const decoded = await verifyIdToken(req);
    if (!decoded) {
      sendError(res, 401, 'AUTH_REQUIRED', 'Authentication required. Please sign in.');
      return;
    }
    // ACTIVE entitlement gate: a stale planId alone is never proof of access.
    // Unpaid, refunded and revoked accounts are rejected; authorized
    // complimentary access (planId 'advanced') is preserved.
    let ent;
    try {
      ent = await resolveActiveEntitlement(db, decoded.uid);
    } catch (err) {
      sendError(
        res,
        503,
        'ENTITLEMENT_LOOKUP_FAILED',
        'We could not verify your plan right now. Please try again in a moment.'
      );
      return;
    }
    if (!ent.active) {
      sendError(
        res,
        403,
        'ENTITLEMENT_INACTIVE',
        ent.reason === 'revoked'
          ? 'Your plan access has been revoked or refunded. Please purchase a plan to continue.'
          : 'An active purchased plan is required for this service.',
        { reason: ent.reason, plan: ent.plan }
      );
      return;
    }
    const planId = ent.plan || 'basic';
    const userRef = db.collection('users').doc(String(decoded.uid));
    const userSnap = await userRef.get();
    const downloadsUsed = Number((userSnap.data() || {}).downloadsUsed || 0);
    const summary = planSummary(planId, downloadsUsed);

    const body = parseBody(req);
    let draft = body.draft && typeof body.draft === 'object' ? body.draft : {};
    const template = String(body.template || 'clean').toLowerCase();
    const lang = ['en', 'fr', 'es'].includes(String(body.lang)) ? String(body.lang) : 'en';

    // When no draft is sent, render the LATEST SAVED resume from server-side
    // storage (Dashboard "Download Updated Resume" path). Downloading never
    // consumes a free edit.
    if (!draft || Object.keys(draft).length === 0) {
      try {
        const savedSnap = await userRef.collection('resumeDrafts').doc('latest').get();
        if (savedSnap.exists && savedSnap.data()) {
          // Canonical shape { parsed, updatedAt, contentHash } — normalize.
          draft = normalizeDraftDoc(savedSnap.data() || {});
        }
      } catch (err) {
        console.warn('[resumeIngest] saved draft read failed', (err && err.message) || err);
      }
    }

    if (template === 'luxury' && !summary.capabilities.luxuryPdfs) {
      sendError(
        res,
        403,
        'LUXURY_TEMPLATE_UPGRADE_REQUIRED',
        'Luxury PDF templates are included in Pro and Business plans. Upgrade to unlock them.',
        { plan: summary.label, nextPlan: 'Pro' }
      );
      return;
    }

    const downloads = planSummary ? summary.capabilities : { downloadsLimit: 5 };
    if (downloads.downloadsLimit !== Infinity && downloadsUsed >= downloads.downloadsLimit) {
      sendError(
        res,
        403,
        'DOWNLOAD_LIMIT_REACHED',
        `You've used all ${downloads.downloadsLimit} download(s) included with your plan. ` +
          'Upgrade to Pro (5 downloads) or Business (unlimited) for more.',
        {
          downloadsUsed,
          downloadsLimit: downloads.downloadsLimit,
          nextPlan: summary.capabilities.downloadsLimit === 3 ? 'Pro' : 'Business',
        }
      );
      return;
    }

    let pdfBuffer;
    try {
      pdfBuffer = buildResumePdf(draft, lang, { luxury: template === 'luxury' });
    } catch (err) {
      sendError(
        res,
        422,
        (err && err.code) || 'EMPTY_DRAFT',
        'Your draft is empty. Review the sections and try again.'
      );
      return;
    }

    await userRef.set({ downloadsUsed: FieldValue.increment(1) }, { merge: true });
    writeAudit(decoded.uid, {
      mime: 'application/pdf',
      bytes: pdfBuffer.length,
      plan: planId,
      outcome: 'ok',
      code: 'PDF_OK',
      found: [],
      missing: [],
    });

    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="resumora-resume-${lang}.pdf"`);
    res.status(200).send(pdfBuffer);
  }
);

// ---------------------------------------------------------------- personalized luxury docs

const LUXURY_ASSET_KINDS = Object.freeze({
  resume: 'resume',
  cover_letter: 'cover_letter',
  career_guide: 'career_guide',
});

function fileNameSafe(s) {
  return String(s || '')
    .replace(/[^A-Za-z0-9 _-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 60);
}

/**
 * generateLuxuryPdf — personalized, plan-gated luxury documents.
 * - 401 AUTH_REQUIRED
 * - 403 LUXURY_TEMPLATE_UPGRADE_REQUIRED for Basic
 * - Editing inputs consumes a free EDIT (lifetime allowance; 403 EDIT_LIMIT_REACHED
 *   at 0 remaining). Re-downloading with UNCHANGED inputs consumes a DOWNLOAD only.
 * - 403 DOWNLOAD_LIMIT_REACHED beyond the per-plan download allowance.
 * - Outputs: resume = 2 full pages; career_guide = 2 full pages;
 *   cover_letter = 1 full page. Content-Type application/pdf + Content-Disposition.
 */
exports.generateLuxuryPdf = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 60,
    memory: '512MiB',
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
    if (!rateLimit('resume', req, { max: 15, windowMs: 60_000 })) {
      sendError(res, 429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again.');
      return;
    }

    const decoded = await verifyIdToken(req);
    if (!decoded) {
      sendError(res, 401, 'AUTH_REQUIRED', 'Authentication required. Please sign in.');
      return;
    }

    // ACTIVE entitlement gate: a stale planId alone is never proof of access.
    // Unpaid, refunded and revoked accounts are rejected; authorized
    // complimentary access (planId 'advanced') is preserved.
    let ent;
    try {
      ent = await resolveActiveEntitlement(db, decoded.uid);
    } catch (err) {
      sendError(
        res,
        503,
        'ENTITLEMENT_LOOKUP_FAILED',
        'We could not verify your plan right now. Please try again in a moment.'
      );
      return;
    }
    if (!ent.active) {
      sendError(
        res,
        403,
        'ENTITLEMENT_INACTIVE',
        ent.reason === 'revoked'
          ? 'Your plan access has been revoked or refunded. Please purchase a plan to continue.'
          : 'An active purchased plan is required for this service.',
        { reason: ent.reason, plan: ent.plan }
      );
      return;
    }
    const planId = ent.plan || 'basic';
    const userRef = db.collection('users').doc(String(decoded.uid));
    const userSnap = await userRef.get();
    const userData = userSnap.data() || {};
    const downloadsUsed = Number(userData.downloadsUsed || 0);
    const caps = planSummary(planId, downloadsUsed);

    if (!caps.capabilities.luxuryPdfs) {
      sendError(
        res,
        403,
        'LUXURY_TEMPLATE_UPGRADE_REQUIRED',
        'Luxury PDFs are included in Pro and Business plans. Upgrade to unlock them.',
        { plan: caps.label, nextPlan: 'Pro' }
      );
      return;
    }

    const body = parseBody(req);
    const asset = String(body.asset || '').toLowerCase();
    if (!LUXURY_ASSET_KINDS[asset]) {
      sendError(res, 400, 'INVALID_ASSET', 'asset must be resume, cover_letter or career_guide.');
      return;
    }
    const inputs = body.inputs && typeof body.inputs === 'object' ? body.inputs : {};
    const lang =
      intake.detectLanguage(JSON.stringify(inputs)) !== 'en' &&
      ['fr', 'es'].includes(String(body.lang))
        ? String(body.lang)
        : ['en', 'fr', 'es'].includes(String(body.lang))
          ? String(body.lang)
          : 'en';

    // Load the client's real saved draft (structured JSON only, never the raw file).
    let draft = {};
    let draftVersion = 'v1';
    try {
      const snap = await db
        .collection('users')
        .doc(String(decoded.uid))
        .collection('resumeDrafts')
        .doc('latest')
        .get();
      if (snap.exists) {
        draft = (snap.data() || {}).parsed || {};
        draftVersion = String((snap.data() || {}).updatedAt || 'v1');
      }
    } catch {
      /* draft optional for cover letter */
    }

    // PREVIEW MODE: return the generated text for review/editing WITHOUT
    // consuming a download or an edit credit.
    if (String(body.mode || '') === 'preview_text') {
      if (asset === 'cover_letter') {
        return res.status(200).json({ ok: true, text: buildCoverLetterText(draft, inputs, lang) });
      }
      sendError(res, 400, 'PREVIEW_UNSUPPORTED', 'Text preview is available for cover letters.');
      return;
    }

    // CORRECTION (entitlement protection): cover letters, career reports and
    // luxury resume regenerations NEVER consume resume edit credits. Only the
    // per-plan DOWNLOAD allowance applies here; resume edits are consumed
    // exclusively by modifications through /api/resume/parse.

    const downloads = caps.capabilities;
    if (downloads.downloadsLimit !== Infinity && downloadsUsed >= downloads.downloadsLimit) {
      sendError(
        res,
        403,
        'DOWNLOAD_LIMIT_REACHED',
        `You've used all ${downloads.downloadsLimit} download(s) included with your plan. ` +
          'Upgrade to Pro (5 downloads) or Business (unlimited) for more.',
        { downloadsUsed, downloadsLimit: downloads.downloadsLimit }
      );
      return;
    }

    // Generate the personalized document.
    let pdfBuffer;
    let fileName;
    try {
      const name = fileNameSafe(draft.name || '');
      const prefix = name || 'Resumora';
      if (asset === 'cover_letter') {
        pdfBuffer = buildCoverLetter(draft, inputs, lang);
        const company = fileNameSafe(inputs.company || '');
        fileName = `${prefix}_Cover_Letter${company ? '_' + company : ''}.pdf`;
      } else if (asset === 'career_guide') {
        pdfBuffer = buildCareerPack(draft, inputs, lang);
        fileName = `${prefix}_Career_Action_Pack.pdf`;
      } else {
        pdfBuffer = buildResumeTwoPage(draft, lang, { luxury: true });
        fileName = `${prefix}_Resume.pdf`;
      }
    } catch (err) {
      console.error(
        '[generateLuxuryPdf] generation failed:',
        (err && err.code) || (err && err.message)
      );
      writeAudit(decoded.uid, {
        mime: 'application/pdf',
        bytes: 0,
        plan: planId,
        outcome: 'error',
        code: 'LUXURY_GENERATION_FAILED',
      });
      sendError(
        res,
        422,
        'LUXURY_GENERATION_FAILED',
        'We could not personalize this document yet. Upload a resume in Resume Studio first.'
      );
      return;
    }

    // Persist ONLY the download counter — luxury documents never consume edit
    // credits, and repeated downloads of unchanged documents never consume edits.
    await userRef.set({ downloadsUsed: FieldValue.increment(1) }, { merge: true });

    writeAudit(decoded.uid, {
      mime: 'application/pdf',
      bytes: pdfBuffer.length,
      plan: planId,
      outcome: 'ok',
      code: `LUXURY_${asset.toUpperCase()}_OK`,
      found: [],
      missing: [],
    });

    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${fileName}"`);
    res.status(200).send(pdfBuffer);
  }
);

// ---------------------------------------------------------------- Job Application Assistant (Pro/Business)

/**
 * analyzeJobMatch - analyzes a target job description against the client saved
 * resume. Pro/Business only (403 PRO_PLAN_REQUIRED for Basic). No credit
 * consumption. AI structured output validated against the source; deterministic
 * keyword-overlap fallback on AI failure. Never invents qualifications.
 */
exports.analyzeJobMatch = onRequest(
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
    if (!rateLimit('jobmatch', req, { max: 10, windowMs: 60_000 })) {
      sendError(res, 429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again.');
      return;
    }
    const decoded = await verifyIdToken(req);
    if (!decoded) {
      sendError(res, 401, 'AUTH_REQUIRED', 'Authentication required. Please sign in.');
      return;
    }
    // ACTIVE entitlement gate: a stale planId alone is never proof of access.
    // Unpaid, refunded and revoked accounts are rejected; authorized
    // complimentary access (planId 'advanced') is preserved.
    let ent;
    try {
      ent = await resolveActiveEntitlement(db, decoded.uid);
    } catch (err) {
      sendError(
        res,
        503,
        'ENTITLEMENT_LOOKUP_FAILED',
        'We could not verify your plan right now. Please try again in a moment.'
      );
      return;
    }
    if (!ent.active) {
      sendError(
        res,
        403,
        'ENTITLEMENT_INACTIVE',
        ent.reason === 'revoked'
          ? 'Your plan access has been revoked or refunded. Please purchase a plan to continue.'
          : 'An active purchased plan is required for this service.',
        { reason: ent.reason, plan: ent.plan }
      );
      return;
    }
    const planId = ent.plan || 'basic';
    const caps = getPlanCapabilities(planId);
    if (!caps.jobAssistant) {
      sendError(
        res,
        403,
        'PRO_PLAN_REQUIRED',
        'The Job Application Assistant is included in Pro and Business plans. Upgrade to unlock it.',
        { plan: caps.label, nextPlan: 'Pro' }
      );
      return;
    }
    const body = parseBody(req);
    const jobDescription = String(body.jobDescription || '').trim();
    if (jobDescription.length < 40) {
      sendError(
        res,
        400,
        'JOB_DESCRIPTION_REQUIRED',
        'Please paste the job description (at least a few sentences) to analyze.'
      );
      return;
    }
    const lang = ['en', 'fr', 'es'].includes(String(body.lang)) ? String(body.lang) : 'en';

    let draft = {};
    let matchDraftVersion = 'v1';
    let matchDraftError = null;
    try {
      const snap = await db
        .collection('users')
        .doc(String(decoded.uid))
        .collection('resumeDrafts')
        .doc('latest')
        .get();
      if (snap.exists) {
        draft = (snap.data() || {}).parsed || {};
        matchDraftVersion = String((snap.data() || {}).updatedAt || 'v1');
      }
    } catch (err) {
      // Database read failure is explicit — never treated as "no resume".
      matchDraftError = (err && err.code) || (err && err.message);
      console.error('[analyzeJobMatch] draft read failed:', matchDraftError);
    }
    if (matchDraftError) {
      sendError(
        res,
        503,
        'DB_UNAVAILABLE',
        'We could not read your saved resume right now. Please try again in a moment.'
      );
      return;
    }
    const draftText = JSON.stringify({
      summary: draft.summary || '',
      skills: draft.skills || [],
      experience: draft.experience || [],
      education: draft.education || [],
    });

    let result = null;
    let source = 'ai';
    try {
      const answer = await askGemini(intake.buildJobPrompt(jobDescription, draftText, lang));
      const json = extractJson(answer);
      if (json && typeof json === 'object') {
        const parsed = jobMatchSchema.parse(json);
        if ((parsed.keywords || []).length > 0) result = parsed;
      }
    } catch (err) {
      console.warn('[analyzeJobMatch] AI failed, deterministic fallback:', err && err.message);
    }
    if (!result) {
      const fb = intake.jobMatchFallback(jobDescription, draft);
      result = {
        responsibilities: [],
        requirements: [],
        keywords: fb.keywords,
        matchedSkills: fb.matchedSkills,
        missingSkills: fb.missingSkills,
        alignmentScore: fb.alignmentScore,
        transferableSkills: fb.matchedSkills,
        customizationSuggestions: [
          fb.matchedSkills.length
            ? 'Emphasize these matched keywords in your summary and experience bullets: ' +
              fb.matchedSkills.slice(0, 5).join(', ')
            : 'Tailor your summary to the posting language.',
        ],
        achievementSuggestions: intake.achievementSuggestions(jobDescription, draft),
        tailoredSummary: '',
      };
      source = 'fallback';
    }

    writeAudit(decoded.uid, {
      mime: 'application/json',
      bytes: jobDescription.length,
      plan: planId,
      outcome: 'ok',
      code: source === 'ai' ? 'JOB_MATCH_OK' : 'JOB_MATCH_FALLBACK',
      found: [],
      missing: [],
    });

    // Server-controlled approved preview: bound to this user + this exact draft
    // version. Saving later trusts ONLY this stored copy, never client input.
    const customizedPreview = intake.customizeDraftForJd(draft, result);
    try {
      await db
        .collection('users')
        .doc(String(decoded.uid))
        .collection('resumeCustomizations')
        .doc(matchDraftVersion)
        .set({
          customizedResume: customizedPreview,
          tailoredSummary: String(result.tailoredSummary || ''),
          jdHash: intake.hashString(jobDescription),
          at: new Date().toISOString(),
        });
    } catch (err) {
      console.warn(
        '[analyzeJobMatch] preview store failed:',
        (err && err.code) || (err && err.message)
      );
    }

    res.status(200).json({
      ok: true,
      code: 'OK',
      source,
      lang,
      job: {
        responsibilities: result.responsibilities || [],
        requirements: result.requirements || [],
        keywords: result.keywords || [],
      },
      match: {
        matchedSkills: result.matchedSkills || [],
        missingSkills: result.missingSkills || [],
        alignmentScore: Math.max(0, Math.min(100, Number(result.alignmentScore) || 0)),
      },
      tailoredSummary: result.tailoredSummary || '',
      customizedResume: customizedPreview,
      draftVersion: matchDraftVersion,
      transferableSkills: result.transferableSkills || [],
      customizationSuggestions: result.customizationSuggestions || [],
      achievementSuggestions: result.achievementSuggestions || [],
    });
  }
);

// ---------------------------------------------------------------- Career services (Business / interview prep Pro)

const CAREER_ACTIONS = Object.freeze([
  'background_analysis',
  'career_strategy',
  'occupation_matching',
  'alternative_careers',
  'linkedin_optimization',
  'interview_questions',
  'interview_answers',
  'difficult_questions',
  'introduction_pitch',
  'salary_negotiation',
  'follow_up_email',
  'thank_you_email',
]);
// interview_questions is a PRO entitlement (P13); everything else is Business-only.
const PRO_CAREER_ACTIONS = new Set(['interview_questions', 'career_strategy']);

const careerSchema = z.object({
  sections: z
    .array(
      z.object({
        title: z.string().catch(''),
        lines: strArr(),
      })
    )
    .catch([]),
});

/**
 * careerServices - plan-gated personalized career development services.
 * Pro: interview_questions. Business: all actions. Never invents facts;
 * deterministic professional fallbacks when the AI is unavailable.
 * No credit consumption.
 */
exports.careerServices = onRequest(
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
    if (!rateLimit('career', req, { max: 15, windowMs: 60_000 })) {
      sendError(res, 429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again.');
      return;
    }
    const decoded = await verifyIdToken(req);
    if (!decoded) {
      sendError(res, 401, 'AUTH_REQUIRED', 'Authentication required. Please sign in.');
      return;
    }
    // ACTIVE entitlement gate: a stale planId alone is never proof of access.
    // Unpaid, refunded and revoked accounts are rejected; authorized
    // complimentary access (planId 'advanced') is preserved.
    let ent;
    try {
      ent = await resolveActiveEntitlement(db, decoded.uid);
    } catch (err) {
      sendError(
        res,
        503,
        'ENTITLEMENT_LOOKUP_FAILED',
        'We could not verify your plan right now. Please try again in a moment.'
      );
      return;
    }
    if (!ent.active) {
      sendError(
        res,
        403,
        'ENTITLEMENT_INACTIVE',
        ent.reason === 'revoked'
          ? 'Your plan access has been revoked or refunded. Please purchase a plan to continue.'
          : 'An active purchased plan is required for this service.',
        { reason: ent.reason, plan: ent.plan }
      );
      return;
    }
    const planId = ent.plan || 'basic';
    const caps = getPlanCapabilities(planId);

    const body = parseBody(req);
    const action = String(body.action || '').toLowerCase();
    if (!CAREER_ACTIONS.includes(action)) {
      sendError(res, 400, 'INVALID_ACTION', 'Unknown career service action.');
      return;
    }
    const isProAction = PRO_CAREER_ACTIONS.has(action);
    if (isProAction && !caps.jobAssistant) {
      sendError(
        res,
        403,
        'PRO_PLAN_REQUIRED',
        'Interview preparation is included in Pro and Business plans. Upgrade to unlock it.',
        { plan: caps.label, nextPlan: 'Pro' }
      );
      return;
    }
    if (!isProAction && !caps.careerServices) {
      sendError(
        res,
        403,
        'BUSINESS_PLAN_REQUIRED',
        'This career development service is included in the Business plan. Upgrade to unlock it.',
        { plan: caps.label, nextPlan: 'Business' }
      );
      return;
    }

    const inputs = body.inputs && typeof body.inputs === 'object' ? body.inputs : {};
    const lang = ['en', 'fr', 'es'].includes(String(body.lang)) ? String(body.lang) : 'en';

    let draft = {};
    try {
      const snap = await db
        .collection('users')
        .doc(String(decoded.uid))
        .collection('resumeDrafts')
        .doc('latest')
        .get();
      if (snap.exists) draft = (snap.data() || {}).parsed || {};
    } catch {
      /* fallback works without a draft */
    }
    const draftText = JSON.stringify(draft);

    let result = null;
    let source = 'ai';
    try {
      const answer = await askGemini(intake.buildCareerPrompt(action, draftText, inputs, lang));
      const json = extractJson(answer);
      if (json && json.sections && json.sections.length) {
        const parsed = careerSchema.parse(json);
        if (parsed.sections.length) result = parsed;
      }
    } catch (err) {
      console.warn('[careerServices] AI failed, deterministic fallback:', err && err.message);
    }
    if (!result) {
      result = intake.careerServiceFallback(action, draft, inputs);
      source = 'fallback';
    }

    writeAudit(decoded.uid, {
      mime: 'application/json',
      bytes: draftText.length,
      plan: planId,
      outcome: 'ok',
      code: source === 'ai' ? 'CAREER_OK' : 'CAREER_FALLBACK',
      found: [],
      missing: [],
    });

    res.status(200).json({
      ok: true,
      code: 'OK',
      source,
      action,
      lang,
      sections: result.sections || [],
    });
  }
);

// ---------------------------------------------------------------- Resume customization (Pro/Business)

/**
 * customizeResume - persists an actual tailored resume (not just suggestions):
 * summary swapped to the tailored version, skills reordered to match the job,
 * all other facts verbatim. Modification semantics: consumes one free edit
 * (transactional, deduped by requestId, unchanged-safe), Pro/Business only.
 */
exports.customizeResume = onRequest(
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
    if (!rateLimit('resume', req, { max: 10, windowMs: 60_000 })) {
      sendError(res, 429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again.');
      return;
    }
    const decoded = await verifyIdToken(req);
    if (!decoded) {
      sendError(res, 401, 'AUTH_REQUIRED', 'Authentication required. Please sign in.');
      return;
    }
    // ACTIVE entitlement gate: a stale planId alone is never proof of access.
    // Unpaid, refunded and revoked accounts are rejected; authorized
    // complimentary access (planId 'advanced') is preserved.
    let ent;
    try {
      ent = await resolveActiveEntitlement(db, decoded.uid);
    } catch (err) {
      sendError(
        res,
        503,
        'ENTITLEMENT_LOOKUP_FAILED',
        'We could not verify your plan right now. Please try again in a moment.'
      );
      return;
    }
    if (!ent.active) {
      sendError(
        res,
        403,
        'ENTITLEMENT_INACTIVE',
        ent.reason === 'revoked'
          ? 'Your plan access has been revoked or refunded. Please purchase a plan to continue.'
          : 'An active purchased plan is required for this service.',
        { reason: ent.reason, plan: ent.plan }
      );
      return;
    }
    const planId = ent.plan || 'basic';
    const caps = getPlanCapabilities(planId);
    if (!caps.jobAssistant) {
      sendError(
        res,
        403,
        'PRO_PLAN_REQUIRED',
        'Job-specific resume customization is included in Pro and Business plans. Upgrade to unlock it.',
        { plan: caps.label, nextPlan: 'Pro' }
      );
      return;
    }

    const body = parseBody(req);
    const requestId = String(body.requestId || '')
      .trim()
      .slice(0, 64);
    const clientDraftVersion = String(body.draftVersion || '').trim();
    if (!clientDraftVersion) {
      sendError(
        res,
        400,
        'DRAFT_VERSION_REQUIRED',
        'The draft version is required to save the tailored resume.'
      );
      return;
    }

    const userRef = db.collection('users').doc(String(decoded.uid));
    const draftRef = db
      .collection('users')
      .doc(String(decoded.uid))
      .collection('resumeDrafts')
      .doc('latest');

    let draft = {};
    let draftVersion = 'v1';
    try {
      const snap = await draftRef.get();
      if (snap.exists) {
        draft = (snap.data() || {}).parsed || {};
        draftVersion = String((snap.data() || {}).updatedAt || 'v1');
      }
    } catch (err) {
      console.error(
        '[customizeResume] draft read failed:',
        (err && err.code) || (err && err.message)
      );
      sendError(
        res,
        503,
        'DB_UNAVAILABLE',
        'We could not read your saved resume right now. Please try again.'
      );
      return;
    }
    if (!draft || !(draft.name || draft.summary || (draft.experience || []).length)) {
      sendError(
        res,
        422,
        'NO_RESUME_DRAFT',
        'Upload a resume in Resume Studio first, then customize it here.'
      );
      return;
    }

    // Server-controlled approved preview: stored by analyzeJobMatch, bound to
    // the authenticated user + the exact draft version. The client-supplied
    // values are NEVER trusted as proof of approval.
    let customized = null;
    let approvedSummary = '';
    try {
      const previewSnap = await db
        .collection('users')
        .doc(String(decoded.uid))
        .collection('resumeCustomizations')
        .doc(clientDraftVersion)
        .get();
      if (previewSnap.exists) {
        customized = (previewSnap.data() || {}).customizedResume || null;
        approvedSummary = String((previewSnap.data() || {}).tailoredSummary || '').trim();
      }
    } catch (err) {
      console.error(
        '[customizeResume] preview read failed:',
        (err && err.code) || (err && err.message)
      );
      sendError(
        res,
        503,
        'DB_UNAVAILABLE',
        'We could not verify your preview right now. Please try again.'
      );
      return;
    }
    if (!customized) {
      sendError(
        res,
        409,
        'PREVIEW_NOT_FOUND',
        'The approved preview is no longer available. Please re-run the job analysis.'
      );
      return;
    }

    // Integrity: the stored preview must still match the current saved resume.
    const validation = intake.validateCustomization(draft, customized, approvedSummary);
    if (!validation.ok) {
      sendError(
        res,
        409,
        'PREVIEW_STALE',
        'The resume changed since the preview was approved. Please re-run the job analysis.',
        { problems: validation.problems }
      );
      return;
    }

    // Atomic save with modification semantics (dedup → unchanged → stale →
    // gate → consume). The draft version is re-checked INSIDE the transaction.
    let txnResult;
    try {
      txnResult = await runDraftEditTransaction(db, {
        userRef,
        draftRef,
        requestId,
        draft: customized,
        planId,
        expectedVersion: clientDraftVersion,
        draftFields: { customizedForJd: true },
      });
    } catch (err) {
      console.error(
        '[customizeResume] transaction failed:',
        (err && err.code) || (err && err.message)
      );
      sendError(
        res,
        503,
        'DB_UNAVAILABLE',
        'We could not save your tailored resume right now. Please try again.'
      );
      return;
    }

    if (txnResult.kind === 'stale') {
      sendError(
        res,
        409,
        'DRAFT_CHANGED',
        'Your resume changed since you previewed the tailoring. Please re-run the job analysis.',
        { editsUsed: txnResult.editsUsed }
      );
      return;
    }

    if (txnResult.kind === 'gated') {
      sendError(
        res,
        403,
        'EDIT_LIMIT_REACHED',
        `You've used all ${txnResult.limit} free edit(s) included with your plan. Upgrade for more.`,
        { editsUsed: txnResult.editsUsed, editsLimit: txnResult.limit, plan: caps.label }
      );
      return;
    }

    writeAudit(decoded.uid, {
      mime: 'application/json',
      bytes: JSON.stringify(customized).length,
      plan: planId,
      outcome: 'ok',
      code: 'CUSTOMIZE_OK',
      found: [],
      missing: [],
    });

    res.status(200).json({
      ok: true,
      code: 'OK',
      parsed: txnResult.parsed,
      editConsumed: txnResult.kind === 'consume',
      unchanged: txnResult.kind === 'unchanged',
      dedupe: txnResult.kind === 'dedupe',
      plan: {
        ...planSummary(planId, 0),
        editsRemaining: Math.max(0, (getPlanCapabilities(planId).edits || 1) - txnResult.editsUsed),
      },
    });
  }
);

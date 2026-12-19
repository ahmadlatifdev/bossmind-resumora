/**
 * Admin audit logging — server-only, redacted, non-blocking.
 *
 * Writes to Firestore `admin_audit` (denied to clients via firestore.rules;
 * read back only through the gated getAdminAuditLogs endpoint).
 * Never logs passwords, OTPs, tokens, raw resume/JD PII, or secrets.
 */
'use strict';

const { FieldValue } = require('firebase-admin/firestore');

const AUDIT_COLLECTION = 'admin_audit';

/** Strip anything that looks like a secret/token/PII from a free-text summary. */
function redact(input) {
  return String(input == null ? '' : input)
    .replace(
      /\b(password|otp|token|secret|api[_-]?key|authorization|bearer)\b\s*[=:]\s*\S+/gi,
      '$1=***'
    )
    .slice(0, 300);
}

/**
 * @param {import('firebase-admin/firestore').Firestore} db
 * @param {object} entry { actorLevel, endpoint, action, targetId, summary, ip, userAgent, success, errorCode, requestId }
 */
async function logAudit(db, entry = {}) {
  try {
    await db.collection(AUDIT_COLLECTION).add({
      actorLevel: String(entry.actorLevel || 'admin').slice(0, 20),
      endpoint: String(entry.endpoint || '').slice(0, 140),
      action: String(entry.action || '').slice(0, 140),
      targetId: String(entry.targetId || '').slice(0, 200),
      summary: redact(entry.summary),
      ip: String(entry.ip || '').slice(0, 80),
      userAgent: String(entry.userAgent || '').slice(0, 200),
      success: Boolean(entry.success),
      errorCode: String(entry.errorCode || '').slice(0, 40),
      requestId: String(entry.requestId || '').slice(0, 80),
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    // Audit write failure must never crash the main operation.
    console.error('[audit] write failed:', err && err.message ? err.message : String(err));
  }
}

module.exports = { logAudit, redact, AUDIT_COLLECTION };

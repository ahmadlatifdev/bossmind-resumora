/**
 * Firebase App Check verification (gated scaffolding).
 *
 * App Check lets only requests carrying a valid reCAPTCHA Enterprise token
 * reach Cloud Functions, blocking bots/scripts from spamming AI or checkout.
 *
 * GATED: enforcement only activates once APP_CHECK_ENFORCED=true is set AND a
 * reCAPTCHA Enterprise site key has been registered in the Firebase console
 * (and VITE_FIREBASE_APP_CHECK_SITE_KEY is provided to the client at build).
 * Until then this is a no-op so existing traffic is never broken.
 *
 * Enable (3 steps, see docs/RUNBOOK.md):
 *   1. Firebase Console → App Check → register reCAPTCHA Enterprise app.
 *   2. Build the client with VITE_FIREBASE_APP_CHECK_SITE_KEY=<site key>.
 *   3. Deploy functions with APP_CHECK_ENFORCED=true (non-secret env var).
 */
'use strict';

function appCheckEnforced() {
  const v = String(process.env.APP_CHECK_ENFORCED || '')
    .trim()
    .toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

/**
 * @param {object} req Express-style request
 * @returns {Promise<{ enforced: boolean, ok: boolean, reason?: string }>}
 */
async function verifyAppCheck(req) {
  if (!appCheckEnforced()) {
    return { enforced: false, ok: true };
  }
  const token = String(
    req.headers['x-firebase-appcheck'] || req.headers['X-Firebase-AppCheck'] || ''
  ).trim();
  if (!token) {
    return { enforced: true, ok: false, reason: 'missing_app_check_token' };
  }
  try {
    const { getAppCheck } = require('firebase-admin/app-check');
    await getAppCheck().verifyToken(token);
    return { enforced: true, ok: true };
  } catch {
    return { enforced: true, ok: false, reason: 'invalid_app_check_token' };
  }
}

module.exports = { verifyAppCheck, appCheckEnforced };

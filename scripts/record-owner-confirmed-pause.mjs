#!/usr/bin/env node
/**
 * Record the owner's manual pause of Google Ads campaign "Power Resume Builder"
 * as OWNER_CONFIRMED_PAUSED, pending independent API readback verification.
 *
 * Preserves SETUP_SAFETY_HOLD and persists ownerManualPause so automation will
 * never automatically re-enable the owner-paused campaign. Does not touch
 * provider billing, budgets, or campaigns.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PROJECT = 'resumora-live';
const token =
  String(process.env.GCLOUD_ACCESS_TOKEN || process.env.FIREBASE_ACCESS_TOKEN || '').trim() ||
  readFileSync(join(process.env.TEMP || '/tmp', 'gtok.txt'), 'utf8').trim();
if (!token) {
  console.error('Missing access token');
  process.exit(1);
}
const now = new Date().toISOString();
const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

const str = (value) => ({ stringValue: String(value) });
const bool = (value) => ({ booleanValue: Boolean(value) });
const arr = (values) => ({ arrayValue: { values: values.map(str) } });
const readArray = (field) =>
  (field && field.arrayValue && Array.isArray(field.arrayValue.values)
    ? field.arrayValue.values.map((v) => String(v.stringValue || ''))
    : []
  ).filter(Boolean);

async function getDoc(path) {
  const r = await fetch(`${base}/${path}`, { headers });
  if (r.status === 404) return { fields: {} };
  if (!r.ok) {
    throw new Error(`GET ${path} failed ${r.status}: ${(await r.text()).slice(0, 200)}`);
  }
  const doc = await r.json();
  return { ...doc, fields: doc.fields || {} };
}

async function patchDoc(path, fields) {
  const r = await fetch(`${base}/${path}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ fields }),
  });
  if (!r.ok) {
    throw new Error(`PATCH ${path} failed ${r.status}: ${(await r.text()).slice(0, 300)}`);
  }
  return r.json();
}

// 1) Persistent global safety control: preserve SETUP_SAFETY_HOLD, record owner pause.
const safety = await getDoc('ads_guardrails/global_safety_control');
const sFields = safety.fields;
sFields.active = bool(true);
sFields.safetyHold = str('SETUP_SAFETY_HOLD');
sFields.holdType = str('SETUP_SAFETY_HOLD');
sFields.reason = str(
  'SETUP_SAFETY_HOLD preserved: owner manually paused Power Resume Builder; pending independent API verification'
);
sFields.updatedAtIso = str(now);
sFields.ownerConfirmedPauseUpdatedAt = str(now);

const pps =
  (sFields.platformPauseStatus &&
    sFields.platformPauseStatus.mapValue &&
    sFields.platformPauseStatus.mapValue.fields) ||
  {};
pps.google_ads = {
  mapValue: {
    fields: {
      status: str('OWNER_CONFIRMED_PAUSED'),
      verifiedPaused: bool(false),
      ownerConfirmedPaused: bool(true),
      pendingIndependentVerification: bool(true),
      ownerConfirmedAt: str(now),
      ownerConfirmedBy: str('owner'),
      campaignName: str('Power Resume Builder'),
      accountId: str('9753489156'),
      note: str(
        'Owner manually paused Power Resume Builder in Google Ads account 975-348-9156; pending independent API readback verification.'
      ),
      checkedAt: str(now),
    },
  },
};
sFields.platformPauseStatus = { mapValue: { fields: pps } };
sFields.ownerConfirmedPausedPlatforms = arr([
  ...new Set([...readArray(sFields.ownerConfirmedPausedPlatforms), 'google_ads']),
]);
sFields.unverifiedPlatforms = arr([
  ...new Set([...readArray(sFields.unverifiedPlatforms), 'google_ads']),
]);
sFields.verifiedPausedPlatforms = arr(
  readArray(sFields.verifiedPausedPlatforms).filter((p) => p !== 'google_ads')
);
await patchDoc('ads_guardrails/global_safety_control', sFields);
console.log(
  'Recorded OWNER_CONFIRMED_PAUSED (pending API verification); SETUP_SAFETY_HOLD preserved.'
);

// 2) Persist owner manual pause so controller can never auto-resume it.
const control = await getDoc('ads_guardrails/google_ads_control');
const cFields = control.fields;
cFields.ownerManualPause = bool(true);
cFields.ownerConfirmedPaused = bool(true);
cFields.ownerManualPauseReason = str('owner_confirmed_manual_pause_power_resume_builder');
cFields.ownerManualPauseSource = str('owner_manual_ui');
cFields.ownerManualPauseUpdatedAt = str(now);
cFields.ownerConfirmedPausedAt = str(now);
cFields.updatedAtIso = str(now);
cFields.updatedBy = str('system');
await patchDoc('ads_guardrails/google_ads_control', cFields);
console.log('Persisted google_ads_control.ownerManualPause=true (no auto-resume).');

// 3) Audit history.
await patchDoc('admin_audit/owner_confirmed_pause_20261221', {
  actorLevel: str('system'),
  endpoint: str('owner_confirmed_pause'),
  action: str('OWNER_CONFIRMED_PAUSED'),
  targetId: str('9753489156'),
  summary: str(
    'Owner confirmed Power Resume Builder manually paused in Google Ads account 975-348-9156. Recorded OWNER_CONFIRMED_PAUSED pending independent read-only API verification; SETUP_SAFETY_HOLD preserved; controller ownerManualPause=true prevents auto-reactivation.'
  ),
  success: bool(true),
  createdAt: str(now),
});
console.log('Admin audit written.');

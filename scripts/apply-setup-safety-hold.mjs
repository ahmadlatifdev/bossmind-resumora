#!/usr/bin/env node
/**
 * Apply persistent SETUP_SAFETY_HOLD to Firestore (global paid-advertising lock).
 * Never touches provider billing or campaigns. Records unverified platforms
 * explicitly so the dashboard never claims paused without verification.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PROJECT = 'resumora-live';
const token = readFileSync(join(process.env.TEMP || '/tmp', 'gtok.txt'), 'utf8').trim();
const now = new Date().toISOString();
const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

const fields = {
  active: { booleanValue: true },
  safetyHold: { stringValue: 'SETUP_SAFETY_HOLD' },
  holdType: { stringValue: 'SETUP_SAFETY_HOLD' },
  reason: {
    stringValue:
      'Phase 1 emergency safety hold: protection NOT CONNECTED; Google Ads may still spend until manually paused',
  },
  globalEmergencyStop: { booleanValue: false },
  verifiedPausedPlatforms: { arrayValue: { values: [] } },
  unverifiedPlatforms: {
    arrayValue: {
      values: ['google_ads', 'meta_ads', 'linkedin_ads', 'tiktok_ads'].map((v) => ({
        stringValue: v,
      })),
    },
  },
  platformPauseStatus: {
    mapValue: {
      fields: Object.fromEntries(
        ['google_ads', 'meta_ads', 'linkedin_ads', 'tiktok_ads'].map((p) => [
          p,
          {
            mapValue: {
              fields: {
                status: { stringValue: 'UNVERIFIED — MAY STILL SPEND' },
                verifiedPaused: { booleanValue: false },
                checkedAt: { stringValue: now },
              },
            },
          },
        ])
      ),
    },
  },
  updatedBy: { stringValue: 'system' },
  updatedAtIso: { stringValue: now },
  createdAt: { stringValue: now },
};

const r = await fetch(`${base}/ads_guardrails/global_safety_control`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({ fields }),
});
if (!r.ok) {
  console.error('Safety hold write failed', r.status, (await r.text()).slice(0, 300));
  process.exit(1);
}
console.log('SETUP_SAFETY_HOLD active -> ads_guardrails/global_safety_control');

const audit = {
  fields: {
    actorLevel: { stringValue: 'system' },
    endpoint: { stringValue: 'phase1_safety_hold' },
    action: { stringValue: 'SETUP_SAFETY_HOLD' },
    targetId: { stringValue: '9753489156' },
    summary: {
      stringValue:
        'SETUP_SAFETY_HOLD applied. Google Ads Power Resume Builder live status UNVERIFIED — MAY STILL SPEND (no API creds / browser login rejected). Manual pause required immediately.',
    },
    success: { booleanValue: true },
    createdAt: { stringValue: now },
  },
};
const a = await fetch(`${base}/admin_audit/phase1_safety_hold_20261221`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify(audit),
});
console.log('audit', a.ok ? 'OK' : `FAIL ${a.status}`);

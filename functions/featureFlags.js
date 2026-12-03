/**
 * Admin-gated feature-flag write endpoint.
 * Flips `settings/features` → { <key>: boolean } (e.g. videos_enabled).
 * The client reads the flag via Firestore (public read); only the admin can write it.
 */
'use strict';

const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { assertAdminAccess } = require('./lib/adminGateAuth');

const db = getFirestore();
const adminRefundPassword = defineSecret('ADMIN_REFUND_PASSWORD');

// Whitelist — only known feature flags may be toggled from the admin UI.
const ALLOWED_KEYS = new Set(['videos_enabled']);

function readAdminPassword() {
  return (
    process.env.ADMIN_REFUND_PASSWORD ||
    process.env.ADMIN_PASSWORD ||
    process.env.SELF_HEAL_ADMIN_PASSWORD ||
    ''
  );
}

function adminCors(res, req) {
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
  res.set('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Password');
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

exports.setFeatureFlag = onRequest(
  {
    region: 'us-central1',
    cors: false,
    timeoutSeconds: 30,
    memory: '256MiB',
    secrets: [adminRefundPassword],
  },
  async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    try {
      await assertAdminAccess(req, db, readAdminPassword());
    } catch (err) {
      res.status(err.statusCode || 401).json({ error: err.message || 'Unauthorized' });
      return;
    }

    const body = parseBody(req);
    const key = String(body.key || '').trim();
    const value = body.value;
    if (!ALLOWED_KEYS.has(key)) {
      res.status(400).json({
        error: `Unknown feature flag "${key}". Allowed: ${[...ALLOWED_KEYS].join(', ')}`,
      });
      return;
    }
    if (typeof value !== 'boolean') {
      res.status(400).json({ error: 'value must be a boolean' });
      return;
    }

    await db
      .collection('settings')
      .doc('features')
      .set({ [key]: value, updated_at: FieldValue.serverTimestamp() }, { merge: true });

    res.status(200).json({ ok: true, key, value });
  }
);

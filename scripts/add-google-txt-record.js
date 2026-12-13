#!/usr/bin/env node
/**
 * add-google-txt-record.js — inject the Google Workspace domain-verification
 * TXT record into DNS via the Cloudflare API.
 *
 * Blocks on Google Workspace domain registration (incident
 * incident-2026-12-13-google-workspace-domain-lock). Once Google Support
 * returns the TXT value (e.g. "google-site-verification=…" or the Workspace
 * verification token), run this to publish it — no dashboard login needed.
 *
 * Requirements (set before running):
 *   CLOUDFLARE_API_TOKEN  — Cloudflare API token with Zone.DNS edit on resumora.net
 *   CLOUDFLARE_ZONE_ID    — optional; if unset, auto-resolved from the zone name
 *
 * Usage:
 *   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ZONE_ID=... \
 *     node scripts/add-google-txt-record.js --domain resumora.net \
 *       --name "@" --value "google-site-verification=ABCDEF..."
 *
 * The TXT record is upserted (idempotent): if an identical record already
 * exists, it is left untouched and reported.
 */
'use strict';

const ZONE_NAME = 'resumora.net';

function flag(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : '';
}

const domain = flag('domain') || ZONE_NAME;
const name = flag('name') || '@';
const value = flag('value') || '';

if (!value) {
  console.error(
    'Missing --value. Usage: node scripts/add-google-txt-record.js --name "@" --value "<TXT value from Google>"'
  );
  process.exit(2);
}

const token = process.env.CLOUDFLARE_API_TOKEN || '';
let zoneId = process.env.CLOUDFLARE_ZONE_ID || '';

if (!token) {
  console.error('CLOUDFLARE_API_TOKEN is not set.');
  console.error(
    '  Create one at https://dash.cloudflare.com/profile/api-tokens (Zone → DNS → Edit on ' +
      domain +
      ').'
  );
  process.exit(2);
}

const BASE = 'https://api.cloudflare.com/client/v4';

async function cf(path, opts = {}) {
  const r = await fetch(BASE + path, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) {
    throw new Error(
      `Cloudflare ${path} → HTTP ${r.status}: ${JSON.stringify(j.errors || j).slice(0, 300)}`
    );
  }
  return j.result;
}

(async () => {
  // 1. Resolve zone id if not supplied.
  if (!zoneId) {
    const zones = await cf('/zones?name=' + encodeURIComponent(domain));
    if (!zones || !zones.length) {
      console.error(
        'No Cloudflare zone found for ' + domain + '. Set CLOUDFLARE_ZONE_ID explicitly.'
      );
      process.exit(2);
    }
    zoneId = zones[0].id;
    console.log('Resolved zone ' + domain + ' → id ' + zoneId);
  }

  // 2. Idempotent check: does this TXT record already exist?
  const existing = await cf(
    `/zones/${zoneId}/dns_records?type=TXT&name=${encodeURIComponent(name + '.' + domain)}`
  );
  const match = (existing || []).find((r) => r.content === value || r.content === `"${value}"`);
  if (match) {
    console.log('TXT record already present (id ' + match.id + ') — nothing to do.');
    return;
  }

  // 3. Upsert the TXT record.
  const record = await cf(`/zones/${zoneId}/dns_records`, {
    method: 'POST',
    body: JSON.stringify({
      type: 'TXT',
      name: name + '.' + domain,
      content: value,
      ttl: 1, // auto
      comment: 'Google Workspace domain verification',
    }),
  });
  console.log('Created TXT record:');
  console.log('  name=' + record.name);
  console.log('  content=' + record.content);
  console.log('  id=' + record.id);
  console.log('\nVerify with: dig TXT ' + record.name + ' @1.1.1.1');
})().catch((err) => {
  console.error('ERROR: ' + (err && err.message ? err.message : err));
  process.exit(1);
});

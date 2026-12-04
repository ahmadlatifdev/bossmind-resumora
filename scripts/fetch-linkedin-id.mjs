#!/usr/bin/env node
/**
 * Fetch the LinkedIn Organization ID (LINKEDIN_ORG_ID) for the authenticated
 * token, and write it into root .env.
 *
 * Usage: node scripts/fetch-linkedin-id.mjs
 * Requires LINKEDIN_ACCESS_TOKEN in .env.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_PATH = path.join(ROOT, '.env');

function envVal(n) {
  const env = readFileSync(ENV_PATH, 'utf8');
  const l = env.split(/\r?\n/).map((x) => x.trim()).find((x) => x.startsWith(n + '='));
  return l ? l.split('=').slice(1).join('=').trim() : '';
}

const token = envVal('LINKEDIN_ACCESS_TOKEN');
if (!token) { console.error('✗ LINKEDIN_ACCESS_TOKEN not set in .env'); process.exit(1); }

// Find organizations the token administers.
const res = await fetch(
  'https://api.linkedin.com/v2/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED',
  { headers: { Authorization: `Bearer ${token}`, 'X-Restli-Protocol-Version': '2.0.0' } }
);
const data = await res.json().catch(() => ({}));
const elements = data.elements || [];
const orgIds = elements
  .map((e) => { const m = String(e.organization || '').match(/organization:(\d+)/); return m ? m[1] : null; })
  .filter(Boolean);

if (!orgIds.length) {
  console.error('✗ no organizations found for this token.');
  console.error('  response:', JSON.stringify(data).slice(0, 300));
  process.exit(1);
}

const orgId = orgIds[0];
console.log('LinkedIn Organization ID:', orgId);

const env = readFileSync(ENV_PATH, 'utf8');
const lines = env.split(/\r?\n/);
const out = [];
let wrote = false;
for (const line of lines) {
  const key = (line.split('=')[0] || '').trim();
  if (key === 'LINKEDIN_ORG_ID') { out.push(`LINKEDIN_ORG_ID=${orgId}`); wrote = true; }
  else out.push(line);
}
if (!wrote) out.push(`LINKEDIN_ORG_ID=${orgId}`);
writeFileSync(ENV_PATH, out.join('\n'));
console.log(`✓ wrote LINKEDIN_ORG_ID=${orgId} to .env`);

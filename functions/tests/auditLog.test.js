'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { redact, AUDIT_COLLECTION } = require('../lib/auditLog');

test('audit collection is admin_audit', () => {
  assert.equal(AUDIT_COLLECTION, 'admin_audit');
});

test('redact strips password/token/secret values', () => {
  assert.equal(redact('password=hunter2'), 'password=***');
  assert.equal(redact('token=abc123'), 'token=***');
  assert.equal(redact('api_key=sk_live_123'), 'api_key=***');
  assert.equal(redact('token: abc123'), 'token=***');
});

test('redact leaves normal text intact', () => {
  const clean = 'project status -> active';
  assert.equal(redact(clean), clean);
});

test('redact truncates long summaries to 300 chars', () => {
  const long = 'x'.repeat(1000);
  assert.equal(redact(long).length, 300);
});

test('redact handles null/undefined', () => {
  assert.equal(redact(null), '');
  assert.equal(redact(undefined), '');
});

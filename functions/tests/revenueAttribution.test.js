const test = require('node:test');
const assert = require('node:assert/strict');

const {
  splitClientReference,
  parseAttributionQuery,
  resolveAttribution,
  channelFromAttribution,
} = require('../lib/stripeEventProcessor');

test('plain client_reference_id stays a plain uid', () => {
  const r = splitClientReference('uid_123');
  assert.equal(r.uid, 'uid_123');
  assert.equal(r.attribution, '');
});

test('compound client_reference_id splits on first pipe only', () => {
  const r = splitClientReference(
    'uid_123|utm_source=facebook&utm_campaign=launch_first20&fbclid=abc|def'
  );
  assert.equal(r.uid, 'uid_123');
  assert.equal(r.attribution, 'utm_source=facebook&utm_campaign=launch_first20&fbclid=abc|def');
});

test('attribution query keeps only allow-listed keys', () => {
  const a = parseAttributionQuery(
    'utm_source=google&utm_medium=paid&gclid=xyz&email=leak@example.com'
  );
  assert.equal(a.utm_source, 'google');
  assert.equal(a.utm_medium, 'paid');
  assert.equal(a.gclid, 'xyz');
  assert.equal(a.email, undefined);
});

test('resolveAttribution merges metadata + compound ref (ref wins)', () => {
  const a = resolveAttribution({
    metadata: { attribution: 'utm_source=linkedin&utm_campaign=old' },
    client_reference_id: 'uid_1|utm_source=facebook&utm_campaign=launch_first20&fbclid=abc',
  });
  assert.equal(a.utm_source, 'facebook');
  assert.equal(a.utm_campaign, 'launch_first20');
  assert.equal(a.fbclid, 'abc');
});

test('channel mapping: fbclid/gclid/linkedin/direct', () => {
  assert.equal(channelFromAttribution({ fbclid: 'x' }), 'meta');
  assert.equal(channelFromAttribution({ utm_source: 'instagram' }), 'meta');
  assert.equal(channelFromAttribution({ gclid: 'x' }), 'google');
  assert.equal(channelFromAttribution({ utm_source: 'linkedin' }), 'linkedin');
  assert.equal(channelFromAttribution({}), 'direct');
});

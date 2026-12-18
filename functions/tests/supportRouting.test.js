/**
 * Verification for advanced-support routing.
 * Run: node functions/tests/supportRouting.test.js
 */
'use strict';
const assert = require('node:assert');

const { resolveSupportEmail, ADVANCED_SUPPORT_PLAN_IDS } = require('../lib/supportTeam');
const { resolveFaqReply, SUPPORT_EMAIL } = require('../lib/supportResponses');

let pass = 0;

function check(name, actual, expected) {
  assert.strictEqual(actual, expected, name);
  pass += 1;
  console.log(`  ok  ${name}`);
}

console.log('supportTeam.resolveSupportEmail:');
// Standard plans keep the default inbox regardless of language.
check('basic/en -> standard', resolveSupportEmail('basic', 'en'), 'bossmind369@gmail.com');
check('balanced/fr -> standard', resolveSupportEmail('balanced', 'fr'), 'bossmind369@gmail.com');
check('basic/es -> standard', resolveSupportEmail('basic', 'es'), 'bossmind369@gmail.com');
check('(none)/en -> standard', resolveSupportEmail(undefined, 'en'), 'bossmind369@gmail.com');
// Advanced plans (Business=professional, Enterprise=advanced) route per language.
check(
  'professional/en -> advanced-en',
  resolveSupportEmail('professional', 'en'),
  'advanced-support-en@resumora.net'
);
check(
  'professional/fr -> advanced-fr',
  resolveSupportEmail('professional', 'fr'),
  'advanced-support-fr@resumora.net'
);
check(
  'professional/es -> advanced-es',
  resolveSupportEmail('professional', 'es'),
  'advanced-support-es@resumora.net'
);
check(
  'advanced/en -> advanced-en',
  resolveSupportEmail('advanced', 'en'),
  'advanced-support-en@resumora.net'
);
check(
  'advanced/es -> advanced-es',
  resolveSupportEmail('advanced', 'es'),
  'advanced-support-es@resumora.net'
);
// Unknown language falls back to English advanced inbox.
check(
  'professional/xx -> advanced-en',
  resolveSupportEmail('professional', 'xx'),
  'advanced-support-en@resumora.net'
);

console.log('supportResponses.resolveFaqReply (human intent):');
const humanMsg = 'I want to talk to a human';
const advFr = resolveFaqReply({
  message: humanMsg,
  lang: 'fr',
  intentHint: 'human',
  planId: 'professional',
});
check('advanced human intent fr followup', advFr.followup, 'advanced-support-fr@resumora.net');
check('advanced human intent escalates', advFr.escalate, true);
check('advanced human intent id', advFr.intent, 'human');

const advEs = resolveFaqReply({
  message: humanMsg,
  lang: 'es',
  intentHint: 'human',
  planId: 'advanced',
});
check('enterprise human intent es followup', advEs.followup, 'advanced-support-es@resumora.net');

const basic = resolveFaqReply({
  message: humanMsg,
  lang: 'en',
  intentHint: 'human',
  planId: 'basic',
});
check('basic human intent stays standard', basic.followup, SUPPORT_EMAIL);

const balanced = resolveFaqReply({
  message: humanMsg,
  lang: 'en',
  intentHint: 'human',
  planId: 'balanced',
});
check('pro human intent stays standard', balanced.followup, SUPPORT_EMAIL);

// Regression: FAQ layer still resolves intents + replies (no planId passed).
const plain = resolveFaqReply({ message: 'how do I get a refund', lang: 'en' });
check('faq refund intent unchanged', plain.intent, 'refund');
check('faq refund has reply', typeof plain.reply, 'string');
check('faq refund standard followup (no planId)', plain.followup, SUPPORT_EMAIL);

console.log(`\nADVANCED_SUPPORT_PLAN_IDS = [${ADVANCED_SUPPORT_PLAN_IDS.join(', ')}]`);
console.log(`\nALL ${pass} ASSERTIONS PASSED`);

#!/usr/bin/env node
/**
 * Lists the Firebase function names exported by functions/index.js — the exact
 * set firebase-tools would discover and deploy. Used by deploy-prod.yml to build
 * a targeted `--only functions:resumora-checkout:<fn>,...` list so the CI never
 * attempts to delete "drift" functions (e.g. bossmindMemoryWorker) that exist in
 * the project but are not in this repo's source.
 *
 * Must run AFTER `npm ci --prefix functions` (for firebase-functions/admin) and
 * after GCP auth so initializeApp() can resolve the project via ADC.
 */
'use strict';
// firebase-admin's initializeApp() reads FIREBASE_CONFIG (project config) instead
// of the WIF OIDC credentials file (which it cannot parse and would throw
// "Invalid contents in the credentials file"). Set it so requiring index.js
// succeeds during function discovery.
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: 'resumora-live' });

const fns = require('../functions/index.js');

const names = Object.keys(fns)
  .filter((k) => {
    const v = fns[k];
    // Firebase v2 function handles are callables carrying a __endpoint property;
    // helper exports (_plansMapped, COLLECTION, MAX_ATTEMPTS, applyAnswerToSystem,
    // etc.) do not.
    return typeof v === 'function' && Boolean(v.__endpoint);
  })
  .sort();

console.log(names.join(','));

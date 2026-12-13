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
const fns = require('../functions/index.js');

const names = Object.keys(fns)
  .filter((k) => {
    const v = fns[k];
    // Firebase v2 function handles expose a `.run` method; helper exports
    // (_plansMapped, COLLECTION, MAX_ATTEMPTS, etc.) do not.
    return Boolean(v) && typeof v === 'object' && typeof v.run === 'function';
  })
  .sort();

console.log(names.join(','));

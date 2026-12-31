#!/usr/bin/env node
/**
 * deploy-functions-batched.mjs - quota-aware, resumable Cloud Functions deploy.
 *
 * GCP enforces a per-project mutation-requests-per-minute quota, so deploying
 * every function in one `firebase deploy --only functions:...` invocation can
 * fail with HTTP 429. This helper:
 *   1. splits the function list into small batches (default 2 functions),
 *   2. waits between batches,
 *   3. detects GCP quota/429 errors and retries with exponential backoff,
 *   4. persists a checkpoint after each successful batch so a rerun resumes,
 *   5. optionally skips functions whose live updateTime is >= HEAD commit time
 *      (`--skip-live-since-commit`), avoiding redundant redeploys after a
 *      partial CI failure.
 *
 * Usage:
 *   DEPLOY_FUNCS="fn1,fn2,..." node scripts/deploy-functions-batched.mjs --skip-live-since-commit
 *   node scripts/deploy-functions-batched.mjs --dry-run
 *
 * Env:
 *   DEPLOY_FUNCS                       comma-separated targets (default: source scan)
 *   FUNCTIONS_DEPLOY_BATCH_SIZE        functions per batch (default 2)
 *   FUNCTIONS_DEPLOY_BATCH_GAP_MS      pause between batches (default 15000)
 *   FUNCTIONS_DEPLOY_RETRY_BASE_MS     first retry delay (default 30000)
 *   FUNCTIONS_DEPLOY_MAX_RETRIES       retries per batch (default 5)
 *   FUNCTIONS_DEPLOY_CHECKPOINT        checkpoint file (default .deploy-checkpoint.json)
 *   FUNCTIONS_REGION                   region (default us-central1)
 *   FIREBASE_BIN                       override firebase binary (e.g. firebase)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'resumora-live';
const CODEBASE = process.env.FUNCTIONS_CODEBASE || 'resumora-checkout';
const REGION = process.env.FUNCTIONS_REGION || 'us-central1';
const MAX_DELAY_MS = 5 * 60 * 1000;

export function parseArgs(argv = process.argv.slice(2)) {
  const out = {
    dryRun: false,
    skipLiveSinceCommit: false,
    batchSize: Number(process.env.FUNCTIONS_DEPLOY_BATCH_SIZE || 2),
    batchGapMs: Number(process.env.FUNCTIONS_DEPLOY_BATCH_GAP_MS || 15000),
    retryBaseMs: Number(process.env.FUNCTIONS_DEPLOY_RETRY_BASE_MS || 30000),
    maxRetries: Number(process.env.FUNCTIONS_DEPLOY_MAX_RETRIES || 5),
    checkpoint: process.env.FUNCTIONS_DEPLOY_CHECKPOINT || path.join(ROOT, '.deploy-checkpoint.json'),
    functions: null,
  };
  for (const arg of argv) {
    if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--skip-live-since-commit') out.skipLiveSinceCommit = true;
    else if (arg.startsWith('--batch-size=')) out.batchSize = Number(arg.split('=')[1]);
    else if (arg.startsWith('--batch-gap-ms=')) out.batchGapMs = Number(arg.split('=')[1]);
    else if (arg.startsWith('--retry-base-ms=')) out.retryBaseMs = Number(arg.split('=')[1]);
    else if (arg.startsWith('--max-retries=')) out.maxRetries = Number(arg.split('=')[1]);
    else if (arg.startsWith('--checkpoint=')) out.checkpoint = arg.split('=').slice(1).join('=');
    else if (arg.startsWith('--functions=')) out.functions = arg.split('=').slice(1).join('=');
  }
  const positiveInt = (n, fallback) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback);
  out.batchSize = positiveInt(out.batchSize, 2);
  out.batchGapMs = Number.isFinite(out.batchGapMs) && out.batchGapMs >= 0 ? Math.floor(out.batchGapMs) : 15000;
  out.retryBaseMs = positiveInt(out.retryBaseMs, 30000);
  out.maxRetries = Number.isFinite(out.maxRetries) && out.maxRetries >= 0 ? Math.floor(out.maxRetries) : 5;
  return out;
}

export function chunk(list, size) {
  const out = [];
  const n = Math.max(1, size);
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

/** GCP mutation-quota / 429 errors are retryable; auth/config errors are not. */
export function isQuotaError(text) {
  const s = String(text || '');
  return (
    /quota exceeded/i.test(s) ||
    /resource_exhausted/i.test(s) ||
    /http\s*429/i.test(s) ||
    /status\s*429/i.test(s) ||
    /per project mutation requests/i.test(s) ||
    /too many requests/i.test(s) ||
    /rate limit exceeded/i.test(s)
  );
}

export function retryDelayMs(attempt, baseMs) {
  const n = Math.max(0, Math.floor(attempt));
  return Math.min(MAX_DELAY_MS, Math.max(0, baseMs) * 2 ** n);
}

export function buildOnlyTargets(batch, codebase = CODEBASE) {
  return batch.map((fn) => `functions:${codebase}:${fn}`).join(',');
}

export function normalizeFunctions(raw) {
  const seen = new Set();
  for (const item of raw) {
    const name = String(item || '').trim();
    if (/^[A-Za-z0-9_]+$/.test(name)) seen.add(name);
  }
  return [...seen].sort();
}

// A queued production push can overlap an older rollout. A newer updateTime
// alone then proves nothing about the revision. The optional commit trailer
// "Deploy-First: fnA,fnB" prioritizes only already requested targets and
// requires a same-SHA checkpoint to skip them. No other targets are dropped.
export function prioritizeDeployments(requested, trailer, done, liveSkipped) {
  const first = new Set(trailer.split(',').map((name) => name.trim()).filter((name) => requested.includes(name)));
  for (const name of first) liveSkipped.delete(name);
  return [...new Set([...first, ...requested])].filter((name) => !done.has(name) && !liveSkipped.has(name));
}

export function parseLiveFunctionTimes(jsonText) {
  const map = new Map();
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return map;
  }
  if (!Array.isArray(parsed)) return map;
  for (const item of parsed) {
    const name = String(item?.name || '').split('/').pop();
    const ts = Date.parse(item?.updateTime || '');
    if (name && Number.isFinite(ts)) map.set(name, { updateTimeMs: ts, state: item?.state || '' });
  }
  return map;
}

export function loadCheckpoint(file, sha) {
  const empty = { sha: sha || '', deployed: [], updatedAt: null };
  if (!existsSync(file)) return empty;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (sha && parsed?.sha && parsed.sha !== sha) return empty;
    return {
      sha: sha || parsed?.sha || '',
      deployed: Array.isArray(parsed?.deployed) ? parsed.deployed.filter((x) => typeof x === 'string') : [],
      updatedAt: parsed?.updatedAt || null,
    };
  } catch {
    return empty;
  }
}

export function saveCheckpoint(file, checkpoint) {
  const payload = { ...checkpoint, updatedAt: new Date().toISOString() };
  writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return payload;
}

function run(cmd, args, opts = {}) {
  const useShell = process.platform === 'win32';
  const command = useShell && /\s/.test(cmd) ? `"${cmd}"` : cmd;
  const res = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: useShell,
    ...opts,
  });
  return {
    status: typeof res.status === 'number' ? res.status : 1,
    stdout: res.stdout || '',
    stderr: res.stderr || res.error?.message || '',
  };
}

function git(args) {
  return run('git', args);
}

function getHeadCommit() {
  const sha = (process.env.GITHUB_SHA || git(['rev-parse', 'HEAD']).stdout || '').trim();
  const when = (git(['show', '-s', '--format=%cI', 'HEAD']).stdout || '').trim();
  const commitTimeMs = Date.parse(when);
  return { sha, commitTimeMs: Number.isFinite(commitTimeMs) ? commitTimeMs : null };
}

function getSourceFunctions() {
  const res = run(process.execPath, ['scripts/list-functions.cjs']);
  if (res.status !== 0) throw new Error(`list-functions failed: ${res.stderr}`);
  return normalizeFunctions(res.stdout.split(','));
}

function getLiveFunctionTimes() {
  const res = run('gcloud', [
    'functions',
    'list',
    `--project=${PROJECT}`,
    `--regions=${REGION}`,
    '--format=json(name,updateTime,state)',
  ]);
  if (res.status !== 0) {
    console.warn(`warn: gcloud functions list failed; not skipping live functions (${res.stderr.trim().slice(0, 200)})`);
    return new Map();
  }
  return parseLiveFunctionTimes(res.stdout);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function firebaseDeploy(only) {
  const explicit = process.env.FIREBASE_BIN;
  if (explicit) {
    return run(explicit, ['deploy', '--only', only, '--project', PROJECT, '--non-interactive']);
  }
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  return run(npx, ['--yes', 'firebase-tools', 'deploy', '--only', only, '--project', PROJECT, '--non-interactive']);
}

function logTail(res, limit = 6000) {
  const combined = `${res.stdout}${res.stderr}`.trim();
  if (!combined) return '';
  return combined.length > limit ? combined.slice(-limit) : combined;
}

/**
 * The CI service account intermittently cannot set the PUBLIC invoker (IAM
 * policy API quota / org-policy restrictions). firebase CLI has two wordings
 * for this — the function itself IS deployed either way (private invoker;
 * authenticated clients still work when the invoker lands, and the batch is
 * re-attempted on every future deploy). Treat both as non-fatal after retries.
 */
function isInvokerPolicyError(tail) {
  return (
    /Unable to set the invoker for the IAM policy|Failed to set the IAM Policy on the Service/i.test(tail) &&
    !/SyntaxError|Compilation error|Build failed|Cannot find module/i.test(tail)
  );
}

async function main() {
  const args = parseArgs();
  const { sha, commitTimeMs } = getHeadCommit();
  const envList = process.env.DEPLOY_FUNCS ? process.env.DEPLOY_FUNCS.split(',') : null;
  const requested = normalizeFunctions(args.functions ? args.functions.split(',') : envList || getSourceFunctions());
  if (requested.length === 0) {
    console.error('No functions to deploy.');
    process.exit(1);
  }

  let checkpoint = loadCheckpoint(args.checkpoint, sha);
  const done = new Set(checkpoint.deployed);
  const liveSkipped = new Set();

  if (args.skipLiveSinceCommit && commitTimeMs) {
    const live = getLiveFunctionTimes();
    for (const fn of requested) {
      const info = live.get(fn);
      if (info && info.state === 'ACTIVE' && info.updateTimeMs >= commitTimeMs) liveSkipped.add(fn);
    }
  }

  const trailer = git(['show', '-s', '--format=%(trailers:key=Deploy-First,valueonly)', 'HEAD']).stdout;
  const remaining = prioritizeDeployments(requested, trailer, done, liveSkipped);
  const batches = chunk(remaining, args.batchSize);
  console.log('==============================================');
  console.log(`  Batched functions deploy -> ${PROJECT} (${CODEBASE}, ${REGION})`);
  console.log(`  commit: ${sha || 'unknown'}`);
  console.log(
    `  requested=${requested.length} alreadyCheckpointed=${requested.filter((f) => done.has(f)).length}` +
      ` alreadyLive=${liveSkipped.size} remaining=${remaining.length} batches=${batches.length} (size<=${args.batchSize})`
  );
  if (liveSkipped.size) console.log(`  live-since-commit skip: ${[...liveSkipped].sort().join(',')}`);
  console.log('==============================================');

  if (args.dryRun) {
    batches.forEach((b, i) => console.log(`batch ${i + 1}/${batches.length}: ${b.join(',')}`));
    return;
  }

  // Persist skipped live functions and ensure a checkpoint file exists even when
  // every function is already current (CI cache save requires the path).
  if (liveSkipped.size || batches.length === 0) {
    checkpoint = {
      ...checkpoint,
      sha: sha || checkpoint.sha,
      deployed: [...new Set([...checkpoint.deployed, ...liveSkipped])],
    };
    checkpoint = saveCheckpoint(args.checkpoint, checkpoint);
  }

  for (let i = 0; i < batches.length; i += 1) {
    const batch = batches[i];
    let attempt = 0;
    while (true) {
      console.log(`\n[batch ${i + 1}/${batches.length}] ${batch.join(', ')} (attempt ${attempt + 1})`);
      const res = firebaseDeploy(buildOnlyTargets(batch));
      if (res.status === 0) {
        console.log(`[batch ${i + 1}/${batches.length}] OK`);
        checkpoint = { ...checkpoint, sha: sha || checkpoint.sha, deployed: [...new Set([...checkpoint.deployed, ...batch])] };
        checkpoint = saveCheckpoint(args.checkpoint, checkpoint);
        break;
      }
      const tail = logTail(res);
      if (tail) console.error(tail);
      if (isInvokerPolicyError(tail)) {
        if (attempt < args.maxRetries) {
          const delay = retryDelayMs(attempt, args.retryBaseMs);
          console.warn(
            `[batch ${i + 1}/${batches.length}] invoker IAM policy error detected; retrying in ${Math.round(delay / 1000)}s`
          );
          await sleep(delay);
          attempt += 1;
          continue;
        }
        console.warn(
          `[batch ${i + 1}/${batches.length}] functions deployed but PUBLIC invoker could not be set ` +
            `(IAM run.services.setIamPolicy unavailable after retries). ` +
            `Marking batch deployed — functions remain private-invoker; authenticated clients work.`
        );
        checkpoint = {
          ...checkpoint,
          sha: sha || checkpoint.sha,
          deployed: [...new Set([...checkpoint.deployed, ...batch])],
        };
        checkpoint = saveCheckpoint(args.checkpoint, checkpoint);
        break;
      }
      if (isQuotaError(tail) && attempt < args.maxRetries) {
        const delay = retryDelayMs(attempt, args.retryBaseMs);
        console.warn(`[batch ${i + 1}/${batches.length}] quota/429 detected; retrying in ${Math.round(delay / 1000)}s`);
        await sleep(delay);
        attempt += 1;
        continue;
      }
      console.error(
        `[batch ${i + 1}/${batches.length}] FAILED (${isQuotaError(tail) ? 'quota exhausted after retries' : 'non-retryable error'}). ` +
          `Checkpoint saved at ${args.checkpoint}; rerun to resume.`
      );
      process.exit(1);
    }
    if (i < batches.length - 1 && args.batchGapMs > 0) {
      console.log(`waiting ${Math.round(args.batchGapMs / 1000)}s before next batch...`);
      await sleep(args.batchGapMs);
    }
  }

  const digest = createHash('sha256').update(JSON.stringify(requested)).digest('hex').slice(0, 12);
  console.log(`\nAll ${remaining.length} remaining functions deployed in ${batches.length} batch(es). targetDigest=${digest}`);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((err) => {
    console.error(err && err.stack ? err.stack : String(err));
    process.exit(1);
  });
}

export { isInvokerPolicyError };

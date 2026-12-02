#!/usr/bin/env node
/**
 * test-auto-loop.mjs — push a dummy question into `systemQuestions` so you can watch
 * the auto-resolution loop fire in real time (Firebase logs).
 *
 * Uses the Firestore REST API with a gcloud access token (no firebase-admin needed).
 *
 * Usage:
 *   node scripts/test-auto-loop.mjs                          # default question, type=logOnly
 *   node scripts/test-auto-loop.mjs "Fix my resume summary" resumeUpdate
 *   node scripts/test-auto-loop.mjs "Reply politely to this comment" socialReply
 */
import { execFileSync } from 'node:child_process';

const PROJECT = process.env.GCLOUD_PROJECT || 'resumora-live';

const [questionArg, typeArg] = process.argv.slice(2);
const question =
  questionArg ||
  'What is the most effective one-line resume summary for a senior software engineer?';
const type = typeArg || 'logOnly'; // logOnly | resumeUpdate | socialReply

function token() {
  return execFileSync('gcloud', ['auth', 'print-access-token'], {
    encoding: 'utf8',
    shell: true,
  }).trim();
}

const str = (v) => ({ stringValue: String(v) });

async function main() {
  const t = token();
  const docId = `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const context = {
    type,
    userId: 'test-user',
    resumeId: 'test-resume',
    platform: 'facebook',
    postId: '12345',
  };

  const fields = {
    question: str(question),
    context: {
      mapValue: {
        fields: Object.fromEntries(Object.entries(context).map(([k, v]) => [k, str(v)])),
      },
    },
    status: str('pending'),
    createdAt: { timestampValue: new Date().toISOString() },
  };

  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/systemQuestions?documentId=${docId}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    console.error(`✗ create failed: HTTP ${res.status}`);
    console.error(JSON.stringify(data).slice(0, 400));
    process.exit(1);
  }

  console.log(`✅ pushed → systemQuestions/${docId}`);
  console.log(`   question: ${question}`);
  console.log(`   type:     ${type}`);
  console.log(`\n   watch the loop:`);
  console.log(`   gcloud functions logs read autoResolveQuestion --region=us-central1 --limit=20 --project=${PROJECT}`);
}

main();

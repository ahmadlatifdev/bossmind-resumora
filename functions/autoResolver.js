/**
 * autoResolver.js — event-driven Auto-Looping Target System.
 *
 * Any "question / error / missing data point" dropped into `systemQuestions`
 * is automatically routed to AI, answered, applied to the system, and resolved —
 * with no human in the loop.
 *
 * Collection `systemQuestions/{docId}`:
 *   id          string (doc id)
 *   question    string
 *   context     object (type + metadata: userId, resumeId, platform, …)
 *   status      'pending' | 'processing' | 'resolved' | 'failed' | 'dead_letter'
 *   answer      string
 *   attempts    number   (retry counter)
 *   error       string
 *   createdAt   timestamp
 *   resolvedAt  timestamp
 *
 * Loop prevention:
 *   - Trigger is onCreate ONLY (updating the doc never re-fires it).
 *   - "Step A" aborts unless status === 'pending'.
 *   - attempts cap (MAX_ATTEMPTS) → dead_letter.
 */
'use strict';

const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');

const db = getFirestore();
const COLLECTION = 'systemQuestions';
const geminiApiKey = defineSecret('GEMINI_API_KEY');
const deepseekApiKey = defineSecret('DEEPSEEK_API_KEY');

const MAX_ATTEMPTS = 3;
const GEMINI_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';

function env(name) {
  return String(process.env[name] || '').trim();
}

// ---------------------------------------------------------------- AI
async function askGemini(question, context) {
  const key = env('GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY not configured');
  const prompt =
    'You are an autonomous system-resolution agent. Answer the question or resolve the ' +
    'issue accurately and concisely. Return ONLY the answer text — no preamble, no markdown fences.\n\n' +
    `Question: ${question}\n\nContext: ${JSON.stringify(context || {})}`;
  const res = await fetch(`${GEMINI_URL}?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 1024 },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
  return String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
}

async function askDeepSeek(question, context) {
  const key = env('DEEPSEEK_API_KEY');
  if (!key) throw new Error('DEEPSEEK_API_KEY not configured');
  const prompt =
    `Answer this system question concisely. Return ONLY the answer.\n\n` +
    `Question: ${question}\n\nContext: ${JSON.stringify(context || {})}`;
  const res = await fetch(DEEPSEEK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: 'deepseek-chat',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.3,
      max_tokens: 1024,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`DeepSeek ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
  return String(data?.choices?.[0]?.message?.content || '').trim();
}

async function resolveWithAI(question, context) {
  try {
    return { provider: 'gemini', answer: await askGemini(question, context) };
  } catch (geminiErr) {
    try {
      return { provider: 'deepseek', answer: await askDeepSeek(question, context) };
    } catch (deepseekErr) {
      throw new Error(
        `AI resolution failed (gemini: ${geminiErr.message}; deepseek: ${deepseekErr.message})`
      );
    }
  }
}

// ---------------------------------------------------------------- Action Dispatcher
// Modular "apply" targets. Add a new handler here to support a new context.type.
const APPLY_HANDLERS = {
  // Write the AI answer into the user's resume document.
  async resumeUpdate(ctx, answer) {
    const userId = String(ctx.userId || '').trim();
    const resumeId = String(ctx.resumeId || '').trim();
    if (!userId || !resumeId)
      throw new Error('resumeUpdate requires context.userId + context.resumeId');
    await db
      .collection('users')
      .doc(userId)
      .collection('resumes')
      .doc(resumeId)
      .update({ aiSummary: answer, aiUpdatedAt: FieldValue.serverTimestamp() });
    return { applied: 'resumeUpdate', userId, resumeId };
  },

  // Post the answer as a comment/reply on the target social platform.
  async socialReply(ctx, answer) {
    const platform = String(ctx.platform || '').toLowerCase();
    if (platform === 'facebook') {
      const token = env('FACEBOOK_PAGE_ACCESS_TOKEN');
      const postId = String(ctx.postId || '').trim();
      if (!token || !postId)
        throw new Error(
          'socialReply(facebook) requires FACEBOOK_PAGE_ACCESS_TOKEN + context.postId'
        );
      const res = await fetch(`https://graph.facebook.com/v21.0/${postId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: answer, access_token: token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error)
        throw new Error(`Facebook comment ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
      return { applied: 'socialReply', platform, commentId: data.id };
    }
    if (platform === 'twitter' || platform === 'x') {
      const appKey = env('TWITTER_API_KEY');
      const appSecret = env('TWITTER_API_SECRET');
      const accessToken = env('TWITTER_ACCESS_TOKEN');
      const accessSecret = env('TWITTER_ACCESS_SECRET');
      const tweetId = String(ctx.postId || '').trim();
      if (!appKey || !appSecret || !accessToken || !accessSecret || !tweetId) {
        throw new Error('socialReply(twitter) requires TWITTER_* credentials + context.postId');
      }
      const { TwitterApi } = require('twitter-api-v2');
      const client = new TwitterApi({ appKey, appSecret, accessToken, accessSecret });
      const { data } = await client.v2.reply(answer, tweetId);
      return { applied: 'socialReply', platform: 'twitter', replyId: data.id };
    }
    throw new Error(`socialReply: unsupported platform '${ctx.platform}'`);
  },

  // No-op / echo target — useful for testing the loop end-to-end.
  async logOnly(ctx, answer) {
    console.log(JSON.stringify({ scope: 'autoResolver.apply', type: 'logOnly', ctx, answer }));
    return { applied: 'logOnly' };
  },
};

async function applyAnswerToSystem(context, answer) {
  const type = String((context && context.type) || '').trim();
  const handler = APPLY_HANDLERS[type];
  if (!handler) {
    console.log(`[autoResolver] no handler for type '${type}' — answer stored only.`);
    return { applied: false, reason: `no handler for type '${type}'` };
  }
  return handler(context || {}, answer);
}

/** Auto-fix loop: on failure, ask the agent swarm to analyze + propose a fix. */
async function writeAutoFixTask(err, question, context, sourceDocId) {
  try {
    await db.collection('agentTasks').add({
      senderAgent: 'autoResolver',
      targetAgent: 'deepseekProxy',
      taskType: 'analyzeError',
      payload: {
        error: String((err && err.message) || err).slice(0, 500),
        question: question || '',
        context: context || {},
        sourceDocId,
      },
      status: 'pending',
      parentTaskId: null,
      depth: 1,
      createdAt: Timestamp.now(),
    });
  } catch (e) {
    console.error(`[autoResolver] failed to write auto-fix task: ${e.message}`);
  }
}

// ---------------------------------------------------------------- Trigger
exports.autoResolveQuestion = onDocumentCreated(
  {
    document: `${COLLECTION}/{docId}`,
    region: 'us-central1',
    timeoutSeconds: 120,
    memory: '256MiB',
    secrets: [geminiApiKey, deepseekApiKey],
  },
  async (event) => {
    const docId = String(event.params.docId);
    const ref = db.collection(COLLECTION).doc(docId);
    const snap = event.data;
    if (!snap) return;

    const data = snap.data() || {};

    // Step A — loop prevention: only resolve fresh 'pending' documents.
    if (data.status && data.status !== 'pending') {
      console.log(`[autoResolver] ${docId}: status=${data.status}, skipping.`);
      return;
    }

    const attempts = Number(data.attempts || 0);
    if (attempts >= MAX_ATTEMPTS) {
      await ref.update({ status: 'dead_letter', error: `exceeded ${MAX_ATTEMPTS} attempts` });
      console.error(`[autoResolver] ${docId}: dead_letter (${MAX_ATTEMPTS} attempts).`);
      return;
    }

    // Step B — mark processing.
    await ref.update({ status: 'processing', attempts: FieldValue.increment(1) });

    try {
      // Step C — resolve via AI.
      const { provider, answer } = await resolveWithAI(data.question, data.context);

      // Apply the answer to the target system.
      const applied = await applyAnswerToSystem(data.context, answer);

      // Step D — resolve.
      await ref.update({
        status: 'resolved',
        answer,
        provider,
        applied,
        resolvedAt: Timestamp.now(),
        error: null,
      });
      console.log(`[autoResolver] ${docId}: resolved via ${provider}.`);
    } catch (err) {
      // Step E — fail (or dead_letter once attempts are exhausted).
      const used = attempts + 1;
      const status = used >= MAX_ATTEMPTS ? 'dead_letter' : 'failed';
      await ref.update({ status, error: String((err && err.message) || err).slice(0, 500) });
      console.error(`[autoResolver] ${docId}: ${status} (${used}/${MAX_ATTEMPTS}): ${err.message}`);
      // Auto-fix feedback loop: ask the agent swarm to analyze the failure.
      await writeAutoFixTask(err, data.question, data.context, docId);
    }
  }
);

module.exports.COLLECTION = COLLECTION;
module.exports.MAX_ATTEMPTS = MAX_ATTEMPTS;
module.exports.applyAnswerToSystem = applyAnswerToSystem;
module.exports.resolveWithAI = resolveWithAI;

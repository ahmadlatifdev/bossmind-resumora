/**
 * orchestrator.js — Agent Communication Bus + Orchestrator (the "switchboard").
 *
 * `agentTasks/{taskId}` is the universal message bus. Any agent writes a task;
 * the orchestrator (onCreate) routes it to the correct agent handler, executes it,
 * writes the result back, and (for delegation) can spawn child tasks.
 *
 * Collection `agentTasks`:
 *   id            string
 *   senderAgent   string
 *   targetAgent   string
 *   taskType      string
 *   payload       object (JSON)
 *   status        'pending' | 'in_progress' | 'completed' | 'failed' | 'needs_human_approval'
 *   parentTaskId  string | null
 *   depth         number     (guardrail: halt at MAX_DEPTH)
 *   result        object | null
 *   error         string | null
 *   createdAt     timestamp
 *   completedAt   timestamp
 *
 * Guardrails:
 *   - depth cap (MAX_DEPTH) → failed + alert
 *   - hourly budget cap (MAX_HOURLY) → failed
 *   - high-risk taskType → needs_human_approval (never auto-applied)
 */
'use strict';

const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');

const db = getFirestore();
const TASKS = 'agentTasks';
const BUDGET = 'agentBudget';
const geminiApiKey = defineSecret('GEMINI_API_KEY');
const deepseekApiKey = defineSecret('DEEPSEEK_API_KEY');

const MAX_DEPTH = 5;
const MAX_HOURLY = 100;
const HIGH_RISK_TYPES = new Set([
  'deleteUser',
  'modifyStripe',
  'refund',
  'cancelSubscription',
  'deleteData',
  'rotateSecret',
  'disableUser',
]);

const GEMINI_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';

function env(name) {
  return String(process.env[name] || '').trim();
}

// ---------------------------------------------------------------- AI primitives
async function askGemini(question, context) {
  const key = env('GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY not configured');
  const prompt =
    'You are an autonomous multi-agent orchestrator worker. Complete the assigned task. ' +
    'Return ONLY the result text — no preamble, no markdown fences.\n\n' +
    `Task: ${question}\n\nContext: ${JSON.stringify(context || {})}`;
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
  const prompt = `Complete this agent task. Return ONLY the result.\n\nTask: ${question}\n\nContext: ${JSON.stringify(context || {})}`;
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

// ---------------------------------------------------------------- Agent handlers (switchboard)
// Each handler receives the task payload and returns a serializable result object.
// Add new agents here to extend the swarm.
const AGENTS = {
  // AI agents — answer/analyze and return text.
  gemini: (p) => askGemini(p.question, p.context).then((answer) => ({ agent: 'gemini', answer })),
  deepseekProxy: (p) =>
    askDeepSeek(p.question, p.context).then((answer) => ({ agent: 'deepseek', answer })),

  // Generic resolver: tries Gemini then DeepSeek.
  autoResolver: async (p) => {
    try {
      return { agent: 'gemini', answer: await askGemini(p.question, p.context) };
    } catch (gErr) {
      try {
        return { agent: 'deepseek', answer: await askDeepSeek(p.question, p.context) };
      } catch (dErr) {
        throw new Error(`autoResolver failed: ${gErr.message}; ${dErr.message}`);
      }
    }
  },

  // System health — read the self-heal snapshot (read-only, safe).
  systemHeal: async () => {
    const { getHealthSnapshot } = require('./selfHeal');
    const snap = await getHealthSnapshot(db);
    return { agent: 'systemHeal', healthy: snap && snap.ok !== false, summary: snap || {} };
  },

  // Social scheduler — schedule a post (delegates to the scheduler module).
  socialScheduler: async (p) => {
    const { scheduleFacebookPost } = require('./socialScheduler');
    const r = await scheduleFacebookPost({
      content: p.content,
      media_url: p.mediaUrl || p.media_url || null,
      scheduled_time: p.scheduled_time || new Date(Date.now() + 24 * 60 * 60 * 1000),
      facebook_page_id: p.facebook_page_id,
    });
    return { agent: 'socialScheduler', scheduled: Boolean(r && r.id), id: r && r.id };
  },

  // Stripe / billing ops are ALWAYS high-risk — never auto-applied. The trigger
  // catches these by taskType before dispatch; this handler is a fallback.
  stripe: () => Promise.reject(new Error('stripe operations require human approval')),
};

// ---------------------------------------------------------------- Guardrails
async function budgetExceeded() {
  const hourKey = new Date().toISOString().slice(0, 13); // e.g. "2026-12-02T20"
  const snap = await db.collection(BUDGET).doc(hourKey).get();
  const count = snap.exists ? Number(snap.data().count || 0) : 0;
  return count >= MAX_HOURLY;
}

async function incrementBudget() {
  const hourKey = new Date().toISOString().slice(0, 13);
  await db
    .collection(BUDGET)
    .doc(hourKey)
    .set({ count: FieldValue.increment(1), updatedAt: Timestamp.now() }, { merge: true });
}

function hourKey() {
  return new Date().toISOString().slice(0, 13);
}

// ---------------------------------------------------------------- Trigger
exports.orchestrateAgentTask = onDocumentCreated(
  {
    document: `${TASKS}/{taskId}`,
    region: 'us-central1',
    timeoutSeconds: 120,
    memory: '256MiB',
    secrets: [geminiApiKey, deepseekApiKey],
  },
  async (event) => {
    const taskId = String(event.params.taskId);
    const ref = db.collection(TASKS).doc(taskId);
    const snap = event.data;
    if (!snap) return;

    const data = snap.data() || {};
    if (data.status && data.status !== 'pending') {
      console.log(`[orchestrator] ${taskId}: status=${data.status}, skipping.`);
      return;
    }

    const depth = Number(data.depth || 0);
    const taskType = String(data.taskType || '').trim();
    const targetAgent = String(data.targetAgent || '').trim();

    // Guardrail 1 — depth cap.
    if (depth >= MAX_DEPTH) {
      await ref.update({ status: 'failed', error: `depth limit ${MAX_DEPTH} reached` });
      console.error(`[orchestrator] ${taskId}: halted at depth ${depth}.`);
      return;
    }

    // Guardrail 2 — high-risk actions require human approval.
    if (HIGH_RISK_TYPES.has(taskType)) {
      await ref.update({
        status: 'needs_human_approval',
        error: `taskType '${taskType}' is high-risk`,
      });
      console.log(`[orchestrator] ${taskId}: needs_human_approval (${taskType}).`);
      return;
    }

    // Guardrail 3 — hourly budget cap.
    if (await budgetExceeded()) {
      await ref.update({ status: 'failed', error: `hourly budget cap ${MAX_HOURLY} exceeded` });
      console.error(`[orchestrator] ${taskId}: budget cap reached.`);
      return;
    }

    // Dispatch.
    const handler = AGENTS[targetAgent];
    if (!handler) {
      await ref.update({ status: 'failed', error: `unknown targetAgent '${targetAgent}'` });
      console.error(`[orchestrator] ${taskId}: unknown agent '${targetAgent}'.`);
      return;
    }

    await incrementBudget();
    await ref.update({ status: 'in_progress' });

    try {
      const result = await handler(data.payload || {});
      await ref.update({
        status: 'completed',
        result,
        completedAt: Timestamp.now(),
        error: null,
      });
      console.log(`[orchestrator] ${taskId}: completed by ${targetAgent}.`);
    } catch (err) {
      await ref.update({
        status: 'failed',
        error: String((err && err.message) || err).slice(0, 500),
      });
      console.error(`[orchestrator] ${taskId}: failed (${targetAgent}): ${err.message}`);
    }
  }
);

module.exports.TASKS = TASKS;
module.exports.MAX_DEPTH = MAX_DEPTH;
module.exports.MAX_HOURLY = MAX_HOURLY;
module.exports.HIGH_RISK_TYPES = HIGH_RISK_TYPES;
module.exports.AGENTS = AGENTS;
module.exports.hourKey = hourKey;

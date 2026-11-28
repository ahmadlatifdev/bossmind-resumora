#!/usr/bin/env node
/**
 * google-flow-image.mjs — generate a cinematic image from a text prompt via Google Vertex AI.
 * Usage: node scripts/google-flow-image.mjs "<prompt>" <output.png>
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const PROJECT = 'resumora-live';
const LOCATION = 'us-central1';
const MODELS = ['gemini-2.5-flash-image', 'gemini-2.0-flash-exp-image-generation', 'gemini-2.5-flash'];

const prompt = process.argv[2];
const out = process.argv[3] || 'out.png';
if (!prompt) { console.error('usage: node google-flow-image.mjs "<prompt>" <out.png>'); process.exit(1); }

const token = process.env.GCLOUD_ACCESS_TOKEN
  ? process.env.GCLOUD_ACCESS_TOKEN.trim()
  : execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8', shell: true }).trim();

for (const model of MODELS) {
  const url = `https://${LOCATION}-aiplatform.googleapis.com/v1/projects/${PROJECT}/locations/${LOCATION}/publishers/google/models/${model}:generateContent`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['IMAGE'], temperature: 0.4 },
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.log(`[${model}] HTTP ${res.status}: ${JSON.stringify(json).slice(0, 200)}`);
      continue;
    }
    const parts = json?.candidates?.[0]?.content?.parts || [];
    for (const p of parts) {
      if (p.inlineData && p.inlineData.data) {
        writeFileSync(out, Buffer.from(p.inlineData.data, 'base64'));
        console.log(`[${model}] SAVED ${out} (${p.inlineData.mimeType}, ${Math.round(p.inlineData.data.length * 0.75)} bytes)`);
        process.exit(0);
      }
    }
    console.log(`[${model}] no image in response: ${JSON.stringify(json).slice(0, 300)}`);
  } catch (e) {
    console.log(`[${model}] error: ${e.message}`);
  }
}
console.log('NO IMAGE GENERATED');
process.exit(1);

#!/usr/bin/env node
/**
 * Pre-release check for the four hosted Reel/TikTok assets that a past CI build
 * dropped because they were untracked. Fails the build/deploy if any are missing
 * or wrong, so the regression can't silently return.
 *
 * Checks (against dist/ by default, or the path passed as argv[1]):
 *   1) dist/reels/tailor-en.mp4  — valid MP4 (h264 video + aac audio)
 *   2) dist/reels/tailor-fr.mp4  — valid MP4
 *   3) dist/reels/tailor-es.mp4  — valid MP4
 *   4) dist/tiktokiZx2H96Uy64Pi8GMNvD6kDE4c1R1mJa1.txt — exact content match
 *
 * Usage: node scripts/preflight-reels.mjs [dist]
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const DIST = process.argv[2] || 'dist';
const TXT = 'tiktokiZx2H96Uy64Pi8GMNvD6kDE4c1R1mJa1.txt';
const TXT_EXPECTED = 'tiktok-developers-site-verification=iZx2H96Uy64Pi8GMNvD6kDE4c1R1mJa1';
const REELS = ['en', 'fr', 'es'];

const problems = [];
const ok = (name, cond, detail) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!cond) problems.push(name);
};

// 1-3) Reels must exist, be non-trivial in size, and be h264+aac MP4s.
for (const lang of REELS) {
  const f = path.join(DIST, 'reels', `tailor-${lang}.mp4`);
  const name = `reels/tailor-${lang}.mp4`;
  if (!existsSync(f)) {
    ok(name, false, 'missing');
    continue;
  }
  const size = statSync(f).size;
  ok(name, size > 100000, `${size} bytes`);
  if (size > 100000) {
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name', '-of', 'csv=p=0', f], { encoding: 'utf8' });
    const lines = (probe.stdout || '').trim().split('\n');
    const hasVideo = lines.some((l) => l.includes('h264') && l.includes('video'));
    const hasAudio = lines.some((l) => l.includes('aac') && l.includes('audio'));
    ok(`${name} codecs`, hasVideo && hasAudio, `${hasVideo ? 'h264 ' : 'NO-video '}${hasAudio ? 'aac' : 'NO-audio'}`);
  }
}

// 4) TikTok verification TXT — exact byte match.
const tf = path.join(DIST, TXT);
if (!existsSync(tf)) {
  ok(`tiktok TXT (${TXT})`, false, 'missing');
} else {
  const content = readFileSync(tf, 'utf8').trim();
  ok(`tiktok TXT (${TXT})`, content === TXT_EXPECTED, `content ${content === TXT_EXPECTED ? 'matches' : 'MISMATCH'}`);
}

console.log(`\n${problems.length === 0 ? 'PREFLIGHT OK' : 'PREFLIGHT FAILED: ' + problems.join(', ')}`);
process.exit(problems.length === 0 ? 0 : 1);

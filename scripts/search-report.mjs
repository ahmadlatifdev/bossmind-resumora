#!/usr/bin/env node
/**
 * Weekly organic Google Search report (Search Console CSV export first).
 * Groups non-brand queries by topic + language, matches each group to the most
 * relevant Resumora page, and emits EN/FR/ES keyword/content recommendations.
 *
 * Usage:
 *   node scripts/search-report.mjs --test              # sample data (labeled TEST)
 *   node scripts/search-report.mjs path/to/export.csv  # real Search Console CSV
 *
 * Saves a dated, versioned report to artifacts/search-report/.
 * Proposals are REVIEW-ONLY — no live page is changed.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.join(process.cwd(), 'artifacts', 'search-report');

function detectLang(q) {
  const s = String(q).toLowerCase();
  const fr = /\b(cv|lettre|emploi|entretien|comment|pourquoi|forfaits|français)\b/.test(s);
  const es = /\b(curriculum|currículum|empleo|entrevista|carta|cómo|por qué|planes)\b/.test(s);
  if (fr) return 'fr';
  if (es) return 'es';
  return 'en';
}

function detectTopic(q) {
  const s = String(q).toLowerCase();
  if (/cover letter|lettre de motivation|carta de presentación|lettre|carta/.test(s)) return 'cover-letter';
  if (/tailor|tailoring|adapter|adaptar|job posting|offre d|oferta de empleo/.test(s)) return 'tailor-resume';
  if (/interview|entretien|entrevista/.test(s)) return 'interview';
  if (/\bats\b/.test(s)) return 'ats';
  if (/resume|résumé|cv|curriculum|currículum/.test(s)) return 'resume';
  return 'other';
}

const isBrand = (q) => /resumora/i.test(String(q));

function parseCsv(text) {
  const lines = String(text).trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(',').map((h) => h.trim().toLowerCase().replace(/"/g, ''));
  const qi = header.findIndex((h) => h.includes('query'));
  const ci = header.findIndex((h) => h.includes('click'));
  const ii = header.findIndex((h) => h.includes('impression'));
  const pi = header.findIndex((h) => h.includes('position'));
  return lines.slice(1).map((line) => {
    const cols = line.split(',').map((c) => c.trim().replace(/"/g, ''));
    return {
      query: cols[qi] || '',
      clicks: Number(cols[ci] || 0),
      impressions: Number(cols[ii] || 0),
      position: Number(cols[pi] || 0),
    };
  });
}

const PAGE_MAP = {
  resume: '/pricing',
  'cover-letter': '/studio',
  'tailor-resume': '/reel/tailor-resume',
  interview: '/interview-series',
  ats: '/pricing',
  other: '/',
};

function buildReport(rows) {
  const groups = {};
  for (const r of rows) {
    if (!r.query || isBrand(r.query)) continue;
    const topic = detectTopic(r.query);
    const lang = detectLang(r.query);
    const key = `${topic}:${lang}`;
    groups[key] = groups[key] || { topic, language: lang, queries: [], clicks: 0, impressions: 0 };
    groups[key].queries.push(r.query);
    groups[key].clicks += r.clicks;
    groups[key].impressions += r.impressions;
  }
  const sorted = Object.values(groups).sort((a, b) => b.impressions - a.impressions);

  const recommendations = sorted.map((g) => ({
    topic: g.topic,
    language: g.language,
    impressions: g.impressions,
    clicks: g.clicks,
    topQueries: g.queries.slice(0, 8),
    recommendedPage: PAGE_MAP[g.topic] || '/',
    titleSuggestion: `${g.topic === 'tailor-resume' ? 'Tailor your résumé to a job posting' : g.topic.replace(/-/g, ' ')} — Resumora (${g.language.toUpperCase()})`,
    contentSuggestion: `Answer "${g.queries[0]}" directly on ${PAGE_MAP[g.topic] || '/'} in ${g.language.toUpperCase()}.`,
  }));

  return { generatedAt: new Date().toISOString(), groupCount: sorted.length, recommendations };
}

const TEST_CSV = `Query,Clicks,Impressions,CTR,Position
tailor resume to job posting,8,120,6.7%,6.2
cv et lettre de motivation,5,90,5.6%,8.1
como adaptar curriculum a oferta,3,45,6.7%,9.4
resume help,20,300,6.7%,4.5
resumora pricing,40,500,8.0%,1.2
cover letter tips,6,80,7.5%,7.0
entrevista de trabajo preguntas,2,30,6.7%,11.0`;

function main() {
  const isTest = process.argv.includes('--test');
  const csvFile = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const csv = isTest ? TEST_CSV : csvFile ? readFileSync(csvFile, 'utf8') : '';
  if (!csv) {
    console.error('Usage: node scripts/search-report.mjs [file.csv] [--test]');
    process.exit(1);
  }
  const report = buildReport(parseCsv(csv));
  report.source = isTest ? 'TEST DATA (sample CSV — not real Search Console data)' : csvFile;
  mkdirSync(OUT_DIR, { recursive: true });
  const date = new Date().toISOString().slice(0, 10);
  const out = path.join(OUT_DIR, `search-report-${date}.json`);
  writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  console.log(`\nSaved: ${out}`);
}

main();

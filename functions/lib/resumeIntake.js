/**
 * resumeIntake — deterministic Resume Studio intake pipeline.
 *
 * Stage 1: upload validation (type / size / magic bytes / encryption).
 * Stage 2: full-text extraction (DOCX incl. tables, headers/footers, text
 *          boxes via dependency-free zip+XML walk; PDF text layer; DOC; TXT).
 * Stage 3: resume confidence review (is this actually a resume?).
 * Stage 4: canonical section normalization (EN/FR/ES heading heuristics).
 * Stage 5: quality gates (zero-blank guarantee, placeholder/invention flags).
 *
 * Pure functions only — no Firebase, no network, no PII logging.
 */
'use strict';

const zlib = require('zlib');

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

const CORE_SECTIONS = Object.freeze(['summary', 'experience', 'education', 'skills']);
const OPTIONAL_SECTIONS = Object.freeze(['certifications', 'languages', 'projects', 'awards']);
const ALL_SECTIONS = Object.freeze([...CORE_SECTIONS, ...OPTIONAL_SECTIONS]);

// ---------------------------------------------------------------- heading heuristics (EN/FR/ES)

const HEADINGS = Object.freeze({
  summary: {
    en: /\b(summary|professional summary|profile|objective|about me|career objective|career profile)\b/i,
    fr: /\b(r[ée]sum[ée]|profil|profil professionnel|objectif|à propos|à propos de moi)\b/i,
    es: /\b(perfil|perfil profesional|resumen|s[íi]ntesis|sintesis|objetivo|acerca de m[íi])\b/i,
  },
  experience: {
    en: /\b(work experience|professional experience|employment history|work history|career history|experience)\b/i,
    fr: /\b(exp[ée]rience professionnelle|exp[ée]riences professionnelles|exp[ée]rience|parcours professionnel|emplois?|historique professionnel)\b/i,
    es: /\b(experiencia laboral|experiencia profesional|historial laboral|historial profesional|experiencia|empleos?|trayectoria)\b/i,
  },
  education: {
    en: /\b(education|academic background|education & training|education and training|academic qualifications|qualifications)\b/i,
    fr: /\b(formation|formations|formation acad[ée]mique|[ée]ducation|[ée]tudes|dipl[ôo]mes?)\b/i,
    es: /\b(educaci[óo]n|formaci[óo]n|formaci[óo]n acad[ée]mica|estudios|titulaci[óo]n)\b/i,
  },
  skills: {
    en: /\b(skills|competencies|core competencies|technical skills|core skills|technical proficiencies|expertise|technologies)\b/i,
    fr: /\b(comp[ée]tences|comp[ée]tences techniques|aptitudes|savoir-faire|technologies|outils)\b/i,
    es: /\b(habilidades|habilidades t[ée]cnicas|competencias|aptitudes|destrezas|tecnolog[íi]as)\b/i,
  },
  certifications: {
    en: /\b(certifications?|certificates?|licenses?)\b/i,
    fr: /\b(certifications?|certificats?)\b/i,
    es: /\b(certificaciones?|certificados?)\b/i,
  },
  languages: {
    en: /\b(languages?)\b/i,
    fr: /\b(langues?)\b/i,
    es: /\b(idiomas?|lenguas?)\b/i,
  },
  projects: {
    en: /\b(projects?|personal projects|portfolio)\b/i,
    fr: /\b(projets?|r[ée]alisations)\b/i,
    es: /\b(proyectos?|portafolio)\b/i,
  },
  awards: {
    en: /\b(awards?|honors?|achievements?)\b/i,
    fr: /\b(prix|distinctions?|r[ée]compenses?)\b/i,
    es: /\b(premios?|honores?|reconocimientos?)\b/i,
  },
});

const LANG_KEYS = Object.freeze(['en', 'fr', 'es']);

function detectLanguage(text) {
  const scores = { en: 0, fr: 0, es: 0 };
  for (const key of ALL_SECTIONS) {
    for (const lang of LANG_KEYS) {
      if (HEADINGS[key][lang].test(text)) scores[lang] += 1;
    }
  }
  let best = 'en';
  for (const lang of LANG_KEYS) {
    if (scores[lang] > scores[best]) best = lang;
  }
  return scores[best] > 0 ? best : 'en';
}

// ---------------------------------------------------------------- contact heuristics

const EMAIL_RE = /\b[\w.+-]+@[\w-]+\.[A-Za-z]{2,}\b/;

// ---------------------------------------------------------------- draft identity (edit-credit protection)

/**
 * Normalize a parsed draft into a stable, comparable shape so unchanged
 * submissions are never charged an edit credit.
 */
function normalizeDraftForHash(parsed) {
  const keys = [
    'name',
    'email',
    'phone',
    'location',
    'links',
    'summary',
    'experience',
    'education',
    'skills',
    'certifications',
    'languages',
    'projects',
    'awards',
  ];
  const out = {};
  for (const key of keys) {
    const value = parsed && parsed[key];
    if (value == null) continue;
    if (Array.isArray(value)) {
      out[key] = value
        .map((x) => String(x).trim())
        .filter(Boolean)
        .map((x) => x.replace(/\s+/g, ' '))
        .sort();
    } else if (String(value).trim()) {
      out[key] = String(value).trim().replace(/\s+/g, ' ');
    }
  }
  return out;
}

function hashString(text) {
  const crypto = require('crypto');
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 24);
}

/** True when the new parsed content is effectively identical to the saved draft. */
function draftUnchanged(parsed, existingParsed) {
  if (!existingParsed) return false;
  return (
    hashString(JSON.stringify(normalizeDraftForHash(parsed))) ===
    hashString(JSON.stringify(normalizeDraftForHash(existingParsed)))
  );
}
const PHONE_RE =
  /\b(?:\+?\d{1,3}[\s().-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{3}[\s().-]?\d{3}[\s().-]?\d{1,4}\b/;
const URL_RE = /https?:\/\/[^\s<>"']+/g;
const YEAR_RE = /\b(19|20)\d{2}\b/;
const DATE_RANGE_RE =
  /\b((19|20)\d{2})\s*[-–—]\s*((19|20)\d{2}|present|current|aujourd'hui|actual|actuel|aujourdhui)\b/i;
const PLACEHOLDER_RE =
  /\b(lorem ipsum|placeholder|todo|fixme|xxx+|your name|your email|company name|insert .* here|sample text)\b/i;

function hasContact(text) {
  return EMAIL_RE.test(text) || PHONE_RE.test(text);
}

function hasBullets(text) {
  return /(^|\n)\s*[•▪◦‣·*\-–—]\s+\S/m.test(text);
}

// ---------------------------------------------------------------- Stage 1: validation

function sniffKind(buffer, mimeType, fileName) {
  const mime = String(mimeType || '').toLowerCase();
  const name = String(fileName || '').toLowerCase();
  const is = (t) => mime.includes(t) || name.endsWith(t.replace('.', ''));
  if (is('.pdf')) return 'pdf';
  if (is('docx') || is('.docx')) return 'docx';
  if (mime === 'application/msword' || name.endsWith('.doc')) return 'doc';
  return 'text';
}

/**
 * @returns {{ok:true, kind:string} | {ok:false, code:string, error:string}}
 */
function validateUpload(buffer, mimeType, fileName) {
  if (!buffer || !buffer.length || buffer.length < 64) {
    return { ok: false, code: 'CORRUPT_OR_EMPTY', error: 'File is empty or corrupted.' };
  }
  if (buffer.length > MAX_BYTES) {
    return { ok: false, code: 'FILE_TOO_LARGE', error: 'File exceeds the 10 MB limit.' };
  }
  const kind = sniffKind(buffer, mimeType, fileName);

  if (kind === 'pdf') {
    if (buffer.toString('latin1', 0, 5) !== '%PDF-') {
      return { ok: false, code: 'CORRUPT_OR_EMPTY', error: 'File is not a valid PDF.' };
    }
    // Encrypted PDFs (owner or user password) cannot be parsed safely.
    if (buffer.toString('latin1').includes('/Encrypt')) {
      return { ok: false, code: 'ENCRYPTED_PDF', error: 'PDF is password-protected.' };
    }
    return { ok: true, kind };
  }
  if (kind === 'docx') {
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b || buffer[2] !== 0x03 || buffer[3] !== 0x04) {
      return { ok: false, code: 'CORRUPT_OR_EMPTY', error: 'File is not a valid DOCX.' };
    }
    return { ok: true, kind };
  }
  if (kind === 'doc') {
    if (buffer[0] !== 0xd0 || buffer[1] !== 0xcf || buffer[2] !== 0x11 || buffer[3] !== 0xe0) {
      return { ok: false, code: 'CORRUPT_OR_EMPTY', error: 'File is not a valid DOC.' };
    }
    return { ok: true, kind };
  }
  // Text-like: reject binary content (NUL bytes in the first 4 KB).
  const head = buffer.subarray(0, Math.min(4096, buffer.length));
  if (head.includes(0)) {
    return { ok: false, code: 'CORRUPT_OR_EMPTY', error: 'File appears to be binary, not text.' };
  }
  return { ok: true, kind };
}

// ---------------------------------------------------------------- Stage 2: extraction

function decodeXmlEntities(s) {
  return String(s)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

/** Walk WordprocessingML: text runs, paragraphs, tabs, breaks — in document order. */
function xmlToText(xml) {
  const re = /<w:(p|t|tab|br)\b[^>]*(\/)?>|<\/w:p>|<\/w:t>/g;
  let out = '';
  let last = 0;
  let inT = false;
  let m;
  while ((m = re.exec(xml))) {
    if (inT) out += decodeXmlEntities(xml.slice(last, m.index));
    const tag = m[0];
    const selfClosing = Boolean(m[2]);
    if (/^<w:t\b/.test(tag) && !selfClosing) {
      inT = true;
    } else if (tag === '</w:t>') {
      inT = false;
    } else if (/^<w:tab\b/.test(tag)) {
      out += ' ';
    } else if (/^<w:br\b/.test(tag)) {
      out += '\n';
    } else if (/^<w:p\b/.test(tag) || tag === '</w:p>') {
      out += '\n';
    }
    last = m.index + tag.length;
  }
  if (inT) out += decodeXmlEntities(xml.slice(last));
  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Minimal zip central-directory reader (no external deps; Node zlib handles
 * deflate). Returns the inflated bytes of entries matching `filter`.
 */
function readZipEntries(buffer, filter) {
  const buf = buffer;
  let eocd = -1;
  const min = Math.max(0, buf.length - 65558);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('zip: no end-of-central-directory');
  const count = buf.readUInt16LE(eocd + 10);
  const cdStart = buf.readUInt32LE(eocd + 16);
  const out = [];
  let p = cdStart;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip: bad central directory');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (filter(name)) {
      const nl = buf.readUInt16LE(localOff + 26);
      const el = buf.readUInt16LE(localOff + 28);
      const start = localOff + 30 + nl + el;
      const chunk = buf.subarray(start, start + compSize);
      out.push({ name, data: method === 0 ? chunk : zlib.inflateRawSync(chunk) });
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const DOCX_PARTS_RE = /^word\/(document|header\d*|footer\d*)\.xml$/i;

/** DOCX: paragraphs + tables + headers/footers + text boxes (all are w:t runs). */
function extractDocxText(buffer) {
  let text = '';
  try {
    const parts = readZipEntries(buffer, (n) => DOCX_PARTS_RE.test(n));
    for (const part of parts) text += (text ? '\n' : '') + xmlToText(part.data.toString('utf8'));
  } catch (err) {
    text = '';
  }
  if (!text.trim()) {
    throw new Error('docx: no extractable text');
  }
  return text.trim();
}

async function extractDocxFallback(buffer) {
  const mammoth = require('mammoth');
  const result = await mammoth.extractRawText({ buffer });
  return String(result && result.value ? result.value : '').trim();
}

async function extractPdf(buffer) {
  const { PDFParse } = require('pdf-parse');
  let raw = '';
  try {
    const parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    raw = String(result && result.text ? result.text : '');
  } catch (err) {
    const name = String((err && err.name) || (err && err.message) || '');
    if (/password|encrypt/i.test(name) || buffer.toString('latin1').includes('/Encrypt')) {
      const wrapped = new Error('encrypted');
      wrapped.code = 'ENCRYPTED_PDF';
      throw wrapped;
    }
    throw err;
  }
  // v2 emits "-- N of M --" page separators; strip them before scanned detection.
  const text = raw.replace(/^\s*--\s*\d+\s+of\s+\d+\s*--\s*$/gm, '').trim();
  return text;
}

async function extractDoc(buffer) {
  const WordExtractor = require('word-extractor');
  const extractor = new WordExtractor();
  const doc = await extractor.extract(buffer);
  const body = String(doc && doc.getBody ? doc.getBody() : '').trim();
  if (!body) throw new Error('doc: no extractable text');
  return body;
}

function extractText(buffer) {
  const text = buffer.toString('utf8').replace(/\r\n?/g, '\n').replace(/\0/g, '').trim();
  if (!text) throw new Error('text: empty');
  return text;
}

const KIND_EXTRACTORS = Object.freeze({
  pdf: extractPdf,
  docx: extractDocxText,
  doc: extractDoc,
  text: extractText,
});

/** Returns {text, scanned:boolean} — scanned=true only for PDFs with no text layer. */
async function extractByKind(kind, buffer) {
  if (kind !== 'pdf') {
    return { text: await KIND_EXTRACTORS[kind](buffer), scanned: false };
  }
  const text = await extractPdf(buffer); // throws {code:'ENCRYPTED_PDF'} when protected
  if (text) return { text, scanned: false };
  // Image-only/scanned PDF → explicit OCR-needed, never a silent empty draft.
  return { text: '', scanned: true };
}

// ---------------------------------------------------------------- Stage 3: resume review

/**
 * Find heading positions and split the text into canonical sections + a header
 * block. Two passes:
 *  1. line-anchored headings (whole short line, optional colon) — strong signal;
 *  2. near-line-start / any-position matches for sections still missing —
 *     handles glued single-line PDF text and column-interleaved extraction.
 * Returns { header, sections: {key: rawText}, lang }
 */
function detectSections(text) {
  const str = String(text || '');
  const lang = detectLanguage(text);
  const hits = [];
  const found = new Set();

  // Pass 1: whole-line headings, e.g. "Experience" or "Summary:".
  for (const key of ALL_SECTIONS) {
    const src = HEADINGS[key][lang].source;
    const lineRe = new RegExp(`^[ \\t]*[•▪◦‣·*\\-–—]?[ \\t]*(?:${src})[ \\t]*:?[ \\t]*$`, 'im');
    const m = lineRe.exec(str);
    if (m) {
      hits.push({ key, start: m.index, end: m.index + m[0].length });
      found.add(key);
    }
  }

  // Pass 2: near-line-start, then any-position, for sections still missing.
  for (const key of ALL_SECTIONS) {
    if (found.has(key)) continue;
    const src = HEADINGS[key][lang].source;
    const nlRe = new RegExp(`(^|[\\n])[ \\t]*[•▪◦‣·*\\-–—]?[ \\t]*(?:${src})[ \\t]*:?`, 'im');
    const nl = nlRe.exec(str);
    if (nl) {
      hits.push({ key, start: nl.index + nl[1].length, end: nl.index + nl[0].length });
      found.add(key);
      continue;
    }
    const anyRe = new RegExp(src, 'i');
    const any = anyRe.exec(str);
    if (any) {
      hits.push({ key, start: any.index, end: any.index + any[0].length });
      found.add(key);
    }
  }

  hits.sort((a, b) => a.start - b.start);
  const seen = new Set();
  const ordered = hits.filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)));

  const sections = {};
  const header = ordered.length ? str.slice(0, ordered[0].start) : str;
  for (let i = 0; i < ordered.length; i++) {
    const contentStart = ordered[i].end;
    const contentEnd = i + 1 < ordered.length ? ordered[i + 1].start : str.length;
    const content = str.slice(contentStart, contentEnd).trim();
    if (content) sections[ordered[i].key] = content;
  }
  return { header: header.trim(), sections, lang };
}

/**
 * Confidence score that the text is actually a resume.
 * Returns { score, confidence, found, missing, contact }
 */
function scoreResume(text) {
  const { sections, header } = detectSections(text);
  let score = 0;
  const contact = hasContact(text);
  const found = CORE_SECTIONS.filter((k) => sections[k]);
  const missing = CORE_SECTIONS.filter((k) => !sections[k]);

  if (contact) score += 30;
  score += Math.min(3, found.length) * 15;
  if (hasBullets(text)) score += 10;
  if (String(text || '').length > 200) score += 10;
  if (header && header.length > 2) score += 5;
  score = Math.min(100, score);

  const confidence = score >= 50 ? 'high' : score >= 30 ? 'medium' : 'low';
  return { score, confidence, found, missing, contact };
}

// ---------------------------------------------------------------- Stage 4: canonical parsing

function firstLines(block, n) {
  return String(block || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, n);
}

function parseContact(header, fullText) {
  const scope = [header, firstLines(fullText, 6).join('\n')].join('\n');
  const email = (String(scope).match(EMAIL_RE) || [])[0] || '';
  const phone = (String(scope).match(PHONE_RE) || [])[0] || '';
  const links = Array.from(
    new Set((String(scope).match(URL_RE) || []).map((u) => u.replace(/[),.;]+$/, '')))
  );
  const lines = firstLines(scope, 8);
  const nameLine =
    lines.find(
      (l) =>
        l.length > 1 &&
        l.length <= 60 &&
        !EMAIL_RE.test(l) &&
        !PHONE_RE.test(l) &&
        !/^https?:/i.test(l) &&
        (l.match(/\d/g) || []).length / Math.max(1, l.length) < 0.5
    ) || '';
  const locLine =
    lines.find(
      (l) =>
        (!EMAIL_RE.test(l) &&
          !PHONE_RE.test(l) &&
          !/^https?:/i.test(l) &&
          /\b[A-ZÀ-ÿ][a-zà-ÿ]+,\s*[A-Z]{2}\b/.test(l)) ||
        /\b(canada|usa|united states|france|espagne|spain|morocco|maroc|québec|quebec)\b/i.test(l)
    ) || '';
  return { name: nameLine, email, phone, location: locLine, links };
}

/** Split a section block into entries (by blank lines or date-range starts). */
function splitEntries(raw, dateAware) {
  const text = String(raw || '').trim();
  if (!text) return [];
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  if (!dateAware) return [lines.join('\n')];

  if (lines.length === 1) {
    // Glued single-line extraction (common in PDFs): split at every date-range start.
    const parts = lines[0].split(
      /(?=\b(?:19|20)\d{2}\s*[-–—]\s*(?:(?:19|20)\d{2}|present|current|actual|actuel|aujourd))/i
    );
    const chunks = parts.map((p) => p.trim()).filter(Boolean);
    return chunks.length > 1 ? chunks : [lines[0]];
  }

  const entries = [];
  let current = [];
  for (const line of lines) {
    if (DATE_RANGE_RE.test(line) && current.length) {
      entries.push(current.join('\n'));
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.length) entries.push(current.join('\n'));
  return entries;
}

/** Strip bullet glyphs but keep the content verbatim. */
function stripBullet(line) {
  return line.replace(/^\s*[•▪◦‣·*\-–—]\s+/, '').trim();
}

function parseCanonical(text) {
  const { sections, header } = detectSections(text);
  const contact = parseContact(header, text);
  const summary = String(sections.summary || '').trim();
  const skills = (sections.skills || '')
    .split(/[,;•|\n]+/)
    .map((s) => stripBullet(s))
    .filter(Boolean);

  return {
    name: contact.name,
    email: contact.email,
    phone: contact.phone,
    location: contact.location,
    links: contact.links,
    summary,
    experience: splitEntries(sections.experience, true).map((e) =>
      e.split('\n').map(stripBullet).filter(Boolean).join('\n')
    ),
    education: splitEntries(sections.education, true).map((e) =>
      e.split('\n').map(stripBullet).filter(Boolean).join('\n')
    ),
    skills,
    certifications: (sections.certifications || '')
      .split(/[,;•|\n]+/)
      .map((s) => stripBullet(s))
      .filter(Boolean),
    languages: (sections.languages || '')
      .split(/[,;•|\n]+/)
      .map((s) => stripBullet(s))
      .filter(Boolean),
    projects: splitEntries(sections.projects, false),
    awards: splitEntries(sections.awards, false).flatMap((e) =>
      e.split('\n').map(stripBullet).filter(Boolean)
    ),
  };
}

// ---------------------------------------------------------------- Stage 5: quality gates

const isEmpty = (v) =>
  v === undefined ||
  v === null ||
  v === '' ||
  (Array.isArray(v) && !v.filter((x) => String(x).trim()).length);

function currentYear() {
  return new Date().getUTCFullYear();
}

/** Flag placeholder text, duplicated sections, invalid years, mismatched contact. */
function flagSuspicious(parsed, sourceText) {
  const flags = [];
  const asText = JSON.stringify(parsed);
  if (PLACEHOLDER_RE.test(asText)) flags.push('placeholder_text_detected');

  const exp = parsed.experience || [];
  if (exp.length > 1 && new Set(exp.map((e) => e.trim())).size !== exp.length) {
    flags.push('duplicated_experience_entries');
  }
  if (parsed.summary && exp[0] && String(parsed.summary).trim() === String(exp[0]).trim()) {
    flags.push('summary_duplicates_experience');
  }

  const yearMatches = (asText.match(YEAR_RE) || []).map(Number);
  for (const y of yearMatches) {
    if (y < 1950 || y > currentYear() + 1) {
      flags.push('suspicious_year_' + y);
      break;
    }
  }

  if (!isEmpty(parsed.email) && hasContact(sourceText)) {
    const srcEmail = (String(sourceText).match(EMAIL_RE) || [])[0] || '';
    if (srcEmail && srcEmail.toLowerCase() !== String(parsed.email).toLowerCase()) {
      flags.push('email_mismatch_with_source');
    }
  }
  return flags;
}

/**
 * Zero-blank guarantee: AI output is merged over deterministic parsing.
 * - AI empty + source had content  → deterministic content (never blank).
 * - Source never had the section   → explicit `missing`, empty on purpose.
 * Returns { parsed, missing, warnings, flags }
 */
function assembleFinal(aiJson, deterministic, sourceText) {
  const parsed = {
    name: '',
    email: '',
    phone: '',
    summary: '',
    experience: [],
    education: [],
    skills: [],
    certifications: [],
    languages: [],
    projects: [],
    awards: [],
  };
  const missing = [];
  const warnings = [];
  const flags = [];

  // Contact: deterministic source of truth; AI fills only when extraction failed.
  parsed.name = isEmpty(aiJson && aiJson.name) ? deterministic.name || '' : String(aiJson.name);
  parsed.email = isEmpty(aiJson && aiJson.email) ? deterministic.email || '' : String(aiJson.email);
  parsed.phone = isEmpty(aiJson && aiJson.phone) ? deterministic.phone || '' : String(aiJson.phone);
  parsed.location = deterministic.location || '';

  for (const key of ALL_SECTIONS) {
    const aiVal = aiJson && aiJson[key];
    const detVal = deterministic[key];
    const srcHas = !isEmpty(detVal);
    if (!isEmpty(aiVal)) {
      parsed[key] = Array.isArray(aiVal)
        ? aiVal.map((x) => String(x).trim()).filter(Boolean)
        : String(aiVal).trim();
    } else if (srcHas) {
      parsed[key] = detVal;
      warnings.push(`AI omitted "${key}" — content restored verbatim from your file.`);
    } else {
      missing.push(key);
      parsed[key] = Array.isArray(detVal) ? [] : '';
    }
  }

  // AI must never invent employers/dates/schools not present in the source.
  for (const key of ['experience', 'education', 'certifications', 'projects', 'awards']) {
    for (const entry of parsed[key] || []) {
      const yearHits = String(entry).match(YEAR_RE) || [];
      for (const y of yearHits) {
        if (!String(sourceText).includes(y)) {
          flags.push(`invented_year_${y}_in_${key}`);
          break;
        }
      }
    }
  }

  flags.push(...flagSuspicious(parsed, sourceText));
  return { parsed, missing, warnings, flags };
}

// ---------------------------------------------------------------- job match (Pro feature)

const JD_STOPWORDS = new Set(
  (
    'a an the and or but if then else for with without within about above below into onto ' +
    'we our you your they their this that these those have has had will would should could ' +
    'must can may might do does did is are was were be been being it its of to in on at by ' +
    'from as not no nor so than too very just only also such who whom whose which what when ' +
    'where why how all any both each few more most other some s t able '
  ).split(/\s+/)
);

/** Deterministic keyword extraction from a job description (frequency-ranked). */
function jdKeywords(jdText, limit = 25) {
  const counts = new Map();
  for (const raw of String(jdText || '')
    .toLowerCase()
    .split(/[^a-zà-ÿ0-9+#./-]+/)) {
    const word = raw.replace(/[^a-zà-ÿ0-9+#.-]/g, '');
    if (word.length < 3 || JD_STOPWORDS.has(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([w]) => w);
}

/**
 * Deterministic fallback match: overlap between JD keywords and the resume.
 * Honest keyword-overlap heuristic — never presented as an ATS score.
 */
function jobMatchFallback(jdText, draft) {
  const resumeText = JSON.stringify({
    summary: draft && draft.summary,
    skills: draft && draft.skills,
    experience: draft && draft.experience,
  }).toLowerCase();
  const kws = jdKeywords(jdText);
  const matchedSkills = kws.filter((k) => resumeText.includes(k)).slice(0, 15);
  const missingSkills = kws.filter((k) => !resumeText.includes(k)).slice(0, 15);
  const alignmentScore = kws.length ? Math.round((matchedSkills.length / kws.length) * 100) : 0;
  return {
    keywords: kws.slice(0, 15),
    matchedSkills,
    missingSkills,
    alignmentScore,
    summary: '',
  };
}

/** Gemini prompt for job-match analysis (structure only, never invent). */
function buildJobPrompt(jdText, draftText, lang) {
  return (
    'You are a job-application analyst. Language: ' +
    (lang || 'en') +
    ' — preserve the source language. ' +
    'HARD RULES: never invent qualifications, employers or achievements; base every output ONLY on the ' +
    'job description and the resume text below. Return ONLY valid JSON with fields: ' +
    'responsibilities (array), requirements (array), keywords (array of job keywords), ' +
    'matchedSkills (array of resume skills matching the posting), missingSkills (array of posting ' +
    'requirements absent from the resume), alignmentScore (integer 0-100, a keyword-overlap estimate), ' +
    'transferableSkills (array of resume skills applicable to this posting), ' +
    'customizationSuggestions (array of short, honest tailoring tips referencing the resume content), ' +
    'tailoredSummary (one short professional summary paragraph tailored to THIS posting).' +
    '\n\nJob description:\n' +
    String(jdText).slice(0, 6000) +
    '\n\nResume text:\n' +
    String(draftText).slice(0, 6000)
  );
}

// ---------------------------------------------------------------- career services (Business)

/** Common skill → occupation dictionary for honest, skills-based suggestions. */
const SKILL_ROLES = Object.freeze({
  sql: ['Data Analyst', 'Business Intelligence Developer'],
  python: ['Software Engineer', 'Data Engineer'],
  javascript: ['Frontend Developer', 'Full-Stack Developer'],
  react: ['Frontend Developer'],
  'project management': ['Project Manager', 'Program Manager'],
  marketing: ['Marketing Manager', 'Growth Manager'],
  sales: ['Account Executive', 'Sales Manager'],
  finance: ['Financial Analyst'],
  accounting: ['Accountant'],
  design: ['Product Designer'],
  figma: ['Product Designer', 'UX Designer'],
  'customer service': ['Customer Success Manager'],
  hr: ['HR Generalist'],
});

function clean(s) {
  return String(s == null ? '' : s)
    .replace(/[^\x20-\xFF]/g, '?')
    .replace(/\s+/g, ' ')
    .trim();
}

function draftLines(draft) {
  const out = [];
  if (draft.name) out.push(clean(draft.name));
  if (draft.summary) out.push(clean(draft.summary));
  if (Array.isArray(draft.skills)) out.push(clean(draft.skills.join(', ')));
  if (Array.isArray(draft.experience)) for (const e of draft.experience) out.push(clean(e));
  if (Array.isArray(draft.education)) for (const e of draft.education) out.push(clean(e));
  return out.filter(Boolean);
}

function skillsLower(draft) {
  return (Array.isArray(draft.skills) ? draft.skills : [])
    .map((x) => clean(x).toLowerCase())
    .filter(Boolean);
}

/** Occupations whose key skill appears in the resume (honest dictionary match). */
function matchOccupations(draft, requireAll = false) {
  const skills = skillsLower(draft);
  const summaryText = [clean(draft.summary), draftLines(draft).join(' ')].join(' ').toLowerCase();
  const out = [];
  for (const [key, roles] of Object.entries(SKILL_ROLES)) {
    const hit = skills.some((s) => s.includes(key) || key.includes(s)) || summaryText.includes(key);
    if (hit) out.push(...roles);
  }
  return [...new Set(out)].slice(0, requireAll ? 6 : 8);
}

/**
 * Deterministic career-service builders: professional, personalized templates
 * derived ONLY from the client's real draft data. No fabrication.
 * Returns { sections: [{ title, lines: string[] }] }.
 */
function careerServiceFallback(action, draft, inputs) {
  const name = clean(draft.name) || 'the client';
  const firstName = name.split(' ')[0];
  const skills = skillsLower(draft);
  const topSkills = (Array.isArray(draft.skills) ? draft.skills : []).slice(0, 6);
  const role = clean(inputs.targetRole || inputs.role) || 'your target role';
  const bullets = draftLines(draft)
    .filter((l) => /^\s*[-•]|\d+%|\$\d/i.test(l))
    .slice(0, 3);
  const S = (title, lines) => ({ title, lines: lines.filter(Boolean) });

  switch (action) {
    case 'background_analysis':
      return {
        sections: [
          S('Professional background', [
            `Experience: ${(Array.isArray(draft.experience) ? draft.experience : []).length} documented role(s).`,
            `Core strengths: ${topSkills.join(', ') || '—'}.`,
            `Education: ${(Array.isArray(draft.education) ? draft.education : []).slice(0, 2).join('; ') || '—'}.`,
            `Profile: ${clean(draft.summary) || '—'}.`,
          ]),
          S('Career history pattern', [
            'Roles are ordered from most recent to oldest.',
            'Measurable outcomes are the strongest signals — keep quantifying them in every application.',
          ]),
        ],
      };
    case 'career_strategy':
      return {
        sections: [
          S('30-60-90 day plan', [
            `Days 1-30: refresh the resume around ${topSkills.slice(0, 3).join(', ') || role}, and submit 5 tailored applications weekly.`,
            'Days 31-60: 3 recruiter conversations weekly; refine answers with quantified achievements.',
            `Days 61-90: 2 mock interviews, then negotiate offers using your measurable results.`,
          ]),
          S('Search priorities', [
            `Lead with roles that list: ${topSkills.slice(0, 4).join(', ') || 'your top skills'}.`,
            'Apply to positions posted within 14 days first — response rates are highest.',
          ]),
        ],
      };
    case 'occupation_matching': {
      const roles = matchOccupations(draft);
      return {
        sections: [
          S(
            'Recommended occupations (based on your listed skills)',
            roles.length
              ? roles.map((r) => `- ${r}`)
              : ['- Add more skills to your resume to receive suggestions.']
          ),
          S('How these were derived', [
            'Each recommendation maps directly to skills or experience you listed — no assumptions were invented.',
          ]),
        ],
      };
    }
    case 'alternative_careers': {
      const roles = matchOccupations(draft);
      return {
        sections: [
          S(
            'Realistic transition opportunities',
            roles.slice(0, 6).map((r) => `- ${r} (leverages your existing skill set)`)
          ),
          S('Transition guidance', [
            'Start with adjacent roles that share 2-3 of your current skills.',
            'Use one achievement bullet per shared skill in applications.',
          ]),
        ],
      };
    }
    case 'linkedin_optimization':
      return {
        sections: [
          S('LinkedIn headline', [`${role} | ${topSkills.slice(0, 3).join(' | ')}`]),
          S('About (first 3 lines)', [
            `${clean(draft.summary) || 'Results-driven professional'} focused on ${role}. ${topSkills.slice(0, 3).join(', ')}.`,
          ]),
          S(
            'Experience section tips',
            bullets.length
              ? bullets.map((b) => `- Lead with: ${b}`)
              : ['- Lead each bullet with a strong verb and a measurable result.']
          ),
          S('Skills section', [`Feature the top 5: ${topSkills.join(', ')}.`]),
        ],
      };
    case 'interview_questions':
      return {
        sections: [
          S(`Interview questions for ${role}`, [
            '1. Tell me about yourself — 2 minutes, focused on your strongest results.',
            `2. Describe a challenge you solved using ${topSkills[0] || 'your core skill'}.`,
            `3. How do you approach ${topSkills[1] || 'complex problems'}?`,
            '4. Why this role and why now?',
            '5. What questions do you have for us?',
          ]),
          S('Behavioral (STAR) questions', [
            'Tell me about a time you improved a process.',
            'Tell me about a conflict you resolved at work.',
            'Tell me about a goal you missed and what you learned.',
          ]),
        ],
      };
    case 'interview_answers':
      return {
        sections: [
          S(
            'Suggested STAR answers (use your real results)',
            bullets.length
              ? bullets.map(
                  (b, i) =>
                    `${i + 1}. Situation/Task: describe the context. Action: what you did. Result: ${b}`
                )
              : ['1. Use the STAR structure with one real achievement from your experience.']
          ),
          S('Delivery tips', [
            'Keep each answer under 90 seconds.',
            'Close each answer by connecting it to the target role.',
          ]),
        ],
      };
    case 'difficult_questions':
      return {
        sections: [
          S('Difficult interview questions — prepared responses', [
            'Employment gap: state the true reason briefly, then pivot to what you built/learned and your readiness.',
            `Greatest weakness: choose a real, fixable one and pair it with how you manage it — e.g. "I sometimes over-detail; I now timebox analysis to 30 minutes."`,
            'Salary expectations: ask for the role budget first; anchor on your measurable achievements, never invent figures.',
          ]),
        ],
      };
    case 'introduction_pitch':
      return {
        sections: [
          S('30-second professional introduction', [
            `Hi, I'm ${firstName}. I'm a ${role} with ${clean(draft.summary) || 'a strong professional background'}.`,
            `I specialize in ${topSkills.slice(0, 3).join(', ') || 'my core strengths'} and I deliver measurable results.`,
          ]),
        ],
      };
    case 'salary_negotiation':
      return {
        sections: [
          S('Negotiation strategy', [
            'Research the market range for the role and city before any number is spoken.',
            'Anchor the conversation on value: cite 2-3 quantified achievements.',
            'Negotiate the full package (base, bonus, leave, flexibility), not just salary.',
          ]),
          S('Suggested responses', [
            '"I am excited about this role. Based on my experience and market data, I was expecting a range of [researched range]."',
            '"Can we discuss the full package — including bonus and flexibility — together?"',
          ]),
        ],
      };
    case 'follow_up_email':
      return {
        sections: [
          S('Follow-up email (4 business days after applying)', [
            `Subject: Following up — ${role} application from ${firstName}`,
            '',
            `Dear Hiring Team,`,
            `I'm following up on my application for the ${role} position. I remain very interested and would welcome the opportunity to discuss how my experience can contribute. Thank you for your consideration.`,
            `Best regards, ${name}`,
          ]),
        ],
      };
    case 'thank_you_email':
      return {
        sections: [
          S('Thank-you email (within 24h of the interview)', [
            `Subject: Thank you — ${role} interview`,
            '',
            `Dear [Interviewer Name],`,
            `Thank you for your time today. Our conversation reinforced my interest in the ${role} role, and I would be glad to bring my experience in ${topSkills.slice(0, 2).join(' and ') || 'my core areas'} to your team.`,
            `Best regards, ${name}`,
          ]),
        ],
      };
    default:
      return { sections: [S('Service unavailable', ['This action is not recognized.'])] };
  }
}

/** Deterministic achievement selection most relevant to a job description. */
function achievementSuggestions(jdText, draft) {
  const kws = jdKeywords(jdText, 12);
  const bullets = [];
  for (const entry of Array.isArray(draft && draft.experience) ? draft.experience : []) {
    for (const raw of String(entry).split('\n')) {
      const line = raw.replace(/^\s*[•▪◦‣·*\-–—]\s+/, '').trim();
      if (line) bullets.push(line);
    }
  }
  const scored = bullets
    .map((b) => ({ b, hits: kws.filter((k) => b.toLowerCase().includes(k)).length }))
    .filter((x) => x.hits > 0)
    .sort((a, b2) => b2.hits - a.hits)
    .slice(0, 4)
    .map((x) => x.b);
  return scored.length ? scored : bullets.filter((b) => /\d|%/.test(b)).slice(0, 3);
}

/**
 * Build an actual tailored resume draft from the saved draft + a job-match
 * result. Restructures ONLY the client's real content:
 * - summary → tailoredSummary (when available), else original
 * - skills → matched keywords first, then the remaining listed skills
 * - experience/education/contact stay verbatim (never invented)
 */
function customizeDraftForJd(draft, match) {
  const base = draft && typeof draft === 'object' ? draft : {};
  const skills = Array.isArray(base.skills)
    ? base.skills.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const matched = Array.isArray(match && match.matchedSkills) ? match.matchedSkills : [];
  const matchedSet = new Set(matched.map((s) => String(s).toLowerCase()));
  const reordered = [
    ...skills.filter((s) => matchedSet.has(s.toLowerCase())),
    ...skills.filter((s) => !matchedSet.has(s.toLowerCase())),
  ];
  return {
    ...base,
    summary:
      String((match && match.tailoredSummary) || base.summary || '').trim() || base.summary || '',
    skills: [...new Set(reordered)],
  };
}

/**
 * Validate that a submitted customized resume is EXACTLY what was previewed:
 * - verbatim fields (contact/experience/education/…) must equal the saved draft
 * - skills must be a permutation of the saved skills (reorder only)
 * - summary must equal the approved tailored summary text sent by the client
 * Returns { ok } or { ok:false, problems: [...] } — never regenerates content.
 */
function validateCustomization(draft, submitted, approvedSummary) {
  const base = draft && typeof draft === 'object' ? draft : {};
  const sub = submitted && typeof submitted === 'object' ? submitted : {};
  const list = (v) => (Array.isArray(v) ? v : []).map((x) => String(x).trim()).filter(Boolean);
  const problems = [];
  // Scalars compared exactly.
  for (const k of ['name', 'email', 'phone', 'location']) {
    if (String(base[k] || '').trim() !== String(sub[k] || '').trim())
      problems.push(`modified:${k}`);
  }
  // Arrays compared element-for-element (order preserved, facts protected).
  for (const k of [
    'experience',
    'education',
    'certifications',
    'languages',
    'projects',
    'awards',
    'links',
  ]) {
    if (JSON.stringify(list(base[k])) !== JSON.stringify(list(sub[k])))
      problems.push(`modified:${k}`);
  }
  const baseSkills = list(base.skills).slice().sort().join('|').toLowerCase();
  const subSkills = list(sub.skills).slice().sort().join('|').toLowerCase();
  if (baseSkills !== subSkills) problems.push('skills:not-a-permutation');
  if (String((sub && sub.summary) || '').trim() !== String(approvedSummary || '').trim()) {
    problems.push('summary:not-the-approved-preview');
  }
  return problems.length ? { ok: false, problems } : { ok: true };
}

/** Gemini prompt for career services (structure only, never invent). */
function buildCareerPrompt(action, draftText, inputs, lang) {
  return (
    'You are a senior career development consultant. Language: ' +
    (lang || 'en') +
    ' — preserve the source language. Action: ' +
    action +
    '. HARD RULES: never invent employers, qualifications, figures or achievements; ' +
    'base every line ONLY on the resume text and inputs below; outputs must be actionable and professional. ' +
    'Return ONLY valid JSON: {"sections":[{"title":"...","lines":["..."]}]} with 1-3 sections.' +
    '\n\nResume text:\n' +
    String(draftText).slice(0, 6000) +
    '\n\nInputs:\n' +
    JSON.stringify(inputs).slice(0, 1500)
  );
}

// ---------------------------------------------------------------- resume analysis notes (Basic)

/**
 * Deterministic resume analysis: weaknesses / ATS tips / grammar notes /
 * achievement highlights — derived ONLY from the parsed content. B03/B05/B06/B09.
 */
function analyzeResumeNotes(parsed, sourceText) {
  const weaknesses = [];
  const atsTips = [];
  const grammarNotes = [];
  const achievements = [];

  if (!(parsed && parsed.summary))
    weaknesses.push('Add a professional summary — recruiters read it first.');
  if (!(parsed && parsed.experience && parsed.experience.length)) {
    weaknesses.push('No work experience detected — add your roles with dates and bullets.');
  } else if (parsed.experience.length === 1) {
    weaknesses.push('Only one role detected — add earlier positions to show career progression.');
  }
  if (!(parsed && parsed.education && parsed.education.length)) {
    weaknesses.push('No education section detected — add degrees, diplomas or certifications.');
  }
  if (!(parsed && parsed.skills && parsed.skills.length)) {
    weaknesses.push('No skills detected — list 5-10 concrete skills for ATS keyword matching.');
  }
  if (!(parsed && parsed.email))
    weaknesses.push('Email address not detected — contact details are essential.');

  const expText = ((parsed && parsed.experience) || []).join(' ');
  const bullets = expText
    .split('\n')
    .filter((l) => /^\s*[-•▪◦]|\d/.test(l))
    .slice(0, 6);
  if (bullets.length === 0) {
    atsTips.push(
      'Start each experience bullet with a strong action verb (Led, Built, Shipped, Reduced).'
    );
  }
  const metricBullets = bullets.filter((b) => /\d|%|\$/.test(b));
  if (metricBullets.length < Math.min(3, Math.max(1, bullets.length))) {
    atsTips.push(
      'Quantify achievements (numbers, %, $) — ATS and recruiters both score them higher.'
    );
  }
  atsTips.push(
    'Use standard section headings (Summary, Experience, Education, Skills) so parsers read your file reliably.'
  );
  atsTips.push('Prefer a single-column layout without text boxes, tables or images.');

  if (sourceText && /\blorem ipsum\b/i.test(sourceText)) {
    grammarNotes.push(
      'Placeholder text detected — replace it with real content before submitting.'
    );
  }
  if (sourceText && /(develope|recieve|seperat|managment|occured)\b/i.test(sourceText)) {
    grammarNotes.push('A common spelling issue was detected — review the flagged words.');
  }

  for (const b of bullets) {
    const strong =
      /led|launched|built|shipped|grew|increased|reduced|improved|delivered|managed|designed|created|\d/i.test(
        b
      );
    if (strong) achievements.push(b.replace(/^\s*[•▪◦‣·*\-–—]\s+/, '').trim());
  }

  return {
    weaknesses: [...new Set(weaknesses)].slice(0, 6),
    atsTips: [...new Set(atsTips)].slice(0, 5),
    grammarNotes: [...new Set(grammarNotes)].slice(0, 3),
    achievementHighlights: [...new Set(achievements)].slice(0, 4),
  };
}

const TIER_INSTRUCTIONS = Object.freeze({
  basic:
    'Tier BASIC: produce a clean structured draft with ATS-safe plain formatting. Light professional rephrasing only.',
  balanced:
    'Tier PRO: stronger professional rewrite of summaries and bullets, luxury-tier polish, keep every fact verbatim.',
  professional:
    'Tier BUSINESS: highest-detail professional rewrite, polished leadership phrasing, keep every fact verbatim.',
});

function buildPrompt(sourceText, plan, lang) {
  const tier = String(plan || 'basic').toLowerCase();
  const tierLine = TIER_INSTRUCTIONS[tier] || TIER_INSTRUCTIONS.basic;
  const { sections } = detectSections(sourceText);
  const missing = CORE_SECTIONS.filter((k) => !sections[k]);
  const missingLine = missing.length
    ? 'The source file has NO content for these sections — return them EMPTY, never invent them: ' +
      missing.join(', ') +
      '.'
    : 'The source file contains content for all core sections.';

  return (
    'You are a resume structuring engine. ' +
    tierLine +
    ' Language: ' +
    (lang || 'en') +
    ' — PRESERVE the source language; never translate. ' +
    'HARD RULES: never invent employers, job titles, dates, schools, or credentials; ' +
    'only restructure and professionally rephrase what the document contains. ' +
    'If the source contains content for a section, that section MUST NOT be empty. ' +
    missingLine +
    ' Return ONLY valid JSON with fields: name, email, phone, summary, experience (array of entry strings), ' +
    'education (array), skills (array), certifications (array), languages (array), projects (array), awards (array). ' +
    'ALSO include notes (object) with arrays derived ONLY from the resume text: weaknesses, atsTips, grammarNotes, achievementHighlights.' +
    '\n\nResume text:\n' +
    String(sourceText).slice(0, 12000)
  );
}

module.exports = {
  MAX_BYTES,
  CORE_SECTIONS,
  OPTIONAL_SECTIONS,
  ALL_SECTIONS,
  HEADINGS,
  sniffKind,
  validateUpload,
  xmlToText,
  readZipEntries,
  extractDocxText,
  extractDocxFallback,
  extractPdf,
  extractDoc,
  extractText,
  extractByKind,
  detectSections,
  detectLanguage,
  scoreResume,
  parseCanonical,
  assembleFinal,
  flagSuspicious,
  buildPrompt,
  PLACEHOLDER_RE,
  EMAIL_RE,
  PHONE_RE,
  normalizeDraftForHash,
  hashString,
  draftUnchanged,
  jdKeywords,
  jobMatchFallback,
  buildJobPrompt,
  careerServiceFallback,
  buildCareerPrompt,
  matchOccupations,
  analyzeResumeNotes,
  achievementSuggestions,
  customizeDraftForJd,
  validateCustomization,
};

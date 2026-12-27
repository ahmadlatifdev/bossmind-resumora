/**
 * resumePdf — dependency-free ATS-safe PDF writer.
 *
 * Generates a clean, text-selectable PDF (Helvetica/WinAnsi) directly from the
 * structured draft. Section headings are localized to the client's content
 * language (EN/FR/ES) so labels like "Experience" / "Expérience" /
 * "Experiencia" stay in the resume's own language.
 *
 * Pure functions — no network, no filesystem, no PII logging.
 */
'use strict';

const SECTION_LABELS = Object.freeze({
  en: {
    contact: 'Contact',
    summary: 'Summary',
    experience: 'Experience',
    education: 'Education',
    skills: 'Skills',
    certifications: 'Certifications',
    languages: 'Languages',
    projects: 'Projects',
    awards: 'Awards',
  },
  fr: {
    contact: 'Contact',
    summary: 'Résumé',
    experience: 'Expérience professionnelle',
    education: 'Formation',
    skills: 'Compétences',
    certifications: 'Certifications',
    languages: 'Langues',
    projects: 'Projets',
    awards: 'Distinctions',
  },
  es: {
    contact: 'Contacto',
    summary: 'Perfil',
    experience: 'Experiencia laboral',
    education: 'Educación',
    skills: 'Habilidades',
    certifications: 'Certificaciones',
    languages: 'Idiomas',
    projects: 'Proyectos',
    awards: 'Premios',
  },
});

const PAGE_W = 612; // US Letter
const PAGE_H = 792;
const MARGIN = 56;
const LINE_H = 14;
const BOTTOM = 56;
const WRAP = 92; // chars per line

function sanitize(s) {
  return String(s == null ? '' : s)
    .replace(/\r\n?/g, '\n')
    .replace(/\u2014/g, '--') // em dash → ASCII (WinAnsi-safe)
    .replace(/\u2019|\u2018/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2022/g, '-')
    .replace(/[^\x20-\xFF]/g, '?');
}

function escapePdf(s) {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/** Wrap a paragraph into lines of ≤ WRAP chars (hard-break long tokens). */
function wrap(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    const words = raw.split(/\s+/).filter(Boolean);
    let line = '';
    for (const word of words) {
      if (!line) {
        line = word;
      } else if ((line + ' ' + word).length <= WRAP) {
        line += ' ' + word;
      } else {
        if (line) out.push(line);
        line = word;
      }
      while (line.length > WRAP) {
        out.push(line.slice(0, WRAP));
        line = line.slice(WRAP);
      }
    }
    if (line) out.push(line);
  }
  return out.length ? out : [''];
}

function arr(value) {
  if (Array.isArray(value)) return value.map((x) => String(x).trim()).filter(Boolean);
  const str = String(value || '').trim();
  return str ? [str] : [];
}

/** Build the ordered list of rendered lines for a draft. */
function renderLines(draft, lang, opts = {}) {
  const L = SECTION_LABELS[lang] || SECTION_LABELS.en;
  const luxury = Boolean(opts.luxury);
  const lines = [];
  const name = sanitize(draft.name).trim();
  if (name) lines.push({ text: name, size: luxury ? 22 : 18, gap: 4 });

  const contactBits = [draft.email, draft.phone, draft.location]
    .map((x) => sanitize(x).trim())
    .filter(Boolean);
  if (contactBits.length) lines.push({ text: contactBits.join(' | '), size: 10, gap: 12 });
  if (draft.links && draft.links.length) {
    lines.push({ text: arr(draft.links).join('  '), size: 9, gap: 12 });
  }
  if (lines.length && !contactBits.length && !name) lines.length = 0;

  const push = (label, entries, size) => {
    if (!entries.length) return;
    lines.push({
      text: label.toUpperCase(),
      size: luxury ? 13 : 12,
      gap: luxury ? 8 : 6,
      heading: true,
      rule: luxury,
    });
    for (const entry of entries) {
      lines.push({ text: entry, size });
      lines.push({ text: '', size: 4 });
    }
  };

  push(L.summary, arr(draft.summary), 10);
  push(L.experience, arr(draft.experience), 10);
  push(L.education, arr(draft.education), 10);
  push(L.skills, arr(draft.skills), 10);
  push(L.certifications, arr(draft.certifications), 10);
  push(L.languages, arr(draft.languages), 10);
  push(L.projects, arr(draft.projects), 10);
  push(L.awards, arr(draft.awards), 10);

  const rendered = [];
  for (const item of lines) {
    const size = item.size || 10;
    const gap = item.gap == null ? 2 : item.gap;
    const wrapped = item.text ? wrap(item.text) : [''];
    for (const w of wrapped) {
      rendered.push({
        text: w,
        size,
        gap: wrapped[wrapped.length - 1] === w ? gap : 0,
        rule: item.rule,
        heading: item.heading,
      });
    }
  }
  return rendered;
}

/** Serialize rendered lines into one PDF buffer (multi-page, text-selectable). */
function buildResumePdf(draft, lang, opts = {}) {
  const luxury = Boolean(opts.luxury);
  const rendered = renderLines(draft, lang, opts);
  if (!rendered.length) {
    const err = new Error('pdf: nothing to render');
    err.code = 'EMPTY_DRAFT';
    throw err;
  }

  // Paginate.
  const pages = [];
  let current = [];
  let y = PAGE_H - MARGIN;
  for (const line of rendered) {
    const height = (line.size || 10) + 2 + (line.gap || 0);
    if (y - height < BOTTOM) {
      pages.push(current);
      current = [];
      y = PAGE_H - MARGIN;
    }
    current.push({ ...line, y: y - (line.size || 10) });
    y -= height;
  }
  if (current.length) pages.push(current);

  // Object graph: 1 catalog, 2 pages, 3 font, then per-page: page + content.
  const pageCount = pages.length;
  const firstPageObj = 4;
  const contentObjStart = firstPageObj + pageCount;
  const totalObjects = 3 + pageCount * 2 + 1;
  const objects = new Array(totalObjects + 1);

  objects[1] = `<< /Type /Catalog /Pages 2 0 R >>`;
  objects[2] = `<< /Type /Pages /Kids [${Array.from({ length: pageCount }, (_, i) => `${firstPageObj + i} 0 R`).join(' ')}] /Count ${pageCount} >>`;
  objects[3] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`;

  for (let p = 0; p < pageCount; p++) {
    const pageObj = firstPageObj + p;
    const contentObj = contentObjStart + p;
    objects[pageObj] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObj} 0 R >>`;
    let stream = '';
    for (const line of pages[p]) {
      if (luxury && line.rule) {
        stream += `0.8 0.8 0.8 rg ${MARGIN} ${line.y - 4} 480 1.2 re f\n`;
      }
      stream += `0 0 0 rg BT /F1 ${line.size || 10} Tf ${MARGIN} ${line.y} Td (${escapePdf(sanitize(line.text))}) Tj ET\n`;
    }
    objects[contentObj] =
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}endstream`;
  }

  // Assemble with exact xref offsets.
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  for (let i = 1; i <= totalObjects; i++) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

module.exports = { SECTION_LABELS, renderLines, buildResumePdf, sanitize, wrap };

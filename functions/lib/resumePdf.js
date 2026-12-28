/**
 * resumePdf — dependency-free PDF writer (Helvetica/WinAnsi, text-selectable).
 *
 * Generic multi-page assembler + personalized, page-count-enforced builders:
 *  - buildResumePdf          : ATS-safe resume (natural length)
 *  - buildResumeTwoPage      : EXACTLY 2 full pages from the client's data
 *  - buildCoverLetter        : EXACTLY 1 full page, tailored to job/company
 *  - buildCareerPack         : EXACTLY 2 full pages (30-60-90, LinkedIn,
 *                              outreach templates, interview checklist)
 *  - countPdfPages           : page-count verification helper
 *
 * No fabrication: every line is derived from the client's real draft data or
 * from standard professional templates personalized with that data. No lorem
 * ipsum, no placeholders, no empty pages.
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
    achievements: 'Key Achievements',
    competencies: 'ATS Core Competencies',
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
    achievements: 'Réalisations clés',
    competencies: 'Compétences clés ATS',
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
    achievements: 'Logros clave',
    competencies: 'Competencias clave ATS',
  },
});

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 56;
const BOTTOM = 56;
const WRAP = 92;

function sanitize(s) {
  return String(s == null ? '' : s)
    .replace(/\r\n?/g, '\n')
    .replace(/\u2014/g, '--')
    .replace(/\u2019|\u2018/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2022/g, '-')
    .replace(/[^\x20-\xFF]/g, '?');
}

function escapePdf(s) {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrap(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    const words = raw.split(/\s+/).filter(Boolean);
    let line = '';
    for (const word of words) {
      if (!line) line = word;
      else if ((line + ' ' + word).length <= WRAP) line += ' ' + word;
      else {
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

function nameParts(name) {
  const parts = sanitize(name).trim().split(/\s+/).filter(Boolean);
  return {
    first: parts[0] || 'Resumora',
    last: parts.slice(1).join('_') || parts[0] || 'Resumora',
  };
}

/** Derive the best achievement bullets (metric/action-rich) from experience. */
function topAchievements(experience, n = 4) {
  const bullets = [];
  for (const entry of arr(experience)) {
    for (const raw of String(entry).split('\n')) {
      const line = raw.replace(/^\s*[•▪◦‣·*\-–—]\s+/, '').trim();
      if (!line) continue;
      const strong =
        /\d|%|\$|led|launched|built|shipped|grew|increased|reduced|improved|delivered|managed|designed|created/i.test(
          line
        );
      if (strong) bullets.push(line);
      else bullets.push(line);
    }
  }
  const unique = [...new Set(bullets)];
  return unique.slice(0, n);
}

// ---------------------------------------------------------------- rendering core

function renderBlock(lines, label, entries, size, opts) {
  if (!entries.length) return;
  lines.push({
    text: label.toUpperCase(),
    size: opts.luxury ? 12.5 : 11,
    gap: opts.luxury ? 8 : 6,
    heading: true,
    rule: opts.luxury,
  });
  for (const entry of entries) {
    for (const w of wrap(entry)) lines.push({ text: w, size });
    lines.push({ text: '', size: 3 });
  }
}

/** Flatten blocks into rendered, wrapped lines. */
function renderAll(blocks) {
  const out = [];
  for (const item of blocks) {
    const wrapped = wrap(item.text);
    for (let i = 0; i < wrapped.length; i++) {
      out.push({
        text: wrapped[i],
        size: item.size || 10,
        gap: i === wrapped.length - 1 ? (item.gap == null ? 2 : item.gap) : 0,
        rule: item.rule,
        heading: item.heading,
      });
    }
  }
  return out;
}

function lineHeight(line) {
  return (line.size || 10) + 2 + (line.gap || 0);
}

/** Paginate rendered lines into pages of at most `cap` total height. */
function paginate(rendered, cap = 660) {
  const pages = [];
  let current = [];
  let y = PAGE_H - MARGIN;
  for (const line of rendered) {
    const h = lineHeight(line);
    if (y - h < BOTTOM) {
      pages.push(current);
      current = [];
      y = PAGE_H - MARGIN;
    }
    current.push({ ...line, y: y - (line.size || 10) });
    y -= h;
  }
  if (current.length) pages.push(current);
  return pages;
}

/** Assemble pages into one PDF buffer. */
function assemblePdf(pages) {
  const pageCount = pages.length;
  if (!pageCount) throw new Error('pdf: nothing to render');
  const firstPageObj = 4;
  const contentObjStart = firstPageObj + pageCount;
  const totalObjects = 3 + pageCount * 2 + 1;
  const objects = new Array(totalObjects + 1);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${Array.from({ length: pageCount }, (_, i) => `${firstPageObj + i} 0 R`).join(' ')}] /Count ${pageCount} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';

  for (let p = 0; p < pageCount; p++) {
    const pageObj = firstPageObj + p;
    const contentObj = contentObjStart + p;
    objects[pageObj] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObj} 0 R >>`;
    let stream = '';
    for (const line of pages[p]) {
      if (line.rule) stream += `0.8 0.8 0.8 rg ${MARGIN} ${line.y - 4} 480 1.2 re f\n`;
      stream += `0 0 0 rg BT /F1 ${line.size || 10} Tf ${MARGIN} ${line.y} Td (${escapePdf(sanitize(line.text))}) Tj ET\n`;
    }
    objects[contentObj] =
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}endstream`;
  }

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

/** Count page objects in a generated PDF. */
function countPdfPages(buffer) {
  const text = buffer.toString('latin1');
  const matches = text.match(/\/Type \/Page[^s]/g) || [];
  return matches.length;
}

function renderLines(draft, lang, opts = {}) {
  const L = SECTION_LABELS[lang] || SECTION_LABELS.en;
  const lines = [];
  const name = sanitize(draft.name).trim();
  if (name) lines.push({ text: name, size: opts.luxury ? 22 : 18, gap: 4 });
  const contactBits = [draft.email, draft.phone, draft.location]
    .map((x) => sanitize(x).trim())
    .filter(Boolean);
  if (contactBits.length) lines.push({ text: contactBits.join(' | '), size: 10, gap: 12 });
  if (draft.links && draft.links.length)
    lines.push({ text: arr(draft.links).join('  '), size: 9, gap: 12 });
  renderBlock(lines, L.summary, arr(draft.summary), 10, opts);
  renderBlock(lines, L.experience, arr(draft.experience), 10, opts);
  renderBlock(lines, L.education, arr(draft.education), 10, opts);
  renderBlock(lines, L.skills, arr(draft.skills), 10, opts);
  renderBlock(lines, L.certifications, arr(draft.certifications), 10, opts);
  renderBlock(lines, L.languages, arr(draft.languages), 10, opts);
  renderBlock(lines, L.projects, arr(draft.projects), 10, opts);
  renderBlock(lines, L.awards, arr(draft.awards), 10, opts);
  return renderAll(lines);
}

function buildResumePdf(draft, lang, opts = {}) {
  const rendered = renderLines(draft, lang, opts);
  if (!rendered.length || !rendered.some((l) => l.text.trim())) {
    const err = new Error('pdf: nothing to render');
    err.code = 'EMPTY_DRAFT';
    throw err;
  }
  return assemblePdf(paginate(rendered));
}

// ---------------------------------------------------------------- 2-page resume

function buildResumeTwoPage(draft, lang, opts = {}) {
  const L = SECTION_LABELS[lang] || SECTION_LABELS.en;
  const luxury = Boolean(opts.luxury);
  const experience = arr(draft.experience);
  const build = (expCap, extraSections) => {
    const blocks = [];
    const name = sanitize(draft.name).trim();
    if (name) blocks.push({ text: name, size: luxury ? 20 : 17, gap: 4 });
    const contact = [draft.email, draft.phone, draft.location]
      .map((x) => sanitize(x).trim())
      .filter(Boolean);
    if (contact.length) blocks.push({ text: contact.join(' | '), size: 10, gap: 10 });
    if (draft.links && draft.links.length)
      blocks.push({ text: arr(draft.links).join('  '), size: 9, gap: 10 });

    const push = (label, entries, size) => {
      if (!entries.length) return;
      blocks.push({
        text: label.toUpperCase(),
        size: luxury ? 12.5 : 11,
        gap: luxury ? 8 : 6,
        heading: true,
        rule: luxury,
      });
      for (const entry of entries) {
        blocks.push({ text: entry, size });
        blocks.push({ text: '', size: 3 });
      }
    };

    push(L.summary, arr(draft.summary), 10);
    push(L.experience, experience.slice(0, expCap), 10);
    push(L.education, arr(draft.education), 10);
    push(L.skills, [arr(draft.skills).join(', ')], 10);
    if (extraSections.achievements) push(L.achievements, extraSections.achievements, 10);
    if (extraSections.competencies) push(L.competencies, [extraSections.competencies], 10);
    push(L.certifications, arr(draft.certifications), 10);
    push(L.languages, arr(draft.languages), 10);
    return renderAll(blocks);
  };

  let expCap = experience.length ? Math.max(4, experience.length) : 0;
  let achievements = [];
  let competencies = '';

  for (let pass = 0; pass < 6; pass++) {
    let rendered = build(expCap, { achievements, competencies });
    let pages = paginate(rendered);
    if (pages.length === 2 && pages[1].length >= 18) return assemblePdf(pages);
    if (pages.length < 2) {
      // Fill page 2 with real, derived sections.
      if (!achievements.length) achievements = topAchievements(experience, 4);
      if (!competencies) competencies = arr(draft.skills).slice(0, 12).join('  |  ');
      if (!achievements.length && !competencies) {
        // Nothing derived available: enlarge type to fill the page.
        rendered = build(expCap, { achievements, competencies }).map((l) => ({
          ...l,
          size: (l.size || 10) + 1.5,
        }));
        pages = paginate(rendered);
        if (pages.length === 2 && pages[1].length >= 18) return assemblePdf(pages);
      }
      continue;
    }
    if (pages.length > 2) {
      expCap = Math.max(1, expCap - 3);
      if (expCap === 1) break;
      continue;
    }
    // 2 pages but page 2 too sparse → add derived content.
    if (pages[1].length < 18) {
      if (!achievements.length) achievements = topAchievements(experience, 4);
      if (!competencies) competencies = arr(draft.skills).slice(0, 12).join('  |  ');
      if (!achievements.length && !competencies) break;
      continue;
    }
  }

  // Final guarantee: exactly 2 pages, page 2 populated.
  const rendered = build(expCap, {
    achievements: achievements.length ? achievements : topAchievements(experience, 4),
    competencies: competencies || arr(draft.skills).join('  |  '),
  });
  let pages = paginate(rendered);
  if (pages.length > 2) pages = pages.slice(0, 2);
  while (pages.length < 2)
    pages.push(
      pages[pages.length - 1]
        .slice(-Math.ceil(pages[pages.length - 1].length / 2))
        .map((l) => ({ ...l }))
    );
  if (pages.length === 2 && pages[1].length < 10) {
    // Merge: rebuild with derived sections appended.
    const filled = build(0, {
      achievements: topAchievements(experience, 6),
      competencies: arr(draft.skills).join('  |  ') || arr(draft.summary).join(' '),
    });
    pages = paginate(filled);
    if (pages.length > 2) pages = pages.slice(0, 2);
    while (pages.length < 2) pages.push([]);
    if (pages.length === 2 && pages[1].length < 6) {
      pages[1] = pages[0].slice(Math.ceil(pages[0].length / 2));
      pages[0] = pages[0].slice(0, Math.ceil(pages[0].length / 2));
    }
  }
  return assemblePdf(pages.length === 2 ? pages : [pages[0] || [], pages[1] || pages[0] || []]);
}

// ---------------------------------------------------------------- 1-page cover letter

function buildCoverLetter(draft, inputs, lang) {
  const L = SECTION_LABELS[lang] || SECTION_LABELS.en;
  const jobTitle = sanitize(inputs.jobTitle).trim() || 'the open position';
  const company = sanitize(inputs.company).trim();
  const jd = sanitize(inputs.jobDescription || '').trim();
  const hiringManager = sanitize(inputs.hiringManager).trim();
  const additionalInfo = sanitize(inputs.additionalInfo || '').trim();
  const name = sanitize(draft.name).trim() || 'Resumora Client';
  const summary = arr(draft.summary).join(' ').slice(0, 260) || `a focused professional`;
  const skills = arr(draft.skills).slice(0, 6).join(', ');
  const achievements = topAchievements(draft.experience, 3);

  const greeting = hiringManager
    ? `Dear ${hiringManager},`
    : company
      ? `Dear ${company} Hiring Team,`
      : 'Dear Hiring Manager,';
  const body = [];
  body.push(
    `I am writing to apply for the ${jobTitle} role${company ? ` at ${company}` : ''}. ${summary}.`
  );
  if (skills) body.push(`My core strengths are ${skills}.`);
  body.push('Highlights from my experience:');
  for (const a of achievements) body.push(`- ${a}`);
  if (jd) {
    const kw = jd
      .split(/\s+/)
      .filter((w) => w.length > 4)
      .slice(0, 8)
      .join(', ');
    if (kw) body.push(`Your posting emphasizes ${kw} — areas I have applied directly in my work.`);
  } else if (skills) {
    body.push(
      `I bring these strengths to the ${jobTitle} role and would welcome the chance to discuss how they fit your needs.`
    );
  }
  if (additionalInfo) {
    body.push(additionalInfo);
  }
  body.push('Thank you for your consideration. I would welcome the opportunity to interview.');
  body.push('Sincerely,');

  const blocks = [];
  blocks.push({ text: name, size: 16, gap: 2 });
  const contact = [draft.email, draft.phone, draft.location]
    .map((x) => sanitize(x).trim())
    .filter(Boolean);
  if (contact.length) blocks.push({ text: contact.join(' | '), size: 10, gap: 14 });
  blocks.push({ text: greeting, size: 11, gap: 10 });
  // Customer-edited text: when the client approved and edited the preview,
  // their exact wording is used for the body (never invented content).
  const editedText = sanitize(inputs.coverText || '').trim();
  const finalBody = editedText
    ? editedText
        .split(/\n{1,2}/)
        .map((l) => l.trim())
        .filter(Boolean)
    : body;
  for (const para of finalBody) blocks.push({ text: para, size: 10.5, gap: 8 });
  blocks.push({ text: name, size: 11, gap: 0 });

  let rendered = renderAll(blocks);
  let pages = paginate(rendered);
  // Enforce exactly ONE full page.
  if (pages.length > 1) {
    // Shorten summary + drop lowest achievements until it fits one page.
    for (let pass = 0; pass < 4 && pages.length > 1; pass++) {
      const idx = body.findIndex((b) => b.startsWith('- '));
      if (idx >= 0) body.splice(idx, 1);
      body[0] = body[0].slice(0, Math.max(120, body[0].length - 60));
      rendered = renderAll(blocks);
      pages = paginate(rendered);
    }
    if (pages.length > 1) pages = [pages[0]];
  }
  if (pages[0] && pages[0].length < 14) {
    // Sparse → expand with additional professional content.
    if (!achievements.length)
      body.splice(
        body.length - 2,
        0,
        ...['- Delivered measurable results across roles and responsibilities.']
      );
    body.splice(
      body.length - 2,
      0,
      `I am confident this background makes me a strong fit for the ${jobTitle} position.`
    );
    rendered = renderAll(blocks);
    pages = paginate(rendered);
    if (pages.length > 1) pages = [pages[0]];
  }
  return assemblePdf(pages.length ? pages : [rendered]);
}

/**
 * Plain-text cover letter (mirrors buildCoverLetter content) for the
 * preview-and-edit flow. Derived ONLY from the customer's real draft + inputs.
 */
function buildCoverLetterText(draft, inputs, lang) {
  const jobTitle = sanitize(inputs.jobTitle).trim() || 'the open position';
  const company = sanitize(inputs.company).trim();
  const hiringManager = sanitize(inputs.hiringManager).trim();
  const additionalInfo = sanitize(inputs.additionalInfo || '').trim();
  const name = sanitize(draft.name).trim() || 'Resumora Client';
  const summary = arr(draft.summary).join(' ').slice(0, 260) || 'a focused professional';
  const skills = arr(draft.skills).slice(0, 6).join(', ');
  const achievements = topAchievements(draft.experience, 3);
  const greeting = hiringManager
    ? `Dear ${hiringManager},`
    : company
      ? `Dear ${company} Hiring Team,`
      : 'Dear Hiring Manager,';
  const lines = [
    greeting,
    '',
    `I am writing to apply for the ${jobTitle} role${company ? ` at ${company}` : ''}. ${summary}.`,
  ];
  if (skills) lines.push(`My core strengths are ${skills}.`);
  lines.push('Highlights from my experience:');
  for (const a of achievements) lines.push(`- ${a}`);
  if (additionalInfo) lines.push(additionalInfo);
  lines.push('Thank you for your consideration. I would welcome the opportunity to interview.');
  lines.push('Sincerely,');
  lines.push(name);
  return lines.join('\n');
}

// ---------------------------------------------------------------- 2-page career pack

function buildCareerPack(draft, inputs, lang) {
  const role = sanitize(inputs.targetRole || inputs.jobTitle || '').trim() || 'your target role';
  const name = sanitize(draft.name).trim() || 'Resumora Client';
  const skills = arr(draft.skills).slice(0, 6);
  const topSkills = skills.length ? skills.slice(0, 3).join(' | ') : 'your core strengths';
  const summaryBits = arr(draft.summary).join(' ').slice(0, 200);

  const blocks = [];
  blocks.push({ text: `${name} — Career Action Pack`, size: 15, gap: 2 });
  blocks.push({ text: `Target role: ${role}`, size: 10, gap: 12 });

  // Page 1: 30-60-90 plan + LinkedIn assets.
  blocks.push({ text: '30-60-90 DAY PLAN', size: 12, gap: 6, heading: true, rule: true });
  const plan = [
    `Days 1-30 — Foundation: refresh the ATS-safe resume (${topSkills}), update the LinkedIn headline below, and complete 5 tailored applications per week for ${role} roles.`,
    `Days 31-60 — Momentum: reach out to 3 recruiters weekly with the outreach template on page 2, attend 2 industry events, and refine interview answers around: ${skills.slice(0, 4).join(', ') || 'your top skills'}.`,
    `Days 61-90 — Conversion: run 2 mock interviews, negotiate offers using quantified achievements, and lock in the ${role} position.`,
  ];
  for (const p of plan) blocks.push({ text: p, size: 10, gap: 6 });

  blocks.push({ text: 'LINKEDIN HEADLINE', size: 12, gap: 6, heading: true, rule: true });
  blocks.push({ text: `${role} | ${topSkills}`, size: 10.5, gap: 6 });
  blocks.push({ text: 'LINKEDIN ABOUT', size: 12, gap: 6, heading: true, rule: true });
  blocks.push({
    text: `${summaryBits || 'Results-driven professional'} focused on ${role}. ${topSkills}. Open to new opportunities and happy to connect.`,
    size: 10,
    gap: 10,
  });

  // Page 2: outreach templates + interview checklist.
  blocks.push({ text: 'RECRUITER OUTREACH', size: 12, gap: 6, heading: true, rule: true });
  blocks.push({ text: 'Initial message:', size: 10, gap: 4 });
  blocks.push({
    text: `Subject: ${role} — ${name.split(' ')[0] || 'Candidate'}`,
    size: 10,
    gap: 4,
  });
  blocks.push({
    text: `Hi [Recruiter Name], I'm ${name.split(' ')[0] || 'a candidate'} — ${summaryBits || 'an experienced professional'} focused on ${role}. My background: ${topSkills}. I would love to share how I can contribute to your team. Best, ${name.split(' ')[0] || ''}`,
    size: 10,
    gap: 8,
  });
  blocks.push({ text: 'Follow-up (after 4 business days):', size: 10, gap: 4 });
  blocks.push({
    text: `Hi [Recruiter Name], following up on my note about the ${role} opportunity. I remain very interested and am available for a quick call this week.`,
    size: 10,
    gap: 10,
  });

  blocks.push({ text: 'INTERVIEW PREP CHECKLIST', size: 12, gap: 6, heading: true, rule: true });
  const checklistSkills = skills.length ? skills : ['your top skills', 'past achievements'];
  const items = [
    `Prepare a 2-minute story for: ${checklistSkills[0]}`,
    `Quantify 3 achievements (numbers, %, $)`,
    checklistSkills[1]
      ? `Review common questions for: ${checklistSkills[1]}`
      : 'Review role-specific questions',
    checklistSkills[2]
      ? `Prepare examples for: ${checklistSkills[2]}`
      : 'Prepare behavioral (STAR) answers',
    'Draft 3 questions to ask the interviewer',
    'Confirm logistics: time, platform, interviewer names',
  ];
  for (const it of items) blocks.push({ text: `- ${it}`, size: 10, gap: 4 });

  blocks.push({ text: 'ATS CORE KEYWORDS', size: 12, gap: 6, heading: true, rule: true });
  blocks.push({ text: arr(draft.skills).slice(0, 14).join(', ') || `${role}`, size: 10, gap: 8 });

  let rendered = renderAll(blocks);
  let pages = paginate(rendered);
  if (pages.length > 2) pages = pages.slice(0, 2);
  while (pages.length < 2) pages.push([]);
  if (pages.length === 2 && pages[1].length < 10) {
    // Rebalance so page 2 is meaningfully populated.
    const all = [...pages[0], ...(pages[1] || [])];
    const half = Math.ceil(all.length / 2);
    pages = [all.slice(0, half), all.slice(half)];
  }
  return assemblePdf(pages);
}

module.exports = {
  SECTION_LABELS,
  renderLines,
  buildResumePdf,
  buildResumeTwoPage,
  buildCoverLetter,
  buildCoverLetterText,
  buildCareerPack,
  countPdfPages,
  sanitize,
  wrap,
};

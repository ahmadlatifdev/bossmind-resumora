'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ZipArchive } = require('archiver');
const { PassThrough } = require('stream');
const intake = require('../lib/resumeIntake');

// ---------------------------------------------------------------- fixtures

/** Build a valid minimal PDF with or without a text layer. */
function makePdf(text) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '',
  ];
  const stream = text ? 'BT /F1 12 Tf 72 720 Td (' + text + ') Tj ET\n' : '';
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  for (let i = 0; i < 5; i++) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\n`;
    if (i === 4)
      pdf += `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}endstream\n`;
    pdf += 'endobj\n';
  }
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += 'xref\n0 6\n0000000000 65535 f \n';
  for (const off of offsets) pdf += String(off).padStart(10, '0') + ' 00000 n \n';
  pdf += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

/** Build a DOCX zip with paragraphs, a table, a text box, header and footer. */
function makeDocx(parts) {
  return new Promise((resolve, reject) => {
    const out = new PassThrough();
    const chunks = [];
    out.on('data', (c) => chunks.push(c));
    out.on('end', () => resolve(Buffer.concat(chunks)));
    out.on('error', reject);
    const archive = new ZipArchive({ zlib: { level: 6 } });
    archive.on('error', reject);
    archive.pipe(out);
    for (const [name, content] of Object.entries(parts)) archive.append(content, { name });
    archive.finalize();
  });
}

const DOCX_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>
<w:p><w:r><w:t>John Doe</w:t></w:r></w:p>
<w:p><w:r><w:t>john@example.com | +1 555 123 4567</w:t></w:r></w:p>
<w:p><w:r><w:t>Summary</w:t></w:r></w:p>
<w:p><w:r><w:t>Senior engineer with 10 years of shipping.</w:t></w:r></w:p>
<w:p><w:r><w:t>Experience</w:t></w:r></w:p>
<w:p><w:r><w:t>2020 - Present  Acme Corp</w:t></w:r></w:p>
<w:p><w:r><w:t>- Built the ATS pipeline used by 40k users</w:t></w:r></w:p>
<w:p><w:r><w:t>Skills</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Node.js</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>React</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:r><w:txbxContent><w:p><w:r><w:t>Hidden Box Text</w:t></w:r></w:p></w:txbxContent></w:r></w:p>
</w:body>
</w:document>`;

const HEADER_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Header Contact Line</w:t></w:r></w:p></w:hdr>`;

const FOOTER_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Footer Line</w:t></w:r></w:p></w:ftr>`;

function docxFixture() {
  return makeDocx({
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
    'word/document.xml': DOCX_XML,
    'word/header1.xml': HEADER_XML,
    'word/footer1.xml': FOOTER_XML,
  });
}

const EN_RESUME = [
  'Jane Smith',
  'jane@example.com | +44 20 7946 0958 | London, UK | https://linkedin.com/in/jane',
  'Summary',
  'Product manager with 8 years of experience shipping B2B software.',
  'Work Experience',
  '2019 - Present  Globex Inc',
  '- Led a team of 6 PMs to launch the flagship dashboard',
  '- Grew revenue 40% year over year',
  '2016 - 2019  Initech',
  '- Shipped the mobile app used by 1M users',
  'Education',
  '2012 - 2016  University of London, BSc Computer Science',
  'Skills',
  'Roadmapping, SQL, Figma, Agile',
  'Languages',
  'English (native), French (fluent)',
].join('\n');

const FR_RESUME = [
  'Marie Dupont',
  'marie@exemple.fr | +33 6 12 34 56 78',
  'Profil',
  'Développeuse full-stack avec 5 ans d\u2019expérience.',
  'Expérience professionnelle',
  '2021 - Présent  Société Alpha',
  '- Conçu la plateforme utilisée par 10 000 clients',
  'Formation',
  '2016 - 2021  École Polytechnique, Diplôme d\u2019ingénieur',
  'Compétences',
  'JavaScript, React, Python',
].join('\n');

const ES_RESUME = [
  'Carlos Ruiz',
  'carlos@ejemplo.es | +34 612 345 678',
  'Perfil',
  'Ingeniero de datos con 6 años de experiencia.',
  'Experiencia laboral',
  '2020 - Actualidad  Empresa Beta',
  '- Construyó el lago de datos corporativo',
  'Educación',
  '2014 - 2019  Universidad de Madrid, Grado en Informática',
  'Habilidades',
  'Python, SQL, Spark',
].join('\n');

const FREIGHT_DOC = [
  'STANDARD OPERATING PROCEDURE — FREIGHT CONSOLIDATION',
  'This document defines the process for consolidating ocean freight shipments.',
  '1. Receive booking request from the shipper and verify the incoterm.',
  '2. Confirm container availability with the carrier for the requested vessel.',
  '3. Consolidate LCL cargo by destination port and sail date.',
  '4. Issue the bill of lading after the container is gated in.',
  '5. Track the vessel and notify the consignee of the estimated arrival.',
  'Revision history: v1 approved 2019, v2 approved 2021.',
].join('\n');

// ---------------------------------------------------------------- Stage 1: validation

test('validateUpload rejects empty, oversized, corrupt and encrypted files', () => {
  const empty = intake.validateUpload(Buffer.alloc(10), 'application/pdf', 'a.pdf');
  assert.equal(empty.ok, false);
  assert.equal(empty.code, 'CORRUPT_OR_EMPTY');

  const big = intake.validateUpload(
    Buffer.alloc(intake.MAX_BYTES + 1, 0x61),
    'text/plain',
    'a.txt'
  );
  assert.equal(big.ok, false);
  assert.equal(big.code, 'FILE_TOO_LARGE');

  const badPdf = intake.validateUpload(
    Buffer.from('this is not a pdf'),
    'application/pdf',
    'a.pdf'
  );
  assert.equal(badPdf.ok, false);
  assert.equal(badPdf.code, 'CORRUPT_OR_EMPTY');

  const encrypted = intake.validateUpload(
    Buffer.from('%PDF-1.7\n' + '%'.repeat(120) + '\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj'),
    'application/pdf',
    'a.pdf'
  );
  assert.equal(encrypted.ok, false);
  assert.equal(encrypted.code, 'ENCRYPTED_PDF');

  const okPdf = intake.validateUpload(makePdf('x'), 'application/pdf', 'a.pdf');
  assert.equal(okPdf.ok, true);
  assert.equal(okPdf.kind, 'pdf');

  const binaryTxt = intake.validateUpload(
    Buffer.from([0x00, 0x01, 0x02, 0xff].concat(Buffer.alloc(64, 0x41))),
    'text/plain',
    'a.txt'
  );
  assert.equal(binaryTxt.ok, false);
  assert.equal(binaryTxt.code, 'CORRUPT_OR_EMPTY');
});

// ---------------------------------------------------------------- Stage 2: extraction

test('DOCX extraction includes paragraphs, tables, text boxes, headers and footers', async () => {
  const buffer = await docxFixture();
  const text = intake.extractDocxText(buffer);
  for (const needle of [
    'John Doe',
    'john@example.com',
    'Senior engineer with 10 years of shipping.',
    'Built the ATS pipeline used by 40k users',
    'Node.js', // table cell
    'React', // table cell
    'Hidden Box Text', // text box
    'Header Contact Line', // header
    'Footer Line', // footer
  ]) {
    assert.ok(text.includes(needle), `missing: ${needle} in:\n${text}`);
  }
});

test('PDF with text layer extracts text; scanned PDF is flagged OCR-needed', async () => {
  const textPdf = await intake.extractByKind('pdf', makePdf('Hello World 2026'));
  assert.equal(textPdf.scanned, false);
  assert.ok(textPdf.text.includes('Hello World 2026'));

  const scanned = await intake.extractByKind('pdf', makePdf(''));
  assert.equal(scanned.scanned, true);
  assert.equal(scanned.text, '');
});

test('encrypted PDF surfaces ENCRYPTED_PDF instead of an empty draft', async () => {
  const buf = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj');
  await assert.rejects(
    () => intake.extractByKind('pdf', buf),
    (err) => err && err.code === 'ENCRYPTED_PDF'
  );
});

test('TXT extraction normalizes line endings', () => {
  const text = intake.extractText(Buffer.from('line one\r\nline two\r\n'));
  assert.equal(text, 'line one\nline two');
});

// ---------------------------------------------------------------- Stage 3: review

test('realistic EN resume scores high confidence with all core sections found', () => {
  const review = intake.scoreResume(EN_RESUME);
  assert.equal(review.confidence, 'high');
  assert.equal(review.contact, true);
  assert.deepEqual(review.found.sort(), ['education', 'experience', 'skills', 'summary']);
  assert.deepEqual(review.missing, []);
});

test('non-resume freight document scores low confidence with missing sections', () => {
  const review = intake.scoreResume(FREIGHT_DOC);
  assert.equal(review.contact, false);
  assert.equal(review.confidence, 'low');
  assert.ok(review.missing.includes('experience'));
  assert.ok(review.missing.includes('education'));
  assert.ok(review.missing.includes('skills'));
});

// ---------------------------------------------------------------- Stage 4: canonical sections

test('EN/FR/ES headings map to canonical sections', () => {
  const en = intake.detectSections(EN_RESUME);
  assert.ok(en.sections.experience);
  assert.ok(en.sections.education);
  assert.ok(en.sections.skills);
  assert.ok(en.sections.summary);

  const fr = intake.detectSections(FR_RESUME);
  assert.equal(fr.lang, 'fr');
  assert.ok(fr.sections.experience.includes('Société Alpha'));
  assert.ok(fr.sections.education.includes('École Polytechnique'));
  assert.ok(fr.sections.skills.includes('JavaScript'));

  const es = intake.detectSections(ES_RESUME);
  assert.equal(es.lang, 'es');
  assert.ok(es.sections.experience.includes('Empresa Beta'));
  assert.ok(es.sections.education.includes('Universidad de Madrid'));
  assert.ok(es.sections.skills.includes('Spark'));
});

test('canonical parsing preserves contact, bullets, dates and splits skills', () => {
  const parsed = intake.parseCanonical(EN_RESUME);
  assert.equal(parsed.name, 'Jane Smith');
  assert.equal(parsed.email, 'jane@example.com');
  assert.ok(parsed.phone.includes('7946 0958'));
  assert.ok(parsed.links.includes('https://linkedin.com/in/jane'));
  assert.equal(parsed.experience.length, 2);
  assert.ok(parsed.experience[0].includes('2019 - Present'));
  assert.ok(parsed.experience[0].includes('Led a team of 6 PMs'));
  assert.ok(parsed.experience[1].includes('2016 - 2019'));
  assert.ok(parsed.education[0].includes('2012 - 2016'));
  assert.ok(parsed.education[0].includes('University of London'));
  assert.deepEqual(parsed.skills, ['Roadmapping', 'SQL', 'Figma', 'Agile']);
  assert.deepEqual(parsed.languages, ['English (native)', 'French (fluent)']);
});

// ---------------------------------------------------------------- Stage 5: quality gates

test('zero-blank guarantee: AI-empty section falls back to deterministic content', () => {
  const deterministic = intake.parseCanonical(EN_RESUME);
  const ai = {
    name: '',
    email: '',
    phone: '',
    summary: 'AI summary text',
    experience: [],
    education: [],
    skills: [],
  };
  const final = intake.assembleFinal(ai, deterministic, EN_RESUME);
  assert.equal(final.parsed.summary, 'AI summary text');
  assert.equal(final.parsed.experience.length, 2, 'experience restored from file');
  assert.equal(final.parsed.skills.length, 4, 'skills restored from file');
  assert.ok(!final.missing.includes('summary'));
  assert.ok(!final.missing.includes('experience'));
  assert.ok(!final.missing.includes('education'));
  assert.ok(!final.missing.includes('skills'));
  assert.deepEqual(final.missing.sort(), ['awards', 'certifications', 'projects']);
  assert.ok(final.warnings.some((w) => w.includes('experience')));
});

test('sections genuinely absent from the source are marked missing, never silently blank', () => {
  const src = [
    'Bob',
    'bob@example.com',
    'Experience',
    '2020 - Present  X Corp',
    '- Did things',
  ].join('\n');
  const deterministic = intake.parseCanonical(src);
  const final = intake.assembleFinal({}, deterministic, src);
  assert.ok(final.missing.includes('education'));
  assert.ok(final.missing.includes('skills'));
  assert.equal(final.parsed.experience.length, 1);
});

test('placeholder text and invented facts are flagged', () => {
  const deterministic = intake.parseCanonical(EN_RESUME);
  const ai = {
    summary: 'Lorem ipsum dolor sit amet',
    experience: ['1999 - 2001  Fake Co', '2019 - Present  Globex Inc'],
  };
  const final = intake.assembleFinal(ai, deterministic, EN_RESUME);
  assert.ok(final.flags.includes('placeholder_text_detected'));
  assert.ok(final.flags.some((f) => f.includes('invented_year_1999')));
});

test('suspicious duplicated sections are flagged', () => {
  const final = intake.assembleFinal(
    { summary: 'same text', experience: ['same text', 'same text'] },
    intake.parseCanonical(EN_RESUME),
    EN_RESUME
  );
  assert.ok(final.flags.includes('summary_duplicates_experience'));
  assert.ok(final.flags.includes('duplicated_experience_entries'));
});

// ---------------------------------------------------------------- AI prompt tiers

test('buildPrompt encodes plan tiers, language and never-invent rules', () => {
  const basic = intake.buildPrompt(EN_RESUME, 'basic', 'en');
  assert.ok(basic.includes('Tier BASIC'));
  assert.ok(basic.includes('never invent'));

  const business = intake.buildPrompt(EN_RESUME, 'professional', 'fr');
  assert.ok(business.includes('Tier BUSINESS'));
  assert.ok(business.includes('PRESERVE the source language'));

  const noEducation = intake.buildPrompt(FREIGHT_DOC, 'basic', 'en');
  assert.ok(noEducation.includes('return them EMPTY, never invent them'));
});

test('edit allowance limits remain Basic 1 / Pro 2 / Business 3 (regression guard)', () => {
  const { evaluateEditAllowance } = require('../lib/editAllowance');
  assert.equal(evaluateEditAllowance('basic', 1).allowed, false);
  assert.equal(evaluateEditAllowance('balanced', 2).allowed, false);
  assert.equal(evaluateEditAllowance('professional', 3).allowed, false);
  assert.equal(evaluateEditAllowance('professional', 2).allowed, true);
});

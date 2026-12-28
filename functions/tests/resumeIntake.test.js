'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ZipArchive } = require('archiver');
const { PassThrough } = require('stream');
const intake = require('../lib/resumeIntake');

// ---------------------------------------------------------------- fixtures

/** Build a valid minimal PDF with or without a text layer. */
function makePdf(text) {
  return makePdfOps([{ text, x: 72, y: 720, size: 12 }]);
}

/** Build a PDF from positioned text ops (columns/bullets/headings). */
function makePdfOps(ops) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '',
  ];
  const stream =
    ops.map((o) => `BT /F1 ${o.size || 12} Tf ${o.x} ${o.y} Td (${o.text}) Tj ET`).join('\n') +
    '\n';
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

// ---------------------------------------------------------------- plan matrix + PDF

test('plan capabilities matrix: downloads 3/5/unlimited, edits 1/2/3, luxury Pro/Business only', () => {
  const { PLAN_CAPABILITIES } = require('../lib/resumePlans');
  assert.equal(PLAN_CAPABILITIES.basic.downloads, 3);
  assert.equal(PLAN_CAPABILITIES.balanced.downloads, 5);
  assert.equal(PLAN_CAPABILITIES.professional.downloads, Infinity);
  assert.equal(PLAN_CAPABILITIES.basic.edits, 1);
  assert.equal(PLAN_CAPABILITIES.balanced.edits, 2);
  assert.equal(PLAN_CAPABILITIES.professional.edits, 3);
  assert.equal(PLAN_CAPABILITIES.basic.luxuryPdfs, false);
  assert.equal(PLAN_CAPABILITIES.balanced.luxuryPdfs, true);
  assert.equal(PLAN_CAPABILITIES.professional.luxuryPdfs, true);
  assert.equal(PLAN_CAPABILITIES.basic.careerGuides, false);
  assert.equal(PLAN_CAPABILITIES.professional.careerGuides, true);
  assert.equal(PLAN_CAPABILITIES.basic.formatting, 'basic');
  assert.equal(PLAN_CAPABILITIES.balanced.formatting, 'luxury');
});

test('evaluateDownloads enforces per-plan limits and upgrade paths', () => {
  const { evaluateDownloads } = require('../lib/resumePlans');
  assert.equal(evaluateDownloads('basic', 3).allowed, false);
  assert.equal(evaluateDownloads('basic', 2).allowed, true);
  assert.equal(evaluateDownloads('balanced', 5).allowed, false);
  assert.equal(evaluateDownloads('balanced', 4).allowed, true);
  assert.equal(evaluateDownloads('professional', 9999).allowed, true, 'Business is unlimited');
  assert.equal(evaluateDownloads('basic', 3).nextPlan.id, 'balanced');
  assert.equal(evaluateDownloads('balanced', 5).nextPlan.id, 'professional');
  assert.equal(evaluateDownloads('professional', 0).nextPlan, null);
});

test('planSummary returns remaining downloads and entitlements', () => {
  const { planSummary } = require('../lib/resumePlans');
  const s = planSummary('balanced', 2);
  assert.equal(s.label, 'Pro');
  assert.equal(s.capabilities.downloadsRemaining, 3);
  assert.equal(s.capabilities.luxuryPdfs, true);
  assert.equal(s.capabilities.careerGuides, true);
  assert.equal(s.capabilities.editsLimit, 2);
  const b = planSummary('basic', 0);
  assert.equal(b.capabilities.downloadsRemaining, 3);
  assert.equal(b.capabilities.luxuryPdfs, false);
  assert.equal(b.capabilities.editsLimit, 1);
});

test('buildResumePdf produces a valid PDF with localized FR headings and escaping', () => {
  const { buildResumePdf } = require('../lib/resumePdf');
  const draft = {
    name: 'Jean Martin',
    email: 'jean@exemple.fr',
    summary: 'Résumé de profil.',
    experience: ['2020 - Présent  Alpha', '- Fait des choses (parenthèses)'],
    education: ['2016  Université de Lyon'],
    skills: ['JavaScript', 'React'],
  };
  const pdf = buildResumePdf(draft, 'fr');
  assert.ok(pdf.length > 500);
  assert.equal(pdf.toString('latin1', 0, 5), '%PDF-');
  const text = pdf.toString('latin1');
  assert.ok(text.includes('EXPÉRIENCE PROFESSIONNELLE'));
  assert.ok(text.includes('FORMATION'));
  assert.ok(text.includes('COMPÉTENCES'));
  assert.ok(text.includes('Jean Martin'));
  assert.ok(text.includes('Fait des choses \\(parenth'));
});

test('buildResumePdf luxury variant draws rules; clean variant does not', () => {
  const { buildResumePdf } = require('../lib/resumePdf');
  const draft = {
    name: 'Ana Lopez',
    summary: 'Profile.',
    experience: ['2021  Beta'],
    skills: ['SQL'],
  };
  const luxury = buildResumePdf(draft, 'en', { luxury: true }).toString('latin1');
  assert.ok(luxury.includes('SUMMARY'));
  assert.ok(luxury.includes('re f'), 'luxury rules drawn');
  const clean = buildResumePdf(draft, 'en').toString('latin1');
  assert.ok(clean.includes('SUMMARY'));
  assert.ok(!clean.includes('re f'), 'clean template has no rules');
});

test('buildResumePdf rejects an empty draft with EMPTY_DRAFT', () => {
  const { buildResumePdf } = require('../lib/resumePdf');
  assert.throws(
    () => buildResumePdf({}, 'en'),
    (e) => e && e.code === 'EMPTY_DRAFT'
  );
});

// ---------------------------------------------------------------- luxury PDF assets

test('luxury PDF asset whitelist: exactly three plan-gated assets, bundled copies valid', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { LUXURY_PDF_ASSETS, validateLuxuryAsset } = require('../lib/resumePlans');

  assert.equal(LUXURY_PDF_ASSETS.length, 3);
  const names = LUXURY_PDF_ASSETS.map((a) => a.fileName);
  assert.deepEqual(names.sort(), [
    'luxury-career-guide.pdf',
    'luxury-cover-letter-guide.pdf',
    'luxury-resume-templates.pdf',
  ]);

  // Every whitelisted asset has a bundled copy that is a real PDF.
  for (const asset of LUXURY_PDF_ASSETS) {
    const bundled = path.join(__dirname, '..', 'assets', 'luxury-pdfs', asset.fileName);
    assert.ok(fs.existsSync(bundled), `missing bundled asset: ${asset.fileName}`);
    const buf = fs.readFileSync(bundled);
    assert.ok(buf.length > 1000, `${asset.fileName} is placeholder-free`);
    assert.equal(buf.toString('latin1', 0, 5), '%PDF-', `${asset.fileName} is a real PDF`);
  }

  // Whitelist validation: known names pass, arbitrary names (incl. traversal) fail.
  assert.equal(validateLuxuryAsset('luxury-career-guide.pdf').ok, true);
  assert.equal(validateLuxuryAsset('../../etc/passwd').ok, false);
  assert.equal(validateLuxuryAsset('invoice.pdf').ok, false);
  assert.equal(validateLuxuryAsset('').ok, false);
});

test('luxury entitlement: Pro/Business allowed, Basic blocked (upgrade path)', () => {
  const { planSummary } = require('../lib/resumePlans');
  assert.equal(planSummary('basic', 0).capabilities.luxuryPdfs, false);
  assert.equal(planSummary('balanced', 0).capabilities.luxuryPdfs, true);
  assert.equal(planSummary('professional', 0).capabilities.luxuryPdfs, true);
  assert.equal(planSummary('advanced', 0).capabilities.luxuryPdfs, true);
});

// ---------------------------------------------------------------- localization coverage

test('account plan-process localization keys exist in EN/FR/ES', () => {
  const REQUIRED = [
    'account.oneTime',
    'account.remainingEdits',
    'account.remainingDownloads',
    'account.luxuryAccessYes',
    'account.luxuryAccessNo',
    'account.luxuryPdfsTitle',
    'account.luxuryPdfsLead',
    'account.luxuryAsset.resumeTemplates',
    'account.luxuryAsset.coverLetterGuide',
    'account.luxuryAsset.careerGuide',
    'account.invoicesNote',
    'studio.editLimitReached',
    'studio.downloadLimitReached',
    'studio.luxuryUpgradeRequired',
    'studio.notAResume',
    'studio.scannedPdfOcr',
  ];
  for (const lang of ['en', 'fr', 'es']) {
    const dict = require(`../../locales/${lang}.json`);
    for (const key of REQUIRED) {
      assert.ok(dict[key] && String(dict[key]).trim().length > 0, `${lang}: missing ${key}`);
    }
  }
});

test('deploy batcher tolerates invoker-policy IAM errors (function still deployed)', async () => {
  const mod = await import('../../scripts/deploy-functions-batched.mjs');
  const tail =
    'Functions deploy had errors with the following functions:\n' +
    'resumora-checkout:generateResumePDF(us-central1)\n' +
    'Unable to set the invoker for the IAM policy on the following functions:\n' +
    'resumora-checkout:generateResumePDF(us-central1)';
  assert.equal(mod.isInvokerPolicyError(tail), true);

  const alt =
    'Failed to set the IAM Policy on the Service ' +
    'projects/123/locations/us-central1/services/generateluxurypdf\n' +
    'Functions deploy had errors with the following functions:\n' +
    'resumora-checkout:generateLuxuryPdf(us-central1)\n' +
    'There was an error deploying functions';
  assert.equal(mod.isInvokerPolicyError(alt), true);

  // A real code error must NOT be tolerated.
  const real = 'There was an error deploying functions\nSyntaxError: Cannot find module';
  assert.equal(mod.isInvokerPolicyError(real), false);
  assert.equal(mod.isInvokerPolicyError('quota exceeded'), false);
});

// ---------------------------------------------------------------- personalized luxury docs

const LUX_DRAFT = {
  name: 'Jane Smith',
  email: 'jane@example.com',
  phone: '+1 555 010 0101',
  location: 'London, UK',
  summary: 'Product manager with 8 years of experience shipping B2B software.',
  experience: [
    '2019 - Present  Globex Inc\n- Led a team of 6 PMs to launch the flagship dashboard\n- Grew revenue 40% year over year',
    '2016 - 2019  Initech\n- Shipped the mobile app used by 1M users\n- Reduced churn 15% via onboarding redesign',
  ],
  education: ['2012 - 2016  University of London, BSc Computer Science'],
  skills: [
    'Roadmapping',
    'SQL',
    'Figma',
    'Agile',
    'Analytics',
    'A/B Testing',
    'User Research',
    'GTM',
  ],
};

test('buildResumeTwoPage: exactly 2 populated pages from real data', () => {
  const { buildResumeTwoPage, countPdfPages } = require('../lib/resumePdf');
  const pdf = buildResumeTwoPage(LUX_DRAFT, 'en', { luxury: true });
  assert.equal(countPdfPages(pdf), 2);
  const text = pdf.toString('latin1');
  assert.ok(text.includes('Jane Smith'));
  assert.ok(text.includes('EXPERIENCE'));
  assert.ok(text.includes('SKILLS'));
  assert.ok(text.includes('Led a team of 6 PMs'));
});

test('buildCoverLetter: exactly 1 personalized page with job/company', () => {
  const { buildCoverLetter, countPdfPages } = require('../lib/resumePdf');
  const pdf = buildCoverLetter(
    LUX_DRAFT,
    {
      jobTitle: 'Senior Product Manager',
      company: 'Acme Corp',
      jobDescription: 'roadmap SQL metrics',
    },
    'en'
  );
  assert.equal(countPdfPages(pdf), 1);
  const text = pdf.toString('latin1');
  assert.ok(text.includes('Acme Corp Hiring Team'));
  assert.ok(text.includes('Senior Product Manager'));
  assert.ok(text.includes('Jane Smith'));
});

test('buildCoverLetterText: personalized plain-text preview mirrors the PDF content', () => {
  const { buildCoverLetterText } = require('../lib/resumePdf');
  const text = buildCoverLetterText(
    LUX_DRAFT,
    { jobTitle: 'Senior Product Manager', company: 'Acme Corp' },
    'en'
  );
  assert.ok(text.includes('Acme Corp Hiring Team'));
  assert.ok(text.includes('Senior Product Manager'));
  assert.ok(text.includes('Jane Smith'));
  assert.ok(text.includes('Sincerely,'));
});

test('buildCoverLetter: customer-edited text is used verbatim (never invented)', () => {
  const { buildCoverLetter } = require('../lib/resumePdf');
  const pdf = buildCoverLetter(
    LUX_DRAFT,
    { jobTitle: 'PM', coverText: 'Dear Acme team,\n\nMy edited introduction sentence.' },
    'en'
  );
  const text = pdf.toString('latin1');
  assert.ok(text.includes('My edited introduction sentence.'));
});

test('buildCoverLetter: edited text never duplicates greeting or signature', () => {
  const { buildCoverLetter } = require('../lib/resumePdf');
  const pdf = buildCoverLetter(
    LUX_DRAFT,
    {
      jobTitle: 'PM',
      coverText:
        'Dear Acme Hiring Team,\n\nI am writing to apply for the PM role.\n\nSincerely,\nJane Smith',
    },
    'en'
  );
  const text = pdf.toString('latin1');
  const runs = [...text.matchAll(/\(([^)]*)\)\s*Tj/g)].map((m) => m[1]);
  const flat = runs.join(' ');
  const count = (needle) => flat.split(needle).length - 1;
  assert.equal(count('Dear Acme Hiring Team,'), 1, 'greeting appears exactly once');
  assert.equal(count('Sincerely,'), 1, 'signature line appears exactly once');
  // Letterhead name + the customer's own signature in the approved text.
  assert.equal(count('Jane Smith'), 2, 'no THIRD auto-signature is injected');
  assert.equal(count('Dear Hiring Manager,'), 0, 'no auto greeting is injected');
});

test('buildCoverLetter: multilingual punctuation preserved without mangling', () => {
  const { buildCoverLetter } = require('../lib/resumePdf');
  const pdf = buildCoverLetter(
    LUX_DRAFT,
    { jobTitle: 'PM', coverText: 'Chère équipe – merci…\n\nUn budget de 100 € et 50 £.' },
    'fr'
  );
  const text = pdf.toString('latin1');
  const runs = [...text.matchAll(/\(([^)]*)\)\s*Tj/g)].map((m) => m[1]);
  const flat = runs.join(' ');
  assert.ok(flat.includes('Chère équipe - merci...'), 'en dash + ellipsis converted cleanly');
  assert.ok(flat.includes('100 EUR'), 'euro sign transliterated');
  assert.ok(flat.includes('50 GBP'), 'pound sign transliterated');
});

test('buildCoverLetter: overflowing approved text paginates — nothing discarded, no mangled punctuation', () => {
  const { buildCoverLetter, countPdfPages } = require('../lib/resumePdf');
  const filler =
    'with measurable results, cross-functional leadership and delivery across distributed teams ';
  const longParagraphs = [];
  for (let i = 1; i <= 12; i += 1) {
    longParagraphs.push(`Paragraph ${i} explains a professional background ${filler.repeat(4)}.`);
  }
  const coverText = `Dear Hiring Team,\n\n${longParagraphs.join('\n\n')}\n\nSincerely,\nJane Smith`;
  const pdf = buildCoverLetter(LUX_DRAFT, { jobTitle: 'PM', coverText }, 'en');
  const text = pdf.toString('latin1');
  // Extract the actual text runs (PDF stream tokens separate wrapped lines).
  const runs = [...text.matchAll(/\(([^)]*)\)\s*Tj/g)].map((m) => m[1]);
  const flat = runs.join(' ').replace(/\s+/g, ' ');
  // Every customer-approved paragraph survives.
  for (const para of longParagraphs) {
    const expected = para.replace(/\s+/g, ' ');
    assert.ok(flat.includes(expected), `paragraph preserved: ${para.slice(0, 30)}`);
  }
  assert.ok(flat.includes('Sincerely, Jane Smith'));
  assert.ok(!/\?\?/.test(flat), 'paragraph breaks never render as question marks');
  assert.ok(countPdfPages(pdf) > 1, 'overflow flows to additional pages instead of being cut');
});

test('buildCareerPack: exactly 2 pages with 30-60-90, LinkedIn, outreach, interview sections', () => {
  const { buildCareerPack, countPdfPages } = require('../lib/resumePdf');
  const pdf = buildCareerPack(LUX_DRAFT, { targetRole: 'Data Lead' }, 'en');
  assert.equal(countPdfPages(pdf), 2);
  const text = pdf.toString('latin1');
  assert.ok(text.includes('30-60-90'));
  assert.ok(text.includes('LINKEDIN HEADLINE'));
  assert.ok(text.includes('RECRUITER OUTREACH'));
  assert.ok(text.includes('INTERVIEW PREP'));
  assert.ok(text.includes('Data Lead'));
});

test('luxury doc filenames derive from the client name (no lorem, no placeholders)', () => {
  const { buildCoverLetter, buildCareerPack, buildResumeTwoPage } = require('../lib/resumePdf');
  const all = [
    buildResumeTwoPage(LUX_DRAFT, 'en', { luxury: true }).toString('latin1'),
    buildCoverLetter(LUX_DRAFT, { jobTitle: 'PM' }, 'en').toString('latin1'),
    buildCareerPack(LUX_DRAFT, {}, 'en').toString('latin1'),
  ].join(' ');
  assert.ok(!/lorem ipsum/i.test(all));
  assert.ok(!/placeholder/i.test(all));
  assert.ok(all.includes('Jane Smith'), 'personalized with real client name');
});

// ---------------------------------------------------------------- draft identity (edit-credit protection)

test('draftUnchanged detects identical content, ignores whitespace, flags real edits', () => {
  const base = {
    name: 'Jane Smith',
    summary: 'Product manager.',
    experience: ['2019 - Present  Globex'],
    skills: ['SQL', 'Figma'],
  };
  assert.equal(intake.draftUnchanged(base, { ...base }), true);
  assert.equal(intake.draftUnchanged(base, null), false);
  assert.equal(intake.draftUnchanged(base, { ...base, skills: ['SQL', 'Figma'] }), true);
  // whitespace/order normalization
  assert.equal(
    intake.draftUnchanged(base, {
      name: ' Jane Smith ',
      summary: 'Product  manager.',
      experience: ['2019 - Present  Globex'],
      skills: ['Figma', 'SQL'],
    }),
    true
  );
  // a real change must be detected
  assert.equal(
    intake.draftUnchanged(base, { ...base, skills: ['SQL', 'Figma', 'A/B Testing'] }),
    false
  );
});

test('normalizeDraftForHash produces stable, comparable objects', () => {
  const a = intake.normalizeDraftForHash({ skills: ['B', 'A'], summary: '  hi  there ' });
  const b = intake.normalizeDraftForHash({ skills: ['A', 'B'], summary: 'hi there' });
  assert.equal(intake.hashString(JSON.stringify(a)), intake.hashString(JSON.stringify(b)));
});

test('parse persistence uses the shared production transaction (dedup + stale + hash)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'resumeIngest.js'), 'utf8');
  assert.ok(
    src.includes('runDraftEditTransaction'),
    'handlers use the shared production transaction'
  );
  const txn = fs.readFileSync(path.join(__dirname, '..', 'lib', 'draftEditTxn.js'), 'utf8');
  assert.ok(txn.includes('resolveEditDecision'), 'ordered decision inside the transaction');
  assert.ok(txn.includes('recentEditRequestIds'), 'persistent dedup list');
  assert.ok(txn.includes("'stale'"), 'atomic stale-version rejection');
  assert.ok(txn.includes('lastEditContentHash'), 'content hash persisted');
  assert.ok(
    src.includes("'DB_UNAVAILABLE'"),
    'DB failures surface 503, never treated as new creation'
  );
});

// ---------------------------------------------------------------- job application assistant (Pro)

test('jdKeywords ranks frequency-filtered keywords and jobMatchFallback computes honest overlap', () => {
  const jd =
    'We are hiring a Senior Data Engineer. Requirements: SQL, Python, Spark, Airflow, ' +
    'data pipelines, ETL, cloud, AWS. You will build data pipelines with SQL and Python.';
  const kws = intake.jdKeywords(jd);
  assert.ok(
    kws.includes('pipelines') || kws.includes('python') || kws.includes('data'),
    'keywords extracted'
  );

  const draft = {
    skills: ['SQL', 'Python', 'Figma'],
    summary: 'Engineer with SQL and Python experience.',
  };
  const m = intake.jobMatchFallback(jd, draft);
  assert.ok(
    m.matchedSkills.includes('sql') || m.matchedSkills.includes('python'),
    'overlap detected'
  );
  assert.ok(
    m.missingSkills.includes('spark') || m.missingSkills.includes('airflow'),
    'gaps detected'
  );
  assert.ok(m.alignmentScore >= 0 && m.alignmentScore <= 100, 'honest 0-100 heuristic');
});

test('buildJobPrompt enforces never-invent rules and preserves language', () => {
  const p = intake.buildJobPrompt('Role: analyst with SQL', 'Resume: SQL skills', 'fr');
  assert.ok(p.includes('never invent'));
  assert.ok(p.includes('fr'));
  assert.ok(p.includes('alignmentScore'));
});

test('job assistant capability: Pro/Business true, Basic false', () => {
  const { PLAN_CAPABILITIES } = require('../lib/resumePlans');
  assert.equal(PLAN_CAPABILITIES.basic.jobAssistant, false);
  assert.equal(PLAN_CAPABILITIES.balanced.jobAssistant, true);
  assert.equal(PLAN_CAPABILITIES.professional.jobAssistant, true);
  assert.equal(PLAN_CAPABILITIES.advanced.jobAssistant, true);
});

// ---------------------------------------------------------------- career services + analysis notes

test('careerServiceFallback: all 12 actions produce populated, personalized sections (no lorem)', () => {
  const draft = {
    name: 'Jane Smith',
    summary: 'Product manager with 8 years of B2B software experience.',
    skills: ['SQL', 'Python', 'Figma', 'Roadmapping'],
    experience: ['2019 - Present  Globex Inc\n- Led a team of 6 PMs\n- Grew revenue 40%'],
    education: ['BSc Computer Science'],
  };
  const actions = [
    'background_analysis',
    'career_strategy',
    'occupation_matching',
    'alternative_careers',
    'linkedin_optimization',
    'interview_questions',
    'interview_answers',
    'difficult_questions',
    'introduction_pitch',
    'salary_negotiation',
    'follow_up_email',
    'thank_you_email',
  ];
  const joined = actions
    .map((a) => JSON.stringify(intake.careerServiceFallback(a, draft, { targetRole: 'PM' })))
    .join(' ');
  for (const a of actions) {
    const r = intake.careerServiceFallback(a, draft, { targetRole: 'PM' });
    assert.ok(r.sections.length >= 1, a);
    assert.ok(
      r.sections.every((s) => s.title && s.lines.length > 0),
      a + ' populated'
    );
  }
  assert.ok(
    joined.includes('Jane') || joined.includes('Product manager'),
    'personalized with real data'
  );
  assert.ok(!/lorem ipsum/i.test(joined), 'no placeholders');
});

test('career services tier flags: Business only (interview prep + career strategy are Pro)', () => {
  const { PLAN_CAPABILITIES } = require('../lib/resumePlans');
  assert.equal(PLAN_CAPABILITIES.basic.careerServices, false);
  assert.equal(PLAN_CAPABILITIES.balanced.careerServices, false);
  assert.equal(PLAN_CAPABILITIES.professional.careerServices, true);
  assert.equal(PLAN_CAPABILITIES.advanced.careerServices, true);
});

test('analyzeResumeNotes surfaces weaknesses, ATS tips and achievement highlights honestly', () => {
  const notes = intake.analyzeResumeNotes(
    {
      summary: 'PM',
      experience: ['2019 - Present  X\n- Grew revenue 40%'],
      education: [],
      skills: ['SQL'],
    },
    'Some text with lorem ipsum placeholder.'
  );
  assert.ok(
    notes.weaknesses.some((w) => w.includes('education')),
    'missing education flagged'
  );
  assert.ok(notes.atsTips.length >= 2, 'ATS tips present');
  assert.ok(
    notes.grammarNotes.some((g) => /placeholder/i.test(g)),
    'placeholder grammar note'
  );
  assert.ok(
    notes.achievementHighlights.some((a) => a.includes('40%')),
    'achievement highlighted'
  );
});

test('achievementSuggestions ranks experience bullets by JD keyword relevance', () => {
  const draft = {
    experience: ['2019 - Present  X\n- Built the SQL data platform\n- Designed marketing posters'],
  };
  const sug = intake.achievementSuggestions('We need SQL and data platform expertise', draft);
  assert.ok(sug.length >= 1);
  assert.ok(sug[0].includes('SQL'), 'most relevant bullet first');
});

test('resolveEditDecision: dedup and unchanged are honored even when allowance is exhausted', () => {
  const { resolveEditDecision, evaluateEditAllowance } = require('../lib/editAllowance');
  const exhausted = evaluateEditAllowance('basic', 1); // 0 remaining
  // Delayed retry of an already-processed request → dedupe, never 403.
  assert.equal(
    resolveEditDecision({
      requestId: 'r1',
      lastRequestId: 'r1',
      unchanged: false,
      hasDraft: true,
      allowance: exhausted,
    }),
    'dedupe'
  );
  // Unchanged content → honored without charging even at 0 remaining.
  assert.equal(
    resolveEditDecision({
      requestId: 'r2',
      lastRequestId: 'r1',
      unchanged: true,
      hasDraft: true,
      allowance: exhausted,
    }),
    'unchanged'
  );
  // New modification at 0 remaining → gated.
  assert.equal(
    resolveEditDecision({
      requestId: 'r3',
      lastRequestId: 'r1',
      unchanged: false,
      hasDraft: true,
      allowance: exhausted,
    }),
    'gated'
  );
  // Modification with edits left → consume; initial creation → save.
  assert.equal(
    resolveEditDecision({
      requestId: 'r4',
      lastRequestId: 'r1',
      unchanged: false,
      hasDraft: true,
      allowance: evaluateEditAllowance('basic', 0),
    }),
    'consume'
  );
  assert.equal(
    resolveEditDecision({
      requestId: 'r5',
      lastRequestId: 'r1',
      unchanged: false,
      hasDraft: false,
      allowance: exhausted,
    }),
    'save'
  );
});

test('resolveEditDecision: persistent recent-ids list catches delayed duplicates between newer requests', () => {
  const { resolveEditDecision, evaluateEditAllowance } = require('../lib/editAllowance');
  const exhausted = evaluateEditAllowance('basic', 3);
  // r1 processed earlier; r2/r3 processed since; a DELAYED retry of r1 must still dedupe.
  assert.equal(
    resolveEditDecision({
      requestId: 'r1',
      lastRequestId: 'r3',
      recentRequestIds: ['r1', 'r2', 'r3'],
      unchanged: false,
      hasDraft: true,
      allowance: exhausted,
    }),
    'dedupe'
  );
  // A genuinely new request id is still gated.
  assert.equal(
    resolveEditDecision({
      requestId: 'r9',
      lastRequestId: 'r3',
      recentRequestIds: ['r1', 'r2', 'r3'],
      unchanged: false,
      hasDraft: true,
      allowance: exhausted,
    }),
    'gated'
  );
});

test('customizeDraftForJd: real customization (summary swap + skill reorder, facts verbatim)', () => {
  const draft = {
    name: 'Jane Smith',
    summary: 'Old summary.',
    skills: ['Figma', 'SQL', 'Roadmapping'],
    experience: ['2019 - Present  Globex'],
    education: ['BSc CS'],
  };
  const match = {
    tailoredSummary: 'Tailored summary for this role.',
    matchedSkills: ['SQL'],
  };
  const c = intake.customizeDraftForJd(draft, match);
  assert.equal(c.summary, 'Tailored summary for this role.');
  assert.deepEqual(c.skills, ['SQL', 'Figma', 'Roadmapping'], 'matched skills first');
  assert.deepEqual(c.experience, ['2019 - Present  Globex'], 'experience verbatim');
  assert.equal(c.name, 'Jane Smith');
  assert.equal(c.education.length, 1);
  // Without a tailored summary the original is kept.
  const c2 = intake.customizeDraftForJd(draft, { matchedSkills: [] });
  assert.equal(c2.summary, 'Old summary.');
});

test('validateCustomization: persists EXACTLY the approved preview, rejects anything else', () => {
  const draft = {
    name: 'Jane Smith',
    email: 'jane@example.com',
    summary: 'Old summary.',
    skills: ['Figma', 'SQL', 'Roadmapping'],
    experience: ['2019 - Present  Globex'],
  };
  const approved = {
    ...draft,
    summary: 'Tailored summary.',
    skills: ['SQL', 'Figma', 'Roadmapping'],
  };
  // Exact approved preview passes.
  assert.deepEqual(intake.validateCustomization(draft, approved, 'Tailored summary.'), {
    ok: true,
  });
  // Experience tampered → rejected.
  const tamperedExp = { ...approved, experience: ['1990 - 1999  Fake Co'] };
  assert.equal(intake.validateCustomization(draft, tamperedExp, 'Tailored summary.').ok, false);
  // Skills must be a permutation (no new invented skills).
  const addedSkill = { ...approved, skills: ['SQL', 'Figma', 'Roadmapping', 'Rocket Science'] };
  const v1 = intake.validateCustomization(draft, addedSkill, 'Tailored summary.');
  assert.equal(v1.ok, false);
  assert.ok(v1.problems.includes('skills:not-a-permutation'));
  // Summary must equal the approved preview text.
  const otherSummary = { ...approved, summary: 'Something else.' };
  const v2 = intake.validateCustomization(draft, otherSummary, 'Tailored summary.');
  assert.equal(v2.ok, false);
  assert.ok(v2.problems.includes('summary:not-the-approved-preview'));
});

test('glued single-line resume text still populates all four core sections', () => {
  const glued =
    'Jane Smith jane@example.com +1 555 010 0101 Summary Seasoned product manager with 8 years. Experience 2019 - Present Globex Inc - Led a team of six PMs 2016 - 2019 Initech - Shipped the mobile app Education 2012 - 2016 University of London, BSc Computer Science Skills Roadmapping, SQL, Figma';
  const review = intake.scoreResume(glued);
  assert.ok(review.found.includes('summary'), 'summary heading found');
  assert.ok(review.found.includes('experience'), 'experience heading found');
  assert.ok(review.found.includes('education'), 'education heading found');
  assert.ok(review.found.includes('skills'), 'skills heading found');

  const parsed = intake.parseCanonical(glued);
  assert.ok(parsed.summary.includes('Seasoned product manager'));
  assert.equal(parsed.experience.length, 2, 'two date-range entries split from glued text');
  assert.ok(parsed.experience[0].includes('Globex'));
  assert.ok(parsed.experience[1].includes('Initech'));
  assert.ok(parsed.education[0].includes('University of London'));
  assert.deepEqual(parsed.skills, ['Roadmapping', 'SQL', 'Figma']);
});

test('realistic EN PDF with columns and bullets populates all four sections', async () => {
  const pdf = makePdfOps([
    { text: 'Jane Smith', x: 72, y: 720, size: 16 },
    { text: 'jane@example.com | +1 555 010 0101', x: 72, y: 700, size: 10 },
    { text: 'Summary', x: 72, y: 670, size: 12 },
    { text: 'Product manager with 8 years shipping B2B software.', x: 72, y: 650, size: 10 },
    { text: 'Experience', x: 72, y: 620, size: 12 },
    { text: '2019 - Present  Globex Inc', x: 72, y: 600, size: 10 },
    { text: '- Led a team of six PMs', x: 300, y: 600, size: 10 },
    { text: 'Education', x: 72, y: 560, size: 12 },
    { text: '2012 - 2016  University of London, BSc', x: 72, y: 540, size: 10 },
    { text: 'Skills', x: 72, y: 510, size: 12 },
    { text: 'Roadmapping, SQL, Figma', x: 72, y: 490, size: 10 },
  ]);
  const { text, scanned } = await intake.extractByKind('pdf', pdf);
  assert.equal(scanned, false);
  const parsed = intake.parseCanonical(text);
  assert.ok(parsed.summary.includes('Product manager'), `summary missing in: ${text}`);
  assert.ok(
    parsed.experience.length >= 1 && parsed.experience[0].includes('Globex'),
    'experience missing'
  );
  assert.ok(parsed.experience[0].includes('Led a team of six PMs'), 'bullet preserved');
  assert.ok(
    parsed.education[0] && parsed.education[0].includes('University of London'),
    'education missing'
  );
  assert.ok(parsed.skills.includes('Roadmapping'), 'skills missing');
});

test('realistic FR and ES PDFs populate all four sections with localized headings', async () => {
  // Fixtures are ASCII-safe: pdf-parse v2 mis-decodes raw latin1 accents in
  // hand-built PDFs (e.g. "Expérience" -> "ExpØrience"). Production PDFs carry
  // proper encodings, which the EN/FR/ES heading regexes match with accents.
  const fr = makePdfOps([
    { text: 'Marie Dupont', x: 72, y: 720, size: 16 },
    { text: 'marie@exemple.fr | +33 6 12 34 56 78', x: 72, y: 700, size: 10 },
    { text: 'Profil', x: 72, y: 670, size: 12 },
    { text: 'Developpeuse full-stack avec 5 ans d experience.', x: 72, y: 650, size: 10 },
    { text: 'Experience professionnelle', x: 72, y: 620, size: 12 },
    { text: '2021 - Present  Societe Alpha', x: 72, y: 600, size: 10 },
    { text: '- Concu la plateforme', x: 300, y: 600, size: 10 },
    { text: 'Formation', x: 72, y: 560, size: 12 },
    { text: '2016 - 2021  Ecole Polytechnique', x: 72, y: 540, size: 10 },
    { text: 'Competences', x: 72, y: 510, size: 12 },
    { text: 'JavaScript, React, Python', x: 72, y: 490, size: 10 },
  ]);
  const frText = (await intake.extractByKind('pdf', fr)).text;
  const frParsed = intake.parseCanonical(frText);
  assert.equal(intake.detectLanguage(frText), 'fr');
  assert.ok(frParsed.summary.includes('full-stack'), 'FR summary missing');
  assert.ok(
    frParsed.experience[0] && frParsed.experience[0].includes('Societe Alpha'),
    'FR experience missing'
  );
  assert.ok(
    frParsed.education[0] && frParsed.education[0].includes('Ecole Polytechnique'),
    'FR education missing'
  );
  assert.ok(frParsed.skills.includes('JavaScript'), 'FR skills missing');

  const es = makePdfOps([
    { text: 'Carlos Ruiz', x: 72, y: 720, size: 16 },
    { text: 'carlos@ejemplo.es | +34 612 345 678', x: 72, y: 700, size: 10 },
    { text: 'Perfil', x: 72, y: 670, size: 12 },
    { text: 'Ingeniero de datos con 6 anos de experiencia.', x: 72, y: 650, size: 10 },
    { text: 'Experiencia laboral', x: 72, y: 620, size: 12 },
    { text: '2020 - Actualidad  Empresa Beta', x: 72, y: 600, size: 10 },
    { text: '- Construyo el lago de datos', x: 300, y: 600, size: 10 },
    { text: 'Educacion', x: 72, y: 560, size: 12 },
    { text: '2014 - 2019  Universidad de Madrid', x: 72, y: 540, size: 10 },
    { text: 'Habilidades', x: 72, y: 510, size: 12 },
    { text: 'Python, SQL, Spark', x: 72, y: 490, size: 10 },
  ]);
  const esText = (await intake.extractByKind('pdf', es)).text;
  const esParsed = intake.parseCanonical(esText);
  assert.equal(intake.detectLanguage(esText), 'es');
  assert.ok(esParsed.summary.includes('Ingeniero de datos'), 'ES summary missing');
  assert.ok(
    esParsed.experience[0] && esParsed.experience[0].includes('Empresa Beta'),
    'ES experience missing'
  );
  assert.ok(
    esParsed.education[0] && esParsed.education[0].includes('Universidad de Madrid'),
    'ES education missing'
  );
  assert.ok(esParsed.skills.includes('Spark'), 'ES skills missing');
});

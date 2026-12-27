/**
 * Static blog index — metadata + raw markdown loader.
 * Markdown lives in /blog/*.md (bundled at build time via Vite import.meta.glob).
 * Localized variants live in /blog/<slug>.<lang>.md (e.g. …questions.fr.md).
 */
const POSTS = [
  {
    slug: 'beat-ats-resume-scanners',
    title: 'How to Beat ATS Resume Scanners',
    description:
      'Learn how Applicant Tracking Systems parse your resume and the exact fixes — keywords, formatting, and structure — that get you past the ATS screen.',
    date: '2026-01-15',
    readMinutes: 5,
  },
  {
    slug: 'top-star-method-interview-questions',
    title: 'Top 22 STAR Method Interview Questions (with AI Answers)',
    description:
      '22 common and challenging behavioral interview questions, broken down with the STAR method — and how to structure answers an interviewer remembers.',
    date: '2026-01-20',
    readMinutes: 10,
  },
  {
    slug: 'executive-resume-templates-vs-ai-builders',
    title: 'Free Executive Resume Templates vs Paid AI Builders',
    description:
      'Are free executive resume templates enough, or is a paid AI resume builder worth it? A practical comparison of quality, ATS optimization, and time.',
    date: '2026-01-25',
    readMinutes: 5,
  },
  {
    slug: 'how-to-tailor-resume-to-job-description',
    title: 'How to Tailor a Resume to a Job Description Without Copying',
    description:
      'A step-by-step, honest method to tailor your resume to any job posting - align keywords and bullet points without plagiarizing the description or inventing experience.',
    date: '2026-02-01',
    readMinutes: 6,
  },
  {
    slug: 'ats-resume-checklist-2026',
    title: 'ATS Resume Checklist 2026: Pass the Screen Every Time',
    description:
      'The complete 2026 checklist for an ATS-friendly resume - file format, layout, headings, keywords, and the mistakes that silently get you rejected.',
    date: '2026-02-05',
    readMinutes: 6,
  },
  {
    slug: 'resume-tailoring-french-spanish-job-markets',
    title: 'Resume Tailoring for the French and Spanish Job Markets',
    description:
      'How resume conventions differ in France, Spain, and Quebec - format, photo, personal details, and language - and how to adapt without losing your voice.',
    date: '2026-02-10',
    readMinutes: 5,
  },
  {
    slug: 'how-to-explain-career-gap',
    title: 'How to Explain a Career Gap on a Resume',
    description:
      'A practical guide to addressing employment gaps honestly and confidently - where to put the explanation, how to frame it, and what to avoid.',
    date: '2026-02-15',
    readMinutes: 5,
  },
  {
    slug: 'cover-letter-vs-resume',
    title: 'Cover Letter vs Resume: What Recruiters Actually Read',
    description:
      'Recruiters spend seconds on your application - here is what they read first, what the cover letter is actually for, and how to make the two documents work together.',
    date: '2026-02-20',
    readMinutes: 5,
  },
];

/** Localized overrides per slug per language (title/description/readMinutes). */
const LOCALIZED = {
  'top-star-method-interview-questions': {
    fr: {
      title: "Top 22 questions d'entretien STAR (avec des réponses IA)",
      description:
        "22 questions d'entretien comportemental courantes et difficiles, expliquées avec la méthode STAR — et comment structurer une réponse dont un recruteur se souvient.",
      readMinutes: 10,
    },
    es: {
      title: 'Las 22 preguntas principales de entrevista STAR (con respuestas de IA)',
      description:
        '22 preguntas de entrevista conductual comunes y difíciles, explicadas con el método STAR — y cómo estructurar una respuesta que el entrevistador recuerde.',
      readMinutes: 10,
    },
  },
  'how-to-tailor-resume-to-job-description': {
    fr: {
      title: "Comment adapter un CV à une offre d'emploi sans copier",
      description:
        "Une méthode honnête, étape par étape, pour adapter votre CV à une offre - aligner les mots-clés sans plagier ni inventer d'expérience.",
      readMinutes: 6,
    },
    es: {
      title: 'Cómo adaptar un CV a una oferta de empleo sin copiar',
      description:
        'Un método honesto, paso a paso, para adaptar tu CV a una oferta - alinea palabras clave sin plagiar ni inventar experiencia.',
      readMinutes: 6,
    },
  },
  'ats-resume-checklist-2026': {
    fr: {
      title: 'Liste de contrôle CV ATS 2026',
      description:
        'La liste complète 2026 pour un CV compatible ATS - format, mise en page, titres, mots-clés et les erreurs qui vous éliminent.',
      readMinutes: 6,
    },
    es: {
      title: 'Lista de verificación de CV ATS 2026',
      description:
        'La lista completa 2026 para un CV apto para ATS - formato, diseño, encabezados, palabras clave y los errores que te descartan.',
      readMinutes: 6,
    },
  },
  'resume-tailoring-french-spanish-job-markets': {
    fr: {
      title: 'Adapter son CV aux marchés français et espagnol',
      description:
        'Comment les conventions de CV diffèrent en France, en Espagne et au Québec - format, photo, informations personnelles et langue.',
      readMinutes: 5,
    },
    es: {
      title: 'Adaptar el CV a los mercados francés y español',
      description:
        'Cómo difieren las convenciones de CV en Francia, España y Quebec - formato, foto, datos personales e idioma.',
      readMinutes: 5,
    },
  },
  'how-to-explain-career-gap': {
    fr: {
      title: 'Comment expliquer une interruption de carrière sur un CV',
      description:
        "Un guide pratique pour aborder les périodes d'inactivité honnêtement - où mettre l'explication, comment la formuler et quoi éviter.",
      readMinutes: 5,
    },
    es: {
      title: 'Cómo explicar una pausa profesional en el CV',
      description:
        'Una guía práctica para abordar las pausas laborales con honestidad - dónde poner la explicación, cómo formularla y qué evitar.',
      readMinutes: 5,
    },
  },
  'cover-letter-vs-resume': {
    fr: {
      title: 'Lettre de motivation vs CV : ce que les recruteurs lisent vraiment',
      description:
        "Les recruteurs passent quelques secondes sur votre candidature - voici ce qu'ils lisent en premier et comment faire fonctionner les deux documents ensemble.",
      readMinutes: 5,
    },
    es: {
      title: 'Carta de presentación vs CV: lo que realmente leen los reclutadores',
      description:
        'Los reclutadores dedican segundos a tu candidatura - esto es lo que leen primero y cómo hacer que ambos documentos funcionen juntos.',
      readMinutes: 5,
    },
  },
};

const rawMarkdown = import.meta.glob('../../blog/*.md', { as: 'raw', eager: true });

function stripFrontmatterAndTitle(md) {
  let s = String(md || '');
  s = s.replace(/^---[\s\S]*?---\s*/, ''); // YAML frontmatter
  s = s.replace(/^#\s+.*\n/, ''); // leading H1 (title is rendered from metadata)
  return s;
}

function rawForSlug(slug, lang) {
  const suffix = lang && lang !== 'en' ? `.${lang}` : '';
  for (const [path, content] of Object.entries(rawMarkdown)) {
    if (path.endsWith(`/${slug}${suffix}.md`)) return String(content);
  }
  // Fall back to the English article when no localized markdown exists.
  if (suffix) {
    for (const [path, content] of Object.entries(rawMarkdown)) {
      if (path.endsWith(`/${slug}.md`)) return String(content);
    }
  }
  return '';
}

export function getBlogPosts(lang = 'en') {
  return POSTS.map((p) => {
    const loc = (LOCALIZED[p.slug] || {})[lang];
    return loc ? { ...p, ...loc } : p;
  });
}

export function getBlogPost(slug, lang = 'en') {
  const post = POSTS.find((p) => p.slug === slug);
  if (!post) return null;
  const loc = (LOCALIZED[slug] || {})[lang];
  const meta = loc ? { ...post, ...loc } : post;
  return {
    ...meta,
    lang: lang || 'en',
    markdown: stripFrontmatterAndTitle(rawForSlug(slug, lang || 'en')),
  };
}

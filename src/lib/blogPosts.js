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

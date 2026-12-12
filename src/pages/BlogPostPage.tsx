import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getBlogPost } from '../lib/blogPosts.js';
import { renderMarkdown } from '../lib/markdown.js';
import { useLangOptional } from '../i18n/LangContext';

const BASE = 'https://resumora.net';

function setHeadMeta({ lang, title, canonical, alternates }) {
  document.documentElement.lang = lang;
  if (title) document.title = title;
  let canon = document.head.querySelector('link[rel="canonical"]');
  if (!canon) {
    canon = document.createElement('link');
    canon.rel = 'canonical';
    document.head.appendChild(canon);
  }
  canon.setAttribute('href', canonical);
  document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((el) => el.remove());
  for (const [hl, href] of Object.entries(alternates)) {
    const link = document.createElement('link');
    link.rel = 'alternate';
    link.hreflang = hl;
    link.href = href;
    document.head.appendChild(link);
  }
}

export default function BlogPostPage() {
  const { slug } = useParams();
  const { lang } = useLangOptional();
  const post = slug ? getBlogPost(slug, lang) : null;

  useEffect(() => {
    if (!post || !slug) return;
    const path = lang === 'en' ? `/blog/${slug}` : `/${lang}/blog/${slug}`;
    setHeadMeta({
      lang,
      title: `${post.title} | Resumora`,
      canonical: `${BASE}${path}`,
      alternates: {
        en: `${BASE}/blog/${slug}`,
        fr: `${BASE}/fr/blog/${slug}`,
        es: `${BASE}/es/blog/${slug}`,
        'x-default': `${BASE}/blog/${slug}`,
      },
    });
    return () => {
      document.title = 'Resumora | Premium Resume Builder';
    };
  }, [post, slug, lang]);

  const blogHome = lang === 'en' ? '/blog' : `/${lang}/blog`;

  if (!post) {
    return (
      <div
        className="app-main page-content"
        style={{ maxWidth: 760, margin: '0 auto', padding: '32px 24px' }}
      >
        <h1>Article not found</h1>
        <p>
          <Link to={blogHome} style={{ color: 'var(--color-gold)' }}>
            ← Back to blog
          </Link>
        </p>
      </div>
    );
  }

  const html = renderMarkdown(post.markdown);

  return (
    <div
      className="app-main page-content"
      style={{ maxWidth: 760, margin: '0 auto', padding: '32px 24px' }}
    >
      <p className="muted small" style={{ margin: '0 0 12px' }}>
        <Link to={blogHome} style={{ color: 'var(--color-gold)', textDecoration: 'none' }}>
          ← All articles
        </Link>
      </p>
      <h1 style={{ margin: '0 0 8px' }}>{post.title}</h1>
      <p className="muted" style={{ opacity: 0.65, marginBottom: 24 }}>
        {post.date} · {post.readMinutes} min read
      </p>
      <div
        className="blog-post"
        style={{ lineHeight: 1.7, fontSize: '1.05rem' }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

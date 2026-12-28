// @ts-nocheck — legacy video library page; gated by ProtectedRoute / auth
import React, { useEffect, useState } from 'react';
import VideoCard from '../components/VideoCard';
import { t, tFormat } from '../lib/i18n.js';
import { useLangOptional } from '../i18n/LangContext';
import { VIDEO_LIBRARY, MAX_VIDEO_DOWNLOADS } from '../lib/videoLibrary.js';
import { fetchVideoCatalog } from '../lib/videoApi.js';
import { useAuth } from '../auth/AuthContext';
import { getTierLimits } from '../lib/plans.js';
import { auth } from '../lib/firebase';

function mapCatalogItem(item) {
  const id = item.video_id || item.id;
  return {
    id,
    order: item.order || 0,
    durationSec: item.duration || 480,
    title: {
      en: item.title_EN || item.title?.en || id,
      fr: item.title_FR || item.title?.fr || item.title_EN || id,
      es: item.title_ES || item.title?.es || item.title_EN || id,
    },
    description: {
      en: item.description_EN || item.description?.en || '',
      fr: item.description_FR || item.description?.fr || '',
      es: item.description_ES || item.description?.es || '',
    },
    voiceover: item.voiceover || {
      en: item.voiceover_en || item.description_EN || item.description?.en || '',
      fr: item.voiceover_fr || item.description_FR || item.description?.fr || '',
      es: item.voiceover_es || item.description_ES || item.description?.es || '',
    },
    hasVoice: item.hasVoice !== false,
    sources: {
      en: item.urls?.en || item.url_mp4_en || item.sources?.en || '',
      fr: item.urls?.fr || item.url_mp4_fr || item.sources?.fr || item.url_mp4_en || '',
      es: item.urls?.es || item.url_mp4_es || item.sources?.es || item.url_mp4_en || '',
    },
    downloadName: {
      en: `resumora-${id}-en.mp4`,
      fr: `resumora-${id}-fr.mp4`,
      es: `resumora-${id}-es.mp4`,
    },
    source: item.source || 'catalog',
  };
}

export default function VideosPage() {
  const { lang } = useLangOptional();
  const { planId } = useAuth();
  const [library, setLibrary] = useState(VIDEO_LIBRARY);
  const [query, setQuery] = useState('');
  const [catalogMeta, setCatalogMeta] = useState({ bilibiliConfigured: false, source: 'local' });

  useEffect(() => {
    let cancelled = false;
    fetchVideoCatalog()
      .then((data) => {
        if (cancelled) return;
        const videos = Array.isArray(data.videos) ? data.videos.map(mapCatalogItem) : [];
        if (videos.length) {
          setLibrary(videos);
        }
        setCatalogMeta({
          bilibiliConfigured: Boolean(data.bilibiliConfigured),
          source: data.source || 'api',
          note: data.note || '',
        });
      })
      .catch(() => {
        /* keep local VIDEO_LIBRARY */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const tierLimits = getTierLimits(planId || 'basic');
  const [usedStatus, setUsedStatus] = useState<{
    remaining: number | null;
    unlimited: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken(true) : '';
        const res = await fetch('/api/video/status', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!cancelled && res.ok) {
          const data = await res.json().catch(() => null);
          if (data && data.ok) {
            setUsedStatus({ remaining: data.remaining, unlimited: Boolean(data.unlimited) });
          }
        }
      } catch {
        /* fall back to plan maximum */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [planId]);
  const filtered = query.trim()
    ? library.filter((v) =>
        `${v.title || ''} ${v.description || ''} ${v.audioLang || ''}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      )
    : library;

  return (
    <div className="app-main page-content">
      <h1>{t(lang, 'videos.title')}</h1>
      <p className="lead">{t(lang, 'videos.lead')}</p>
      <p className="muted">
        {usedStatus
          ? usedStatus.unlimited
            ? t(lang, 'videos.remainingUnlimited')
            : tFormat(lang, 'videos.remainingActual', { n: usedStatus.remaining ?? 0 })
          : tFormat(lang, 'videos.planIncludes', {
              n:
                tierLimits.maxDownloads === Infinity
                  ? t(lang, 'studio.unlimited')
                  : tierLimits.maxDownloads,
            })}
      </p>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t(lang, 'videos.search')}
        aria-label={t(lang, 'videos.search')}
        style={{ width: '100%', maxWidth: 480, marginBottom: 16, display: 'block' }}
      />
      {filtered.length === 0 ? (
        <p className="muted">{t(lang, 'videos.noResults')}</p>
      ) : (
        <section className="video-grid" aria-label={t(lang, 'videos.title')}>
          {filtered.map((video) => (
            <VideoCard key={video.id} video={video} uiLang={lang} />
          ))}
        </section>
      )}

      {catalogMeta.bilibiliConfigured ? (
        <p className="muted small" style={{ marginTop: 20 }}>
          {tFormat(lang, 'videos.bilibiliConfigured', { source: catalogMeta.source })}
        </p>
      ) : null}
    </div>
  );
}

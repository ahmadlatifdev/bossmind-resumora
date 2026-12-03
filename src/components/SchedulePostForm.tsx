import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  schedulePost,
  translateCaptions,
  type Platform,
  type LocalizedContent,
} from '../lib/socialSchedulerApi';

interface PlatformState {
  facebook: boolean;
  instagram: boolean;
  linkedin: boolean;
  x: boolean;
  youtube: boolean;
}

/**
 * Meta Business Suite–style scheduling form with EN/FR/ES captions.
 * Submits to the `schedulePost` Cloud Function; "Auto-translate" fills
 * FR/ES from EN via the `translateCaptions` Cloud Function (Gemini).
 */
export default function SchedulePostForm() {
  const [content, setContent] = useState<LocalizedContent>({ en: '', fr: '', es: '' });
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [platforms, setPlatforms] = useState<PlatformState>({
    facebook: true,
    instagram: false,
    linkedin: false,
    x: false,
    youtube: false,
  });
  const [scheduledAt, setScheduledAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function setLang(key: keyof LocalizedContent, value: string) {
    setContent((prev) => ({ ...prev, [key]: value }));
  }

  function togglePlatform(p: keyof PlatformState) {
    setPlatforms((prev) => ({ ...prev, [p]: !prev[p] }));
  }

  function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    setMediaFile(e.target.files?.[0] ?? null);
  }

  async function onAutoTranslate() {
    setError(null);
    if (!content.en.trim()) return setError('Enter the English caption first.');
    setTranslating(true);
    try {
      const translated = await translateCaptions(content.en.trim());
      setContent((prev) => ({
        en: prev.en,
        fr: translated.fr || prev.fr,
        es: translated.es || prev.es,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setTranslating(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);

    const selected = (['facebook', 'instagram', 'linkedin', 'x', 'youtube'] as Platform[]).filter(
      (p) => platforms[p]
    );
    if (selected.length === 0) return setError('Select at least one platform.');
    if (!content.en.trim() && !content.fr.trim() && !content.es.trim())
      return setError('Caption is required.');
    if (!scheduledAt) return setError('Schedule time is required.');

    const media = mediaUrl.trim() || null;
    const scheduledTime = new Date(scheduledAt);
    if (!Number.isFinite(scheduledTime.getTime())) return setError('Invalid schedule time.');

    setSubmitting(true);
    try {
      const notes: string[] = [];
      for (const platform of selected) {
        if ((platform === 'instagram' || platform === 'youtube') && !media) {
          notes.push(`${platform}: skipped (media required)`);
          continue;
        }
        const r = await schedulePost({
          platform,
          content,
          media_url: media,
          scheduled_time: scheduledTime.toISOString(),
        });
        notes.push(
          `${platform}: scheduled${r.nativeScheduled ? ` (native ${r.nativePostId})` : ' (cron)'}`
        );
      }
      setResult(notes.join(' · '));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Schedule failed.');
    } finally {
      setSubmitting(false);
    }
  }

  const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

  return (
    <form onSubmit={onSubmit} className="schedule-post-form" style={{ maxWidth: 560 }}>
      <h2>Schedule a post</h2>

      <div className="caption-row">
        <label>
          Caption (EN)
          <textarea
            value={content.en}
            onChange={(e) => setLang('en', e.target.value)}
            rows={3}
            placeholder="English caption…"
          />
        </label>
        <button
          type="button"
          onClick={onAutoTranslate}
          disabled={translating || !content.en.trim()}
        >
          {translating ? 'Translating…' : 'Auto-translate to FR/ES'}
        </button>
      </div>

      <label>
        Caption (FR)
        <textarea
          value={content.fr}
          onChange={(e) => setLang('fr', e.target.value)}
          rows={3}
          placeholder="French caption…"
        />
      </label>

      <label>
        Caption (ES)
        <textarea
          value={content.es}
          onChange={(e) => setLang('es', e.target.value)}
          rows={3}
          placeholder="Spanish caption…"
        />
      </label>

      <label>
        Media URL
        <input
          type="url"
          value={mediaUrl}
          onChange={(e) => setMediaUrl(e.target.value)}
          placeholder="https://…/image.png or .mp4"
        />
      </label>

      <label>
        Or upload a file (must be hosted to schedule; URL above is authoritative)
        <input type="file" accept="image/*,video/*" onChange={onFileChange} />
        {mediaFile && <span className="hint">Selected: {mediaFile.name}</span>}
      </label>

      <fieldset>
        <legend>Platforms</legend>
        <label>
          <input
            type="checkbox"
            checked={platforms.facebook}
            onChange={() => togglePlatform('facebook')}
          />
          Facebook Page
        </label>
        <label>
          <input
            type="checkbox"
            checked={platforms.instagram}
            onChange={() => togglePlatform('instagram')}
          />
          Instagram Business
        </label>
        <label>
          <input
            type="checkbox"
            checked={platforms.linkedin}
            onChange={() => togglePlatform('linkedin')}
          />
          LinkedIn
        </label>
        <label>
          <input type="checkbox" checked={platforms.x} onChange={() => togglePlatform('x')} />X
          (Twitter)
        </label>
        <label>
          <input
            type="checkbox"
            checked={platforms.youtube}
            onChange={() => togglePlatform('youtube')}
          />
          YouTube
        </label>
      </fieldset>

      <label>
        Schedule time (local)
        <input
          type="datetime-local"
          value={scheduledAt}
          min={nowLocal}
          onChange={(e) => setScheduledAt(e.target.value)}
        />
      </label>

      <button type="submit" disabled={submitting}>
        {submitting ? 'Scheduling…' : 'Schedule post'}
      </button>

      {result && <p className="success">{result}</p>}
      {error && <p className="error">{error}</p>}
    </form>
  );
}

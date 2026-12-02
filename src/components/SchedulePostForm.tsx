import { useState, type ChangeEvent, type FormEvent } from 'react';
import { schedulePost, type Platform } from '../lib/socialSchedulerApi';

interface PlatformState {
  facebook: boolean;
  instagram: boolean;
}

/**
 * Meta Business Suite–style scheduling form: caption, media, platform targets,
 * and a date/time picker. Submits to the `schedulePost` Cloud Function.
 */
export default function SchedulePostForm() {
  const [content, setContent] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [platforms, setPlatforms] = useState<PlatformState>({
    facebook: true,
    instagram: false,
  });
  const [scheduledAt, setScheduledAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function togglePlatform(p: keyof PlatformState) {
    setPlatforms((prev) => ({ ...prev, [p]: !prev[p] }));
  }

  function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setMediaFile(file);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);

    const selected = (['facebook', 'instagram'] as Platform[]).filter((p) => platforms[p]);
    if (selected.length === 0) return setError('Select at least one platform.');
    if (!content.trim()) return setError('Caption is required.');
    if (!scheduledAt) return setError('Schedule time is required.');

    // The backend expects a hosted media URL (it uploads via image_url/video_url).
    // A locally selected file must be hosted first; the URL field is authoritative.
    const media = mediaUrl.trim() || null;
    const scheduledTime = new Date(scheduledAt);
    if (!Number.isFinite(scheduledTime.getTime())) return setError('Invalid schedule time.');

    setSubmitting(true);
    try {
      const notes: string[] = [];
      for (const platform of selected) {
        if (platform === 'instagram' && !media) {
          notes.push(`instagram: skipped (media required)`);
          continue;
        }
        const r = await schedulePost({
          platform,
          content: content.trim(),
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

      <label>
        Caption
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={4}
          placeholder="Write your caption…"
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

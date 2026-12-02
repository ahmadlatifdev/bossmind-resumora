import { useEffect, useState, useCallback } from 'react';
import SchedulePostForm from '../components/SchedulePostForm';
import {
  listScheduledPosts,
  cancelScheduledPost,
  type ScheduledPost,
} from '../lib/socialSchedulerApi';

/**
 * Admin page — schedule posts + view/cancel the scheduled queue.
 * Route: /admin/scheduler
 */
export default function AdminSchedulerPage() {
  const [posts, setPosts] = useState<ScheduledPost[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setPosts(await listScheduledPosts());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load posts');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function onCancel(id: string) {
    try {
      await cancelScheduledPost(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    }
  }

  return (
    <div className="admin-scheduler">
      <section>
        <SchedulePostForm />
      </section>

      <section>
        <div className="scheduler-list-head">
          <h2>Scheduled posts</h2>
          <button type="button" onClick={refresh} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {posts.length === 0 && !loading ? (
          <p className="muted">No scheduled posts yet.</p>
        ) : (
          <ul className="scheduler-list">
            {posts.map((p) => (
              <li key={p.id} className={`scheduler-item scheduler-item--${p.status}`}>
                <div className="scheduler-item__head">
                  <strong>{p.platform}</strong>
                  <span className={`badge badge--${p.status}`}>{p.status}</span>
                  <span>{p.scheduled_time ? new Date(p.scheduled_time).toLocaleString() : ''}</span>
                </div>
                <p className="scheduler-item__content">
                  {[p.content?.en, p.content?.fr, p.content?.es].filter(Boolean).join(' · ') ||
                    '(no caption)'}
                </p>
                {p.publishResult?.url ? (
                  <a href={p.publishResult.url} target="_blank" rel="noreferrer">
                    {p.publishResult.url}
                  </a>
                ) : null}
                {p.error ? <p className="error">{p.error}</p> : null}
                {p.status === 'pending' ? (
                  <button type="button" className="ghost" onClick={() => onCancel(p.id)}>
                    Cancel
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

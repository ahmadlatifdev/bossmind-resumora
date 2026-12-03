import { auth } from './firebase';

const FUNCTIONS_BASE = String(
  import.meta.env.VITE_FUNCTIONS_URL || 'https://us-central1-resumora-live.cloudfunctions.net'
).replace(/\/$/, '');

export type Platform = 'facebook' | 'instagram' | 'linkedin' | 'x' | 'youtube';
export type PostStatus = 'pending' | 'published' | 'failed';

export interface LocalizedContent {
  en: string;
  fr: string;
  es: string;
}

export interface SchedulePostInput {
  platform: Platform;
  content: LocalizedContent;
  media_url?: string | null;
  scheduled_time: string; // ISO-8601 (UTC)
  facebook_page_id?: string;
  instagram_business_id?: string;
  linkedin_org_id?: string;
}

export interface ScheduledPost {
  id: string;
  platform: Platform;
  content: LocalizedContent;
  media_url: string | null;
  scheduled_time: string | null;
  status: PostStatus;
  facebook_page_id: string;
  instagram_business_id: string;
  linkedin_org_id: string;
  publishedAt: string | null;
  publishResult: { id?: string; url?: string; scheduled?: boolean } | null;
  error: string | null;
}

async function authHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  const token = await user.getIdToken();
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

async function post<T>(fn: string, body: unknown): Promise<T> {
  const res = await fetch(`${FUNCTIONS_BASE}/${fn}`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  return data as T;
}

export async function schedulePost(input: SchedulePostInput): Promise<{
  ok: boolean;
  id: string;
  platform: string;
  status: string;
  nativeScheduled?: boolean;
  nativePostId?: string;
  warning?: string;
}> {
  return post('schedulePost', input);
}

export async function cancelScheduledPost(id: string): Promise<{ ok: boolean; id: string }> {
  return post('cancelScheduledPost', { id });
}

export async function translateCaptions(text: string): Promise<LocalizedContent> {
  return post('translateCaptions', { text });
}

export async function listScheduledPosts(): Promise<ScheduledPost[]> {
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  const token = await user.getIdToken();
  const res = await fetch(`${FUNCTIONS_BASE}/listScheduledPosts`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as { posts?: ScheduledPost[]; error?: string };
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.posts || [];
}

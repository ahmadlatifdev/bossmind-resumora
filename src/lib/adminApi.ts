export const ADMIN_PW_KEY = 'resumora_admin_heal_pw';
export const OWNER_MODE_KEY = 'resumora_owner_mode';
export const OWNER_PW_KEY = 'resumora_owner_pw';

export function readAdminPassword(): string {
  try {
    return sessionStorage.getItem(ADMIN_PW_KEY) || '';
  } catch {
    return '';
  }
}

export function writeAdminPassword(value: string): void {
  try {
    if (value) sessionStorage.setItem(ADMIN_PW_KEY, value);
    else sessionStorage.removeItem(ADMIN_PW_KEY);
  } catch {
    /* ignore */
  }
}

export function readOwnerMode(): boolean {
  try {
    return sessionStorage.getItem(OWNER_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeOwnerMode(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(OWNER_MODE_KEY, '1');
    else sessionStorage.removeItem(OWNER_MODE_KEY);
  } catch {
    /* ignore */
  }
}

export function readOwnerPassword(): string {
  try {
    return sessionStorage.getItem(OWNER_PW_KEY) || '';
  } catch {
    return '';
  }
}

export function writeOwnerPassword(value: string): void {
  try {
    if (value) sessionStorage.setItem(OWNER_PW_KEY, value);
    else sessionStorage.removeItem(OWNER_PW_KEY);
  } catch {
    /* ignore */
  }
}

export function adminHeaders(password: string, json = false): HeadersInit {
  const headers: Record<string, string> = { 'X-Admin-Password': password };
  if (json) headers['Content-Type'] = 'application/json';
  return headers;
}

export async function fetchMasterDashboard(password: string) {
  const res = await fetch('/api/admin/master-dashboard', {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    (err as Error & { statusCode?: number }).statusCode = res.status;
    throw err;
  }
  return data.dashboard;
}

export async function fetchAdminAuditLogs(password: string, limit = 100) {
  const res = await fetch(`/api/admin/audit-logs?limit=${Math.min(Math.max(limit, 1), 200)}`, {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.entries || [];
}

export async function fetchHermesStatus(password: string) {
  const res = await fetch('/api/admin/hermes-status', {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.status;
}

export async function setHermesChatEnabled(password: string, enabled: boolean) {
  const res = await fetch('/api/admin/hermes-chat', {
    method: 'POST',
    headers: adminHeaders(password, true),
    body: JSON.stringify({ enabled }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.status;
}

export async function fetchHermesInsights(password: string, lang: string) {
  const res = await fetch(`/api/admin/hermes-insights?lang=${encodeURIComponent(lang)}`, {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export type MasterProject = {
  projectId: string;
  name: string;
  status: string;
  lastDeployTime?: string | null;
  envRegistry?: Record<string, string>;
  healthScore?: number | null;
  tools?: Record<string, boolean>;
  live?: boolean;
  quarantine?: boolean;
  readOnly?: boolean;
};

export async function fetchMasterProjects(password: string) {
  const res = await fetch('/api/admin/master-projects', {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    generatedAt?: string;
    averageHealth?: number | null;
    projects?: MasterProject[];
  };
}

export async function updateMasterProjectStatus(
  password: string,
  projectId: string,
  status: 'active' | 'paused' | 'building' | 'running' | 'offline',
  source = 'operator'
) {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/status`, {
    method: 'PATCH',
    headers: adminHeaders(password, true),
    body: JSON.stringify({ projectId, status, source }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; status?: string; project?: MasterProject };
}

/** Owner console — requires ADMIN_REFUND_PASSWORD (server-side only). */
export async function fetchOwnerProjects(ownerPassword: string) {
  const res = await fetch('/api/owner/projects', {
    headers: adminHeaders(ownerPassword),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    owner?: boolean;
    projects?: MasterProject[];
    averageHealth?: number | null;
    catalog?: Array<{ projectId: string; name: string } | string>;
  };
}

export async function ownerGlobalHealthCheck(ownerPassword: string) {
  const res = await fetch('/api/owner/projects', {
    method: 'POST',
    headers: adminHeaders(ownerPassword, true),
    body: JSON.stringify({ action: 'globalHealthCheck' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    projects?: MasterProject[];
    globalHealth?: { score?: number | null; status?: string | null };
    logs?: unknown[];
    healSummary?: unknown;
  };
}

export async function ownerReviewUpdateAll(
  ownerPassword: string,
  status: 'active' | 'paused' | 'building' | 'offline' = 'active',
  projectIds?: string[]
) {
  const res = await fetch('/api/owner/projects', {
    method: 'POST',
    headers: adminHeaders(ownerPassword, true),
    body: JSON.stringify({ action: 'reviewUpdateAll', status, projectIds }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    projects?: MasterProject[];
    batch?: { projects?: MasterProject[] };
  };
}

export async function ownerSetProjectStatus(
  ownerPassword: string,
  projectId: string,
  status: 'active' | 'paused' | 'building' | 'offline'
) {
  const res = await fetch('/api/owner/projects', {
    method: 'PATCH',
    headers: adminHeaders(ownerPassword, true),
    body: JSON.stringify({ projectId, status, source: 'owner' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; status?: string; project?: MasterProject };
}

export async function ownerUpsertProject(
  ownerPassword: string,
  project: Partial<MasterProject> & { projectId: string }
) {
  const res = await fetch('/api/owner/projects', {
    method: 'POST',
    headers: adminHeaders(ownerPassword, true),
    body: JSON.stringify(project),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; created?: boolean; project?: MasterProject };
}

export async function ownerDeleteProject(ownerPassword: string, projectId: string) {
  const res = await fetch(`/api/owner/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    headers: adminHeaders(ownerPassword, true),
    body: JSON.stringify({ projectId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; deleted?: string };
}

/** BRoC Mission Control — Level 2: ADMIN_REFUND_PASSWORD via X-Admin-Password. */
export async function fetchBrocStatus(ownerPassword: string) {
  const res = await fetch('/api/admin/broc/status', {
    headers: adminHeaders(ownerPassword),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    quarantineActive?: boolean;
    averageHealth?: number | null;
    projects?: MasterProject[];
    backupLog?: Array<Record<string, unknown>>;
    recovery?: { intervalMs?: number; hermesPorts?: number[]; hint?: string };
    globalHealth?: { score?: number | null; status?: string | null };
    healthyRevision?: { revisionId?: string | null; service?: string | null };
    isQuarantined?: boolean;
  };
}

export async function postBrocAction(
  ownerPassword: string,
  action: string,
  body: Record<string, unknown> = {}
) {
  const res = await fetch(`/api/admin/broc/${encodeURIComponent(action)}`, {
    method: 'POST',
    headers: adminHeaders(ownerPassword, true),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as Record<string, unknown>;
}

export async function brocLocalBackup(commit = false) {
  const base = String(import.meta.env.VITE_HERMES_API_URL || 'http://127.0.0.1:8790').replace(
    /\/$/,
    ''
  );
  const res = await fetch(`${base}/api/broc/local-backup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commit }),
    signal: AbortSignal.timeout(120000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as Record<string, unknown>;
}

export async function brocAutofixHint() {
  const base = String(import.meta.env.VITE_HERMES_API_URL || 'http://127.0.0.1:8790').replace(
    /\/$/,
    ''
  );
  try {
    const res = await fetch(`${base}/api/broc/autofix-hint`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(5000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data as { ok?: boolean; command?: string; message?: string };
  } catch {
    /* fall through */
  }
  return {
    ok: true,
    command: 'npm run dev:all',
    message: 'Hermes local offline — run npm run dev:all to sync Vite + queue.',
  };
}

/** Probe local Hermes HITL/MCP (HERMES_API_URL or defaults). */
export async function probeHermesLocalHealth(): Promise<boolean> {
  const base = String(import.meta.env.VITE_HERMES_API_URL || '').replace(/\/$/, '');
  const urls = [
    base ? `${base}/api/health` : '',
    base ? `${base}/health` : '',
    'http://127.0.0.1:8790/api/health',
    'http://127.0.0.1:8791/health',
  ].filter(Boolean);
  for (const url of urls) {
    try {
      const res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(3500) });
      if (res.ok) return true;
    } catch {
      /* try next */
    }
  }
  return false;
}

export async function postAdminHermesCommand(
  password: string,
  body: {
    projectId?: string;
    scope?: 'global' | 'project';
    conversation_id?: string;
    conversationId?: string;
    message: string;
    lang?: string;
    taskType?: string;
    codeDiff?: string;
    codePatch?: string;
  }
) {
  const res = await fetch('/api/admin/hermes-command', {
    method: 'POST',
    headers: adminHeaders(password, true),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    reply?: string;
    engine?: string;
    projectId?: string;
    patchStored?: boolean;
  };
}

export type HarnessTask = {
  id: string;
  description?: string;
  status?: string;
  codeDiff?: string;
  commands?: string[];
  projectId?: string;
  actor?: string;
  risk?: string;
  logs?: string[];
  autoDeployEligible?: boolean;
  lastKnownHealthyRevision?: string | null;
  lastKnownHealthyService?: string | null;
  isSample?: boolean;
  createdAt?: string;
  updatedAt?: string;
  deployRunUrl?: string | null;
};

export async function fetchHarnessTasks(password: string, status?: string) {
  const q = status ? `?status=${encodeURIComponent(status)}` : '';
  const res = await fetch(`/api/admin/tasks${q}`, {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    tasks?: HarnessTask[];
    isQuarantined?: boolean;
    healthyRevision?: {
      revisionId?: string | null;
      service?: string | null;
      capturedAt?: string | null;
    };
    settings?: {
      autoDeployAfterAck?: boolean;
      createTasksOnLowHealth?: boolean;
      allowSampleTasks?: boolean;
      healthThreshold?: number;
    };
  };
}

export async function createHarnessTask(
  password: string,
  body: {
    description: string;
    codeDiff?: string;
    commands?: string[];
    projectId?: string;
    actor?: string;
    risk?: string;
  }
) {
  const res = await fetch('/api/admin/tasks/create', {
    method: 'POST',
    headers: adminHeaders(password, true),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; task?: HarnessTask };
}

export async function ackHarnessTask(
  password: string,
  body: { taskId: string; ack?: boolean; reject?: boolean; note?: string }
) {
  const res = await fetch('/api/admin/tasks/ack', {
    method: 'POST',
    headers: adminHeaders(password, true),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; task?: HarnessTask };
}

export async function markHarnessTaskApplied(password: string, taskId: string, log?: string) {
  const res = await fetch('/api/admin/tasks/mark-applied', {
    method: 'POST',
    headers: adminHeaders(password, true),
    body: JSON.stringify({ taskId, log }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; task?: HarnessTask };
}

export async function setHarnessAutomation(
  password: string,
  body: {
    autoDeployAfterAck?: boolean;
    createTasksOnLowHealth?: boolean;
    allowSampleTasks?: boolean;
    healthThreshold?: number;
  }
) {
  const res = await fetch('/api/admin/tasks/automation', {
    method: 'POST',
    headers: adminHeaders(password, true),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; settings?: Record<string, unknown> };
}

export async function fetchAdsGuardrailStatus(password: string) {
  const res = await fetch('/api/admin/ads-guardrail-status', {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Guardrail status failed');
  return data as Record<string, unknown>;
}

export async function postGoogleAdsControl(
  ownerPassword: string,
  action: 'sync_now' | 'emergency_pause' | 'clear_manual_pause',
  reason?: string
) {
  const res = await fetch('/api/admin/google-ads-control', {
    method: 'POST',
    headers: adminHeaders(ownerPassword, true),
    body: JSON.stringify({ action, reason }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Google Ads control failed');
  return data as Record<string, unknown>;
}

export async function postAdvertisingFundControl(
  ownerPassword: string,
  action: 'global_stop' | 'clear_global_stop' | 'platform_stop' | 'clear_platform_stop',
  platform?: string,
  reason?: string
) {
  const res = await fetch('/api/admin/advertising-fund-control', {
    method: 'POST',
    headers: adminHeaders(ownerPassword, true),
    body: JSON.stringify({ action, platform, reason }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Advertising fund control failed');
  return data as Record<string, unknown>;
}

export async function fetchAdminFinancials(password: string) {
  const res = await fetch('/api/admin/financials', {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    financials?: import('../components/FinancialDashboard').FinancialDashboard;
  };
}

export type AdminVideoAsset = {
  video_id?: string;
  title?: string;
  status?: string;
  bucket_path?: string;
  urls?: { en?: string; fr?: string; es?: string };
  duration_sec?: number;
  series_id?: string;
  script_path?: string;
};

export type AdminRegistryVideo = {
  id?: string;
  doc_id?: string;
  video_id?: string;
  title?: string;
  status?: string;
  active_url?: string;
  archive_url?: string;
  archive_quarter?: string;
  archived_at?: unknown;
  restored_at?: unknown;
};

export async function fetchAdminVideoAssets(password: string) {
  // Always proxy through authenticated admin backend — never call public videocatalog Cloud Run.
  const res = await fetch('/api/admin/videos', {
    cache: 'no-store',
    headers: {
      ...adminHeaders(password),
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache',
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    source?: string | null;
    count?: number;
    videos?: AdminVideoAsset[];
  };
}

export async function fetchAdminVideoRegistry(
  password: string,
  status: 'Current' | 'Archived' = 'Current'
) {
  const q = encodeURIComponent(status);
  const res = await fetch(`/api/admin/video-registry?status=${q}`, {
    cache: 'no-store',
    headers: {
      ...adminHeaders(password),
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache',
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    status?: string;
    count?: number;
    videos?: AdminRegistryVideo[];
  };
}

export async function restoreAdminVideo(password: string, docId: string) {
  const res = await fetch('/api/admin/videos/restore', {
    method: 'POST',
    headers: {
      ...adminHeaders(password),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ docId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; message?: string; newUrl?: string; docId?: string };
}

export type AdminGlobalChatMessage = {
  id?: string;
  role?: 'user' | 'assistant' | 'hermes' | string;
  text?: string;
  content?: string;
  engine?: string | null;
  projectId?: string | null;
  scope?: string | null;
  source?: string | null;
  createdAt?: string | null;
  timestamp?: string | null;
  conversation_id?: string | null;
};

export async function fetchAdminGlobalChat(password: string) {
  const res = await fetch('/api/admin/global-chat', {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    count?: number;
    messages?: AdminGlobalChatMessage[];
  };
}

export type AdminChatConversation = {
  id: string;
  title?: string;
  created_at?: string | null;
  updated_at?: string | null;
  messages?: AdminGlobalChatMessage[];
};

export async function listAdminChatConversations(password: string) {
  const res = await fetch('/api/admin/chat/conversations', {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    count?: number;
    conversations?: AdminChatConversation[];
  };
}

export async function getAdminChatConversation(password: string, id: string) {
  const res = await fetch(`/api/admin/chat/conversations/${encodeURIComponent(id)}`, {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    conversation?: AdminChatConversation;
    messages?: AdminGlobalChatMessage[];
  };
}

export async function createAdminChatConversation(password: string, title?: string) {
  const res = await fetch('/api/admin/chat/conversations', {
    method: 'POST',
    headers: adminHeaders(password, true),
    body: JSON.stringify({ title: title || 'New chat' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; conversation?: AdminChatConversation };
}

export async function deleteAdminChatConversation(password: string, id: string) {
  const res = await fetch(`/api/admin/chat/conversations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; id?: string };
}

export type FinanceOverview = {
  generatedAt?: string;
  currency?: string;
  filters?: { projectId?: string; fromMonth?: string; toMonth?: string };
  settings?: {
    taxRatePct?: number;
    stockAllocationPct?: number;
    allocationEnabled?: boolean;
    avgUnitRevenueCents?: number;
    taxRegions?: Record<string, number>;
  };
  summary?: {
    month?: {
      revenueCents: number;
      costCents: number;
      taxCents: number;
      netProfitCents: number;
    };
    cumulative?: {
      revenueCents: number;
      costCents: number;
      taxCents: number;
      netProfitCents: number;
      allocatedToStockCents: number;
    };
    allocatedToStockCents?: number;
  };
  projects?: Array<{
    projectId: string;
    name: string;
    revenueCents: number;
    costCents: number;
    taxCents: number;
    netProfitCents: number;
    profitMarginPct?: number | null;
    momGrowthPct?: number;
    costsByCategory?: Record<string, number>;
    allocatedToStockCents?: number;
    monthly?: {
      revenueCents: number;
      costCents: number;
      taxCents: number;
      netProfitCents: number;
    };
    cumulative?: {
      revenueCents: number;
      costCents: number;
      taxCents: number;
      netProfitCents: number;
    };
    breakEvenUnits?: number;
    trend?: Array<{
      monthKey: string;
      revenueCents: number;
      costCents: number;
      taxCents: number;
      netProfitCents: number;
    }>;
  }>;
  pnl?: Array<Record<string, unknown>>;
  costDistribution?: Array<{ category: string; amountCents: number }>;
  trends?: {
    revenueProfit?: Array<{
      monthKey: string;
      revenueCents: number;
      netProfitCents: number;
      costCents?: number;
      allocatedCents?: number;
    }>;
    allocation?: Array<{ monthKey: string; allocatedCents: number }>;
  };
  allocationHistory?: Array<{
    id?: string;
    date?: string | null;
    sourceProjectId?: string;
    sourceProjectName?: string;
    amountCents?: number;
    destinationProjectId?: string;
  }>;
  analytics?: {
    forecast?: { nextQuarterRevenueCents?: number; slope?: number };
    taxByRegion?: Record<string, { ratePct: number; estimatedTaxCents: number }>;
    breakEven?: Array<{
      projectId: string;
      name: string;
      breakEvenUnits: number;
      avgUnitRevenueCents: number;
      costCents: number;
    }>;
    cashFlow?: {
      actualNetCents?: number;
      projectedNextQuarterRevenueCents?: number;
      note?: string;
    };
  };
};

export type AdsenseProjectPolicy = {
  projectId: string;
  divisionId: string;
  domains: string[];
  adsenseEligible: boolean;
  ownerApproved: boolean;
  siteVerified: boolean;
  adsTxtPresent: boolean;
  publisherCodePresent: boolean;
  consentManagementVerified: boolean;
  revenueImportEnabled: boolean;
  personalizedAdsAllowed: boolean;
  restriction: string | null;
  allowedPlacements: string[];
  prohibitedPathPatterns: string[];
  notes: string;
};

export type AdsenseDashboard = {
  generatedAt?: string;
  publisher?: {
    id?: string;
    caPubId?: string;
    accountReuseOnly?: boolean;
    newAdSenseAccountAllowed?: boolean;
    separateFromPaidGoogleAds?: boolean;
  };
  status?: {
    approvalStatus?: string;
    reviewStatus?: string;
    publisherOwnershipStatus?: string;
    onboardingStatus?: string;
    websiteConnectionStatus?: string;
    publisherCodeStatus?: string;
    adsTxtStatus?: string;
    consentStatus?: string;
    adDeliveryStatus?: string;
    revenueReportingStatus?: string;
    liveAdsEnabled?: boolean;
    autoAdsEnabled?: boolean;
    financialClassification?: string;
    googleAdsPaidCampaignsTouched?: boolean;
    blockers?: string[];
    policyIssues?: string[];
    ownerActions?: string[];
  };
  consentPolicy?: { requirements?: string[] };
  adsTxt?: {
    expectedUrl?: string;
    line?: string;
    content?: string;
    liveStatus?: string;
  };
  revenue?: {
    projectId?: string;
    currency?: string;
    ledgerEntryCount?: number;
    totalCents?: number;
    impressions?: number;
    clicks?: number;
    byMonth?: Record<string, number>;
    firstDate?: string | null;
    lastDate?: string | null;
    verified?: boolean;
  };
  projects?: AdsenseProjectPolicy[];
  integration?: {
    centralLedgerConnected?: boolean;
    ledgerCollection?: string;
    independentProjectLedger?: boolean;
    consolidatedUnderUmbrella?: string;
    revenueImportRequiresVerifiedReport?: boolean;
    revenueImportEndpoint?: string;
    statusEndpoint?: string;
    financialClassification?: string;
    paidGoogleAdsCampaignsTouched?: boolean;
  };
};

export async function fetchAdsenseStatus(password: string) {
  const res = await fetch('/api/admin/adsense-status', {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; adsense?: AdsenseDashboard };
}

export async function importAdsenseRevenue(
  ownerPasswordValue: string,
  body: {
    projectId?: string;
    reportSource: 'adsense_management_api' | 'owner_verified_export';
    verified: true;
    rows: Array<{
      date: string;
      domain: string;
      publisherId?: string;
      currency: string;
      earnings?: number;
      earningsCents?: number;
      impressions?: number;
      clicks?: number;
      rowKey?: string;
    }>;
    fx?: { rateToUsd: number; source: string; asOf: string } | null;
  }
) {
  const res = await fetch('/api/admin/adsense-revenue', {
    method: 'POST',
    headers: {
      ...adminHeaders(ownerPasswordValue),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    imported?: boolean;
    projectId?: string;
    publisherId?: string;
    reportSource?: string;
    verified?: boolean;
    rowsReceived?: number;
    daysWritten?: number;
    totalCents?: number;
  };
}

export async function fetchFinanceOverview(
  password: string,
  opts?: { projectId?: string; fromMonth?: string; toMonth?: string }
) {
  const q = new URLSearchParams({ view: 'overview' });
  if (opts?.projectId) q.set('projectId', opts.projectId);
  if (opts?.fromMonth) q.set('from', opts.fromMonth);
  if (opts?.toMonth) q.set('to', opts.toMonth);
  const res = await fetch(`/api/admin/financials/overview?${q}`, {
    headers: adminHeaders(password),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    overview?: FinanceOverview;
    fx?: Record<string, number>;
    adsense?: AdsenseDashboard;
  };
}

export async function exportFinanceCsv(
  password: string,
  opts?: { projectId?: string; fromMonth?: string; toMonth?: string }
) {
  const q = new URLSearchParams({ view: 'export' });
  if (opts?.projectId) q.set('projectId', opts.projectId);
  if (opts?.fromMonth) q.set('from', opts.fromMonth);
  if (opts?.toMonth) q.set('to', opts.toMonth);
  const res = await fetch(`/api/admin/financials/export?${q}`, {
    headers: adminHeaders(password),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return res.text();
}

export async function updateFinanceSettings(
  password: string,
  body: {
    taxRatePct?: number;
    stockAllocationPct?: number;
    allocationEnabled?: boolean;
    avgUnitRevenueCents?: number;
    taxRegions?: { US?: number; EU?: number; CA?: number };
  }
) {
  const res = await fetch('/api/admin/financials/settings', {
    method: 'POST',
    headers: adminHeaders(password, true),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; settings?: Record<string, unknown> };
}

export async function runFinanceAllocation(password: string) {
  const res = await fetch('/api/admin/financials/allocate', {
    method: 'POST',
    headers: adminHeaders(password, true),
    body: '{}',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok?: boolean;
    skipped?: boolean;
    reason?: string;
    transfers?: Array<{ from: string; to: string; amountCents: number }>;
  };
}

export async function requestAdminPasswordReset() {
  const res = await fetch('/api/admin/password-reset/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean; emailed?: boolean; hint?: string; expiresInMinutes?: number };
}

export async function confirmAdminPasswordReset(code: string, newPassword: string) {
  const res = await fetch('/api/admin/password-reset/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, newPassword }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok?: boolean };
}

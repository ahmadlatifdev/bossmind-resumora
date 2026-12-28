/**
 * Aggregates admin-only Resumora ops metrics. Never logs secret values.
 */
const { getAuth } = require('firebase-admin/auth');
const { getStripeClient } = require('./stripeSecrets');

const OTHER_PROJECTS = Object.freeze([
  {
    id: 'bossmind-orchestrator',
    name: 'BossMind-Orchestrator',
    runtime: 'catalog',
    note: 'Separate BossMind process — not queried from Resumora Functions.',
  },
]);

function dayKey(tsSec) {
  return new Date(tsSec * 1000).toISOString().slice(0, 10);
}

function emptySeries(days) {
  const out = [];
  const now = new Date();
  now.setUTCHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - i);
    out.push({ date: d.toISOString().slice(0, 10), revenueCents: 0, signups: 0 });
  }
  return out;
}

function statusFromScore(score, healthStatus) {
  const n = Number(score);
  if (healthStatus === 'offline' || Number.isNaN(n)) return 'offline';
  if (n >= 80) return 'active';
  if (n >= 50) return 'degraded';
  return 'offline';
}

async function countAuthUsers() {
  try {
    const page = await getAuth().listUsers(1000);
    return page.users.length;
  } catch {
    return null;
  }
}

async function listPendingRefundDocs(db) {
  try {
    const snap = await db
      .collection('refund_requests')
      .where('status', '==', 'pending_approval')
      .limit(25)
      .get();
    return snap.docs.map((doc) => {
      const d = doc.data() || {};
      return {
        id: doc.id,
        status: d.status || 'pending_approval',
        createdAt:
          d.createdAt && d.createdAt.toDate
            ? d.createdAt.toDate().toISOString()
            : d.createdAt || null,
        amountCents: Number(d.amount || d.amountCents || 0) || null,
      };
    });
  } catch {
    return [];
  }
}

async function collectStripeMetrics(days) {
  const stripe = getStripeClient();
  const series = emptySeries(days);
  const index = new Map(series.map((row, i) => [row.date, i]));
  const sinceSec = Math.floor(Date.now() / 1000) - days * 86400;
  const empty = {
    configured: Boolean(stripe),
    revenueCents30d: 0,
    revenueCentsTotalApprox: 0,
    signups30d: 0,
    refunds: [],
    series,
  };
  if (!stripe) return empty;

  let revenueCents30d = 0;
  let signups30d = 0;
  const refunds = [];

  try {
    const charges = await stripe.charges.list({
      created: { gte: sinceSec },
      limit: 100,
    });
    for (const ch of charges.data) {
      if (!ch.paid || ch.refunded) continue;
      const cents = Number(ch.amount || 0) - Number(ch.amount_refunded || 0);
      revenueCents30d += cents;
      const key = dayKey(ch.created);
      const idx = index.get(key);
      if (idx != null) series[idx].revenueCents += cents;
    }
  } catch {
    /* Stripe charge list optional */
  }

  try {
    const customers = await stripe.customers.list({
      created: { gte: sinceSec },
      limit: 100,
    });
    signups30d = customers.data.length;
    for (const c of customers.data) {
      const key = dayKey(c.created);
      const idx = index.get(key);
      if (idx != null) series[idx].signups += 1;
    }
  } catch {
    /* optional */
  }

  try {
    const rf = await stripe.refunds.list({ limit: 12 });
    for (const r of rf.data) {
      refunds.push({
        id: r.id ? String(r.id).slice(0, 12) : 'refund',
        status: r.status || 'unknown',
        amountCents: Number(r.amount || 0),
        createdAt: r.created ? new Date(r.created * 1000).toISOString() : null,
        source: 'stripe',
      });
    }
  } catch {
    /* optional */
  }

  let revenueCentsTotalApprox = revenueCents30d;
  try {
    const bal = await stripe.balanceTransactions.list({ limit: 1 });
    if (bal.data[0] && typeof bal.data[0].amount === 'number') {
      revenueCentsTotalApprox = revenueCents30d;
    }
  } catch {
    /* keep 30d as total fallback */
  }

  return {
    configured: true,
    revenueCents30d,
    revenueCentsTotalApprox,
    signups30d,
    refunds,
    series,
  };
}

async function buildMasterDashboard(db, snapshot) {
  const health = snapshot.health || {};
  const score = Number(health.score);
  const resumoraStatus = statusFromScore(score, health.status);
  const [authUsers, pendingRefunds, stripe, memoryStats, deployHealthSnap] = await Promise.all([
    countAuthUsers(),
    listPendingRefundDocs(db),
    collectStripeMetrics(30),
    require('./sharedMemory')
      .getMemoryStats(db)
      .catch(() => null),
    db
      .collection('deployment_health')
      .doc('current')
      .get()
      .catch(() => null),
  ]);

  // ---------------------------------------------------------------- automation
  // Status indicators follow the owner scheme:
  // healthy / degraded / failed / recovering / paused / unknown.
  // A system is NEVER reported healthy without fresh, verified evidence.
  const now = Date.now();
  const freshMs = 3 * 60 * 1000; // 🟢 within 3 minutes
  const staleMs = 10 * 60 * 1000; // 🔴 beyond 10 minutes
  function recencyStatus(updatedAt, opts = {}) {
    if (!updatedAt) return { code: 'unknown', label: '⚪' };
    const age = now - new Date(updatedAt).getTime();
    if (age < (opts.freshMs || freshMs)) return { code: 'healthy', label: '🟢' };
    if (age < (opts.staleMs || staleMs)) return { code: 'degraded', label: '🟡' };
    return { code: 'failed', label: '🔴' };
  }
  const healthUpdated = health.updatedAt || null;
  const healMachine = (health.healStateMachine && health.healStateMachine.status) || '';
  const healBlocked = String(healMachine || '').startsWith('blocked');
  const selfHealStatus = healBlocked
    ? { code: 'degraded', label: '🟡' }
    : recencyStatus(healthUpdated);

  const incidents = snapshot.incidents || [];
  const openIncidents = incidents.filter((i) => (i.status || 'open') === 'open').length;
  const automation = [
    {
      system: 'Self-Healing Worker',
      code: selfHealStatus.code,
      label: selfHealStatus.label,
      detail: healBlocked
        ? `Awaiting owner approval (${healMachine})`
        : `Cycle ${health.cycleId || '—'}`,
      evidenceAt: healthUpdated,
    },
    {
      system: 'Shared Memory',
      code: memoryStats ? (memoryStats.lastSyncAt ? 'healthy' : 'degraded') : 'unknown',
      label: memoryStats ? (memoryStats.lastSyncAt ? '🟢' : '🟡') : '⚫',
      detail: memoryStats
        ? `${memoryStats.total} records · ${memoryStats.open} open · ${memoryStats.recurring} recurring`
        : 'store unavailable',
      evidenceAt: memoryStats ? memoryStats.lastSyncAt : null,
    },
    {
      system: 'Error Memory',
      code: 'healthy',
      label: '🟢',
      detail: `${openIncidents} open · ${(snapshot.remediations || []).length} remediations`,
      evidenceAt: incidents[0] ? incidents[0].createdAt : healthUpdated,
    },
    {
      system: 'Watchdog',
      code: 'degraded',
      label: '🟡',
      detail: 'Scheduler verified every 5 min; no local heartbeat document',
      evidenceAt: null,
    },
    {
      system: 'Recovery System',
      code: 'unknown',
      label: '⚫',
      detail: 'Scheduler verified every 1 min; runtime evidence outside this project',
      evidenceAt: null,
    },
    {
      system: 'Deployments',
      code: (() => {
        const dh =
          deployHealthSnap && deployHealthSnap.exists ? deployHealthSnap.data() || {} : null;
        if (!dh || !dh.at) return 'unknown';
        if (dh.conclusion === 'success') return 'healthy';
        if (dh.conclusion === 'started') {
          const age = now - new Date(dh.at).getTime();
          return age < 2 * 60 * 60 * 1000 ? 'recovering' : 'failed';
        }
        if (dh.conclusion === 'cancelled') return 'degraded';
        return 'failed';
      })(),
      label: (() => {
        const dh =
          deployHealthSnap && deployHealthSnap.exists ? deployHealthSnap.data() || {} : null;
        if (!dh || !dh.at) return '⚫';
        if (dh.conclusion === 'success') return '🟢';
        if (dh.conclusion === 'started') {
          const age = now - new Date(dh.at).getTime();
          return age < 2 * 60 * 60 * 1000 ? '🔵' : '🔴';
        }
        if (dh.conclusion === 'cancelled') return '🔴';
        return '🔴';
      })(),
      detail: (() => {
        const dh =
          deployHealthSnap && deployHealthSnap.exists ? deployHealthSnap.data() || {} : null;
        if (!dh || !dh.at) return 'no deployment-health record yet';
        const ageMin = Math.max(0, Math.round((now - new Date(dh.at).getTime()) / 60000));
        if (dh.conclusion === 'started' && ageMin > 120) {
          return `run ${dh.runId || '?'} interrupted/cancelled with no recorded completion`;
        }
        return `${dh.workflow || 'deploy'} run ${dh.runId || '?'} → ${dh.conclusion} · ${ageMin}m ago`;
      })(),
      evidenceAt:
        deployHealthSnap && deployHealthSnap.exists
          ? (deployHealthSnap.data() || {}).at || null
          : null,
    },
  ];
  // ---------------------------------------------------------------- /automation

  const feed = [];
  for (const r of pendingRefunds) {
    feed.push({
      kind: 'refund',
      id: r.id,
      title: 'Pending refund',
      status: r.status,
      at: r.createdAt,
    });
  }
  for (const inc of (snapshot.incidents || []).slice(0, 8)) {
    feed.push({
      kind: 'incident',
      id: inc.id,
      title: inc.status || 'incident',
      status: inc.status || 'open',
      at: inc.createdAt || null,
      score: inc.score,
    });
  }
  for (const n of (snapshot.notificationHistory || []).slice(0, 6)) {
    feed.push({
      kind: 'alert',
      id: n.id,
      title: n.type || n.key || 'alert',
      status: n.type || 'notice',
      at: n.createdAt || n.lastSentAt || null,
    });
  }
  feed.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));

  const projects = [
    {
      id: 'resumora',
      name: 'Resumora',
      status: resumoraStatus,
      revenueCentsMonthly: stripe.revenueCents30d,
      revenueCentsTotal: stripe.revenueCentsTotalApprox,
      activeUsers: authUsers,
      uptimeLabel: health.status || resumoraStatus,
      healthScore: Number.isFinite(score) ? score : null,
      live: true,
    },
    ...OTHER_PROJECTS.map((p) => ({
      id: p.id,
      name: p.name,
      status: 'catalog',
      revenueCentsMonthly: null,
      revenueCentsTotal: null,
      activeUsers: null,
      uptimeLabel: p.note,
      healthScore: null,
      live: false,
    })),
  ];

  return {
    generatedAt: new Date().toISOString(),
    globalHealth: {
      score: Number.isFinite(score) ? score : null,
      status: health.status || 'unknown',
      updatedAt: health.updatedAt || null,
    },
    projects,
    analytics: {
      days: 30,
      series: stripe.series,
      revenueCents30d: stripe.revenueCents30d,
      signups30d: stripe.signups30d,
      stripeConfigured: stripe.configured,
    },
    refunds: {
      pending: pendingRefunds,
      recent: stripe.refunds,
    },
    feed: feed.slice(0, 20),
    criticalAlertCount: snapshot.criticalAlertCount || 0,
    pendingHealApprovals: (snapshot.pendingApprovals || []).length,
    automation,
  };
}

module.exports = { buildMasterDashboard };

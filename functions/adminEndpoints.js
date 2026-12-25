/**
 * Admin health + system manual HTTP/scheduled endpoints.
 */
const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const selfHeal = require('./selfHeal');
const systemManual = require('./systemManual');
const { stripeWebhookSecrets, getStripeClient } = require('./lib/stripeSecrets');
const hermes = require('./lib/hermesClient');
const { getMasterDashboardData } = require('./getMasterDashboardData');
const {
  listMasterProjects,
  getProjectContext,
  setMasterProjectStatus,
  setOwnerProjectStatus,
  setOwnerProjectsStatusBatch,
  upsertOwnerProject,
  deleteOwnerProject,
  ownerGlobalHealthCheck,
  CANONICAL_PROJECTS,
} = require('./lib/projectRegistry');
const { routeTool, runSkill } = require('./lib/toolRouter');
const { callGeminiChat } = require('./lib/geminiChat');
const {
  assertAdminAccess,
  assertOwnerAccess,
  assertHardLockAccess,
  requestAdminPasswordReset,
  confirmAdminPasswordReset,
} = require('./lib/adminGateAuth');
const harnessTasks = require('./lib/harnessTasks');
const adminChatThreads = require('./lib/adminChatThreads');
const { handleGitHubWebhook } = require('./lib/githubWebhook');
const {
  buildFinancialDashboard,
  buildFinanceOverview,
  overviewToCsv,
  writeFinanceSettings,
  getFxRates,
  listLedger,
} = require('./lib/financeLedger');
const { runDailyStockAllocation } = require('./lib/financeAllocation');
const adsenseMonetization = require('./lib/adsenseMonetization');
const brocOps = require('./lib/brocOps');
const { logAudit } = require('./lib/auditLog');
const { clientIp } = require('./lib/rateLimit');
const {
  budgetStatus,
  validateSplit,
  computeGoogleAdsFinance,
  GOOGLE_ADS_PROMO_STATUSES,
} = require('./lib/adsGuardrail');
const {
  syncGoogleAdsProtection,
  setOwnerManualPause,
  APPROVED_MAX_DAILY_BUDGET_CAD,
} = require('./lib/googleAdsController');
const {
  isGlobalSafetyHoldActive,
  getSafetyControl,
  setGlobalEmergencyStop,
  setPlatformSafetyRelease,
} = require('./lib/adSafetyLock');
const {
  syncCentralAdvertisingFund,
  runAdvertisingWatchdog,
  verifyAndRecordGooglePause,
  CENTRAL_DOC,
} = require('./lib/advertisingFund');
const { forwardVerifiedPurchaseToMetaCapi } = require('./lib/metaCapi');
const {
  ensureWebsiteDataset,
  getMetaIntegrationConfig,
  verifyWhatsAppMessaging,
  verifyThreadsAccount,
  discoverMetaIntegrations,
} = require('./lib/metaIntegrations');
const { resolveSecretsIntoEnv } = require('./lib/runtimeSecrets');

const geminiApiKey = defineSecret('GEMINI_API_KEY');
const adminRefundPassword = defineSecret('ADMIN_REFUND_PASSWORD');
// Level 2 / Level 3 credentials are INDEPENDENT of the Level 1 admin password, so
// compromising ADMIN_REFUND_PASSWORD (or its env/Firestore fallbacks) cannot reach
// owner operations (Level 2) or enter/exit quarantine (Level 3).
const ownerPassword = defineSecret('OWNER_PASSWORD');
const hardLockPassword = defineSecret('HARD_LOCK_PASSWORD');
const resendApiKey = defineSecret('RESEND_API_KEY');

const db = getFirestore();
try {
  db.settings({ ignoreUndefinedProperties: true });
} catch {
  /* settings already applied (e.g. via functions/index.js) */
}

function readAdminPassword() {
  return (
    process.env.ADMIN_REFUND_PASSWORD ||
    process.env.ADMIN_PASSWORD ||
    process.env.SELF_HEAL_ADMIN_PASSWORD ||
    ''
  );
}

/** Owner console: OWNER_PASSWORD only (independent of the Level 1 admin password). */
function readOwnerPassword() {
  return String(process.env.OWNER_PASSWORD || '').trim();
}

/** Hard Lock: HARD_LOCK_PASSWORD only (independent of both Admin and Owner). */
function readHardLockPassword() {
  return String(process.env.HARD_LOCK_PASSWORD || '').trim();
}

function adminCors(res, req) {
  const origin = String((req && req.get && req.get('origin')) || '');
  const allowed = new Set([
    'https://resumora.net',
    'https://www.resumora.net',
    'https://client-resumora-live.web.app',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);
  const allow = allowed.has(origin) ? origin : 'https://resumora.net';
  res.set('Access-Control-Allow-Origin', allow);
  res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Password');
  res.set('Vary', 'Origin');
}

function parseBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  return body || {};
}

/** Build a redacted, non-blocking audit entry from a request + result metadata. */
function auditEntry(
  req,
  {
    actorLevel = 'admin',
    endpoint,
    action,
    targetId = '',
    summary = '',
    success = true,
    errorCode = '',
  }
) {
  return {
    actorLevel,
    endpoint,
    action,
    targetId,
    summary,
    ip: clientIp(req),
    userAgent: String((req && req.get && req.get('user-agent')) || '').slice(0, 200),
    success,
    errorCode,
    requestId: String((req && req.get && req.get('x-request-id')) || '').slice(0, 80),
  };
}

const adminHttpOpts = {
  region: 'us-central1',
  cors: false,
  timeoutSeconds: 120,
  memory: '512MiB',
  // Do not set invoker: 'public' — org policy blocks Cloud Run setIamPolicy(allUsers).
  // CI applies --no-invoker-iam-check (run.googleapis.com/invoker-iam-disabled: 'true').
  secrets: [
    geminiApiKey,
    adminRefundPassword,
    ownerPassword,
    hardLockPassword,
    resendApiKey,
    ...stripeWebhookSecrets,
  ],
  // Permanent zero-touch gate (ops may still remount via gcloud; Safe Mode still blocks shell ACK).
  environmentVariables: {
    SELF_HEAL_ALLOW_GCLOUD: 'true',
    SELF_HEAL_ALLOW_AUTO_ACK: 'true',
    CHECKOUT_SESSION_PREFIX: 'cs_live_',
  },
};

function registerAdminEndpoints(exportsObj) {
  exportsObj.getSystemHealth = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const snapshot = await selfHeal.getHealthSnapshot(db);
      const documentation = await systemManual.getDocumentationStatus(db);
      await logAudit(
        db,
        auditEntry(req, {
          endpoint: 'getSystemHealth',
          action: 'read',
          summary: 'system health read',
        })
      );
      res.status(200).json({ ...snapshot, documentation });
    } catch (err) {
      const code = err.statusCode || 500;
      await logAudit(
        db,
        auditEntry(req, {
          endpoint: 'getSystemHealth',
          action: 'read',
          summary: 'system health read',
          success: false,
          errorCode: String(code),
        })
      );
      res.status(code).json({ error: err.message || 'Health load failed' });
    }
  });

  exportsObj.runSystemHealth = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const summary = await selfHeal.runSelfHealCycle(db, getStripeClient(), { trigger: 'manual' });
      await logAudit(
        db,
        auditEntry(req, {
          endpoint: 'runSystemHealth',
          action: 'run_self_heal',
          summary: 'manual self-heal cycle',
        })
      );
      res.status(200).json(summary);
    } catch (err) {
      const code = err.statusCode || 500;
      await logAudit(
        db,
        auditEntry(req, {
          endpoint: 'runSystemHealth',
          action: 'run_self_heal',
          summary: 'manual self-heal cycle',
          success: false,
          errorCode: String(code),
        })
      );
      res.status(code).json({ error: err.message || 'Self-heal cycle failed' });
    }
  });

  exportsObj.decideSystemHeal = onRequest(
    { ...adminHttpOpts, timeoutSeconds: 30, memory: '256MiB' },
    async (req, res) => {
      adminCors(res, req);
      if (req.method === 'OPTIONS') {
        res.status(204).send('');
        return;
      }
      if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
      }
      try {
        await assertAdminAccess(req, db, readAdminPassword());
        const body = parseBody(req);
        const approvalId = String(body.approvalId || body.id || '').trim();
        const decision = String(body.decision || '').toLowerCase();
        if (!approvalId || !['approve', 'reject'].includes(decision)) {
          res.status(400).json({ error: 'approvalId and decision (approve|reject) required' });
          return;
        }
        const out = await selfHeal.decideApproval(db, {
          approvalId,
          decision,
          note: body.note || '',
        });
        res.status(200).json(out);
      } catch (err) {
        const code = err.statusCode || 500;
        res.status(code).json({ error: err.message || 'Decide failed' });
      }
    }
  );

  /** Zero-touch: bulk-approve pending heal tickets when SELF_HEAL_ALLOW_GCLOUD|AUTO_ACK is set. */
  exportsObj.autoAckSystemHeal = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const body = parseBody(req);
      const out = await selfHeal.bulkAutoApprovePending(db, {
        limit: Number(body.limit) || 25,
        note: String(body.note || 'api_auto_ack').slice(0, 80),
      });
      res.status(200).json({ ok: true, autoAckEnabled: selfHeal.isAutoAckEnabled(), ...out });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Auto-ACK failed' });
    }
  });

  exportsObj.getMasterDashboard = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const snapshot = await selfHeal.getHealthSnapshot(db);
      const dashboard = {
        ...(await getMasterDashboardData(db, snapshot)),
        adsense: adsenseMonetization.getAdsenseMonetizationStatus(),
      };
      await logAudit(
        db,
        auditEntry(req, {
          endpoint: 'getMasterDashboard',
          action: 'read',
          summary: 'master dashboard read',
        })
      );
      res.status(200).json({ ok: true, dashboard });
    } catch (err) {
      const code = err.statusCode || 500;
      await logAudit(
        db,
        auditEntry(req, {
          endpoint: 'getMasterDashboard',
          action: 'read',
          summary: 'master dashboard read',
          success: false,
          errorCode: String(code),
        })
      );
      res.status(code).json({ error: err.message || 'Master dashboard failed' });
    }
  });

  exportsObj.getAdminAuditLogs = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
      let query = db.collection('admin_audit').orderBy('createdAt', 'desc').limit(limit);
      const startAfter = String(req.query.startAfter || '').trim();
      if (startAfter) {
        const cursor = await db.collection('admin_audit').doc(startAfter).get();
        if (cursor.exists) query = query.startAfter(cursor);
      }
      const snap = await query.get();
      const entries = snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
      res.status(200).json({ ok: true, entries, count: entries.length });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Audit log load failed' });
    }
  });

  exportsObj.getAdsGuardrailStatus = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const asOf = new Date().toISOString().slice(0, 10);
      const collection = db.collection('ads_guardrails');
      const [
        snap,
        settingsSnap,
        accountingSnap,
        liveStateSnap,
        controlSnap,
        safetySnap,
        centralSnap,
      ] = await Promise.all([
        collection.where('date', '<=', asOf).orderBy('date', 'desc').limit(31).get(),
        collection.doc('settings').get(),
        collection.doc('google_ads_accounting').get(),
        collection.doc('google_ads_live_state').get(),
        collection.doc('google_ads_control').get(),
        collection.doc('global_safety_control').get(),
        collection.doc(CENTRAL_DOC).get(),
      ]);
      const days = snap.docs.map((d) => d.data());
      const settings = settingsSnap.data() || {};
      const guard = budgetStatus(settings, days, asOf);
      const accounting = accountingSnap.exists ? accountingSnap.data() || {} : {};
      const liveState = liveStateSnap.exists ? liveStateSnap.data() || {} : null;
      const control = controlSnap.exists ? controlSnap.data() || {} : {};
      const safetyControl = safetySnap.exists ? safetySnap.data() || {} : null;
      const safetyHoldActive = isGlobalSafetyHoldActive(safetyControl);
      const centralFund = centralSnap.exists ? centralSnap.data() || null : null;
      let usdCadRate = 0;
      try {
        const rates = await getFxRates();
        usdCadRate = Number(rates && rates.CAD) || 0;
      } catch {
        usdCadRate = 0;
      }
      const googleAds = computeGoogleAdsFinance({
        netUsd: Number(guard.monthlyNetUsd) || 0,
        usdCadRate,
        promoCredit: accounting.promoCredit || null,
        monthSpendCad: accounting.monthSpendCad || 0,
        todaySpendCad: accounting.spendDayKey === asOf ? accounting.todaySpendCad || 0 : 0,
        outstandingLiabilitiesCad: accounting.outstandingLiabilitiesCad || 0,
        sharedGoogleEffectiveUsd: Number(guard.googleEffective) || 0,
        dayKey: asOf,
        explicitPause:
          accounting.paused === true || control.ownerManualPause === true || safetyHoldActive,
        settings: { minCampaignDailyBudgetCad: accounting.minCampaignDailyBudgetCad },
      });
      const effectiveGoogleAllowanceCad =
        googleAds.paused || safetyHoldActive
          ? 0
          : Math.min(APPROVED_MAX_DAILY_BUDGET_CAD, googleAds.effectiveDailyBudgetCad);
      res.status(200).json({
        ok: true,
        ...guard,
        hardCeiling: guard.hardCeilingUsd,
        ownerFundedSince: settings.ownerFundedSince || null,
        configuredSplit: settings.channelSplit || null,
        today: days[0]?.date === asOf ? days[0] : null,
        guard,
        googleAds,
        googleAdsEffectiveDailyBudgetCad: effectiveGoogleAllowanceCad,
        googleAdsPaused: googleAds.paused || control.ownerManualPause === true || safetyHoldActive,
        googleAdsLive: liveState,
        googleAdsControl: {
          ownerManualPause: control.ownerManualPause === true,
          ownerManualPauseReason: control.ownerManualPauseReason || '',
          ownerManualPauseUpdatedAt: control.ownerManualPauseUpdatedAt || null,
        },
        googleAdsConnectionStatus:
          liveState && liveState.connectionStatus ? liveState.connectionStatus : 'NOT_SYNCHRONIZED',
        globalSafetyControl: safetyControl,
        safetyHoldActive,
        globalEmergencyStop: Boolean(safetyControl && safetyControl.globalEmergencyStop),
        advertisingFund: centralFund,
        lastRun: days[0]?.computed_at || null,
      });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Guardrail status failed' });
    }
  });

  exportsObj.setAdsHardCeiling = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      assertOwnerAccess(req, readOwnerPassword());
      const body = parseBody(req);
      const ceiling = Number(body.hardCeilingUsd);
      if (!Number.isFinite(ceiling) || ceiling < 0) {
        res.status(400).json({ error: 'hardCeilingUsd must be a non-negative number' });
        return;
      }
      await db
        .collection('ads_guardrails')
        .doc('settings')
        .set(
          { hardCeilingUsd: ceiling, updatedAt: FieldValue.serverTimestamp(), updatedBy: 'owner' },
          { merge: true }
        );
      await logAudit(
        db,
        auditEntry(req, {
          actorLevel: 'owner',
          endpoint: 'setAdsHardCeiling',
          action: 'update',
          summary: `ads hard ceiling -> $${ceiling}`,
        })
      );
      res.status(200).json({
        ok: true,
        hardCeilingUsd: ceiling,
        hardCeilingCurrency: 'USD',
        hardCeilingScope: 'shared_daily_all_channels',
        metaLifetimeCeilingCad: 10,
        note: 'hardCeilingUsd is the shared USD DAILY ceiling across combined channels; the Meta lifetime ceiling is a separate fixed CA$10 limit and is not affected by this setting.',
      });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Set hard ceiling failed' });
    }
  });

  // Owner-only, audited changes. No external campaign or billing actions.
  exportsObj.setAdsFundingMode = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      assertOwnerAccess(req, readOwnerPassword());
      const body = parseBody(req);
      const patch = {};

      if (body.fundingMode !== undefined) {
        const mode = String(body.fundingMode || '').trim();
        if (mode !== 'net20' && mode !== 'owner_funded') {
          res.status(400).json({ error: 'fundingMode must be "net20" or "owner_funded"' });
          return;
        }
        patch.fundingMode = mode;
      }
      if (body.externalDailyBudgetUsd !== undefined) {
        const ext = Number(body.externalDailyBudgetUsd);
        if (!Number.isFinite(ext) || ext < 0) {
          res.status(400).json({ error: 'externalDailyBudgetUsd must be a non-negative number' });
          return;
        }
        patch.externalDailyBudgetUsd = ext;
      }
      if (body.hardCeilingUsd !== undefined) {
        const ceiling = Number(body.hardCeilingUsd);
        if (!Number.isFinite(ceiling) || ceiling < 0) {
          res.status(400).json({ error: 'hardCeilingUsd must be a non-negative number' });
          return;
        }
        patch.hardCeilingUsd = ceiling;
      }
      for (const field of [
        'paused',
        'linkedinEnabled',
        'tiktokEnabled',
        'tiktokApproved',
        'tiktokProfileLive',
      ]) {
        if (body[field] === undefined) continue;
        if (typeof body[field] !== 'boolean') {
          res.status(400).json({ error: field + ' must be boolean' });
          return;
        }
        patch[field] = body[field];
      }
      if (body.channelSplit !== undefined) {
        try {
          patch.channelSplit = validateSplit(body.channelSplit);
        } catch {
          res.status(400).json({ error: 'Invalid channelSplit fractions' });
          return;
        }
      }
      if (Object.keys(patch).length === 0) {
        res.status(400).json({ error: 'No funding settings provided' });
        return;
      }
      const safety = await getSafetyControl(db);
      if (
        isGlobalSafetyHoldActive(safety) &&
        (patch.fundingMode === 'owner_funded' ||
          patch.paused === false ||
          (patch.externalDailyBudgetUsd !== undefined && patch.externalDailyBudgetUsd > 0))
      ) {
        res.status(409).json({
          error:
            'Global paid-advertising safety hold is active (SETUP_SAFETY_HOLD); activation/funding changes are blocked.',
        });
        return;
      }

      const ref = db.collection('ads_guardrails').doc('settings');
      const applied = await db.runTransaction(async (tx) => {
        const current = (await tx.get(ref)).data() || {};
        const changes = { ...patch };
        // Never reset the original bootstrap date on a pause, retry or mode change.
        if (changes.fundingMode === 'owner_funded' && !current.ownerFundedSince) {
          changes.ownerFundedSince = new Date().toISOString().slice(0, 10);
        }
        // Replace only supplied fields, including the whole split map (no stale nested keys).
        tx.set(
          ref,
          { ...changes, updatedAt: FieldValue.serverTimestamp(), updatedBy: 'owner' },
          { mergeFields: [...Object.keys(changes), 'updatedAt', 'updatedBy'] }
        );
        return changes;
      });
      const summaryParts = Object.entries(applied).map(
        ([key, value]) => key + '=' + JSON.stringify(value)
      );
      await logAudit(
        db,
        auditEntry(req, {
          actorLevel: 'owner',
          endpoint: 'setAdsFundingMode',
          action: 'update',
          summary: `ads funding settings -> ${summaryParts.join(' ')}`,
        })
      );
      res.status(200).json({ ok: true, settings: applied });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Set ads funding mode failed' });
    }
  });

  /**
   * Owner accounting for Google Ads CAD funding controls (audited):
   * verified promotional credit, month/today spend, outstanding liabilities,
   * min campaign daily budget, day key, explicit pause. Never activates ads;
   * getAdsGuardrailStatus recomputes pause/resume automatically.
   */
  exportsObj.setGoogleAdsAccounting = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      assertOwnerAccess(req, readOwnerPassword());
      const body = parseBody(req);
      const patch = {};
      const auditParts = [];

      if (body.promoCredit !== undefined) {
        const input = body.promoCredit;
        if (!input || typeof input !== 'object' || Array.isArray(input)) {
          res.status(400).json({ error: 'promoCredit must be an object' });
          return;
        }
        const promo = {};
        if (input.verified !== undefined) promo.verified = Boolean(input.verified);
        if (input.status !== undefined) {
          const status = String(input.status || '').toLowerCase();
          if (!GOOGLE_ADS_PROMO_STATUSES.includes(status)) {
            res.status(400).json({
              error: `promoCredit.status must be one of: ${GOOGLE_ADS_PROMO_STATUSES.join(', ')}`,
            });
            return;
          }
          promo.status = status;
        }
        if (input.currency !== undefined) {
          const currency = String(input.currency || '').toUpperCase();
          if (currency !== 'CAD' && currency !== 'USD') {
            res.status(400).json({ error: 'promoCredit.currency must be CAD or USD' });
            return;
          }
          promo.currency = currency;
        }
        const remainingRaw =
          input.remainingAmount !== undefined ? input.remainingAmount : input.remainingCad;
        if (remainingRaw !== undefined) {
          const remaining = Number(remainingRaw);
          if (!Number.isFinite(remaining) || remaining < 0) {
            res.status(400).json({ error: 'promoCredit.remainingAmount must be >= 0' });
            return;
          }
          promo.remainingAmount = remaining;
        }
        if (input.expiresAt !== undefined) {
          if (input.expiresAt === null || input.expiresAt === '') promo.expiresAt = null;
          else {
            const ms = Date.parse(String(input.expiresAt));
            if (!Number.isFinite(ms)) {
              res.status(400).json({ error: 'promoCredit.expiresAt must be a valid date or null' });
              return;
            }
            promo.expiresAt = new Date(ms).toISOString();
          }
        }
        if (input.source !== undefined) {
          promo.source = String(input.source || '').slice(0, 200);
        }
        patch.promoCredit = promo;
        auditParts.push(
          `promoCredit(verified=${Boolean(promo.verified)} status=${promo.status || 'kept'})`
        );
      }

      for (const key of [
        'monthSpendCad',
        'todaySpendCad',
        'outstandingLiabilitiesCad',
        'minCampaignDailyBudgetCad',
      ]) {
        if (body[key] !== undefined) {
          const n = Number(body[key]);
          if (!Number.isFinite(n) || n < 0) {
            res.status(400).json({ error: `${key} must be a non-negative number` });
            return;
          }
          patch[key] = n;
          auditParts.push(`${key}=${n}`);
        }
      }
      if (body.dayKey !== undefined || body.spendDayKey !== undefined) {
        const key = String(body.dayKey ?? body.spendDayKey ?? '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
          res.status(400).json({ error: 'dayKey must be YYYY-MM-DD' });
          return;
        }
        patch.spendDayKey = key;
        auditParts.push(`spendDayKey=${key}`);
      }
      if (body.paused !== undefined) {
        patch.paused = Boolean(body.paused);
        auditParts.push(`paused=${patch.paused}`);
      }
      if (Object.keys(patch).length === 0) {
        res.status(400).json({ error: 'No Google Ads accounting fields provided' });
        return;
      }

      const ref = db.collection('ads_guardrails').doc('google_ads_accounting');
      const existingSnap = await ref.get();
      const existing = existingSnap.exists ? existingSnap.data() || {} : {};
      const write = { ...patch, updatedBy: 'owner', updatedAt: FieldValue.serverTimestamp() };
      if (patch.promoCredit) {
        write.promoCredit = { ...(existing.promoCredit || {}), ...patch.promoCredit };
      }
      await ref.set(write, { merge: true });
      await logAudit(
        db,
        auditEntry(req, {
          actorLevel: 'owner',
          endpoint: 'setGoogleAdsAccounting',
          action: 'update',
          summary: `google ads accounting -> ${auditParts.join(' ')}`,
        })
      );
      const fresh = await ref.get();
      res.status(200).json({ ok: true, accounting: fresh.data() || patch });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Set Google Ads accounting failed' });
    }
  });

  /**
   * Owner-only global advertising emergency stop controls (audited).
   * action: "global_stop" | "clear_global_stop" | "platform_stop" | "clear_platform_stop"
   */
  exportsObj.advertisingFundControl = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      assertOwnerAccess(req, readOwnerPassword());
      const body = parseBody(req);
      const action = String(body.action || '')
        .trim()
        .toLowerCase();
      let result = null;
      if (action === 'global_stop') {
        result = await setGlobalEmergencyStop({
          db,
          stop: true,
          reason: body.reason || 'owner_global_emergency_stop',
        });
      } else if (action === 'clear_global_stop') {
        result = await setGlobalEmergencyStop({
          db,
          stop: false,
          reason: 'owner_cleared_global_stop',
        });
      } else if (action === 'platform_stop' || action === 'clear_platform_stop') {
        const platform = String(body.platform || '')
          .trim()
          .toLowerCase();
        if (
          ![
            'google_ads',
            'meta_ads',
            'linkedin_ads',
            'tiktok_ads',
            'bing_ads',
            'pinterest_ads',
          ].includes(platform)
        ) {
          res.status(400).json({
            error:
              'platform must be google_ads, meta_ads, linkedin_ads, tiktok_ads, bing_ads or pinterest_ads',
          });
          return;
        }
        result = await setGlobalEmergencyStop({
          db,
          stop: action === 'platform_stop',
          platform,
          reason: body.reason || 'owner_platform_emergency_stop',
        });
      } else if (action === 'approve_meta_launch') {
        // Explicit owner approval for exact expenditure + Meta-scoped safety release.
        const nowMs = Date.now();
        const exactExpenditureCad = Number(body.exactExpenditureCad);
        const lifetimeBudgetCad = Number(body.lifetimeBudgetCad ?? body.exactExpenditureCad);
        const endMs = Date.parse(String(body.endDate || ''));
        if (body.confirm !== true) {
          res.status(400).json({ error: 'confirm:true is required for owner approval' });
          return;
        }
        if (
          !Number.isFinite(exactExpenditureCad) ||
          exactExpenditureCad <= 0 ||
          exactExpenditureCad > 10 + 1e-9
        ) {
          res.status(400).json({
            error: 'exactExpenditureCad must be > 0 and <= CA$10 combined one-time maximum',
          });
          return;
        }
        if (
          !Number.isFinite(lifetimeBudgetCad) ||
          lifetimeBudgetCad <= 0 ||
          lifetimeBudgetCad > exactExpenditureCad + 1e-9
        ) {
          res.status(400).json({
            error: 'lifetimeBudgetCad must be > 0 and <= exactExpenditureCad',
          });
          return;
        }
        if (!Number.isFinite(endMs) || endMs <= nowMs) {
          res.status(400).json({ error: 'endDate must be a valid future date' });
          return;
        }
        const endDateIso = new Date(endMs).toISOString();
        const approvalId = `meta_owner_${nowMs}`;
        await db
          .collection('ads_guardrails')
          .doc('meta_ads_control')
          .set(
            {
              campaignApprovedByOwner: true,
              ownerApproval: {
                approved: true,
                exactExpenditureCad,
                lifetimeBudgetCad,
                endDate: endDateIso,
                campaignId: body.campaignId ? String(body.campaignId).slice(0, 120) : null,
                approvedAt: new Date(nowMs).toISOString(),
                approvedBy: 'owner',
                approvalId,
              },
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        await db
          .collection('ads_guardrails')
          .doc('meta_startup_funding')
          .set(
            {
              approvedByOwner: true,
              authorizedAmountCad: Math.min(exactExpenditureCad, 10),
              maxInitialDepositCad: 10,
              endDate: endDateIso,
              approvedAt: new Date(nowMs).toISOString(),
              ownerApprovalId: approvalId,
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        result = await setPlatformSafetyRelease({
          db,
          platform: 'meta_ads',
          released: true,
          approvedByOwner: true,
          exactExpenditureCad,
          nowMs,
        });
      } else if (action === 'verify_meta_account') {
        const nowMs = Date.now();
        const accountId = String(body.accountId || '').replace(/\D/g, '');
        const accountName = String(body.accountName || '')
          .trim()
          .slice(0, 160);
        const currency = String(body.accountCurrency || body.currency || '').toUpperCase();
        const minimumDailyBudgetCad = Number(body.minimumDailyBudgetCad);
        const taxesAndFeesCad = Number(body.taxesAndFeesCad);
        if (body.confirm !== true) {
          res.status(400).json({ error: 'confirm:true is required to verify the Meta account' });
          return;
        }
        if (!accountId) {
          res.status(400).json({ error: 'accountId numeric Meta ad account ID required' });
          return;
        }
        if (!['CAD', 'USD'].includes(currency)) {
          res.status(400).json({ error: 'accountCurrency must be CAD or USD' });
          return;
        }
        if (!Number.isFinite(minimumDailyBudgetCad) || minimumDailyBudgetCad <= 0) {
          res.status(400).json({ error: 'minimumDailyBudgetCad must be > 0' });
          return;
        }
        if (!Number.isFinite(taxesAndFeesCad) || taxesAndFeesCad < 0) {
          res.status(400).json({ error: 'taxesAndFeesCad must be >= 0' });
          return;
        }
        if (body.taxesAndFeesVerified !== true) {
          res.status(400).json({ error: 'taxesAndFeesVerified:true required after verification' });
          return;
        }
        await db
          .collection('ads_guardrails')
          .doc('meta_ads_control')
          .set(
            {
              accountVerifiedByOwner: true,
              verifiedAdAccountId: accountId,
              verifiedAdAccountName: accountName,
              verifiedAccountCurrency: currency,
              verifiedMinimumDailyBudgetCad: minimumDailyBudgetCad,
              accountVerifiedAt: new Date(nowMs).toISOString(),
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        await db
          .collection('ads_guardrails')
          .doc('meta_ads_accounting')
          .set(
            {
              accountId,
              accountName,
              accountCurrency: currency,
              minimumDailyBudgetCad,
              taxesAndFeesCad,
              taxesAndFeesVerified: true,
              verifiedAt: new Date(nowMs).toISOString(),
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        result = {
          accountVerifiedByOwner: true,
          verifiedAdAccountId: accountId,
          verifiedAdAccountName: accountName,
          verifiedAccountCurrency: currency,
          verifiedMinimumDailyBudgetCad: minimumDailyBudgetCad,
          taxesAndFeesCad,
          taxesAndFeesVerified: true,
        };
      } else if (action === 'verify_meta_tracking') {
        const nowMs = Date.now();
        if (body.confirm !== true) {
          res.status(400).json({ error: 'confirm:true is required to verify Meta tracking' });
          return;
        }
        if (
          body.metaPixelConfigured !== true ||
          body.metaCapiConfigured !== true ||
          body.purchaseTrackingVerified !== true ||
          body.metaConversionTrackingVerified !== true
        ) {
          res.status(400).json({
            error:
              'metaPixelConfigured, metaCapiConfigured, purchaseTrackingVerified and metaConversionTrackingVerified must all be true after live verification',
          });
          return;
        }
        await db
          .collection('ads_guardrails')
          .doc('meta_ads_accounting')
          .set(
            {
              metaPixelConfigured: true,
              metaCapiConfigured: true,
              purchaseTrackingVerified: true,
              metaConversionTrackingVerified: true,
              ...(body.pixelId ? { pixelId: String(body.pixelId).replace(/\D/g, '') } : {}),
              ...(body.datasetId ? { datasetId: String(body.datasetId).replace(/\D/g, '') } : {}),
              trackingVerifiedAt: new Date(nowMs).toISOString(),
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        result = {
          metaPixelConfigured: true,
          metaCapiConfigured: true,
          purchaseTrackingVerified: true,
          metaConversionTrackingVerified: true,
        };
      } else if (action === 'ensure_meta_dataset') {
        const nowMs = Date.now();
        if (body.confirm !== true) {
          res.status(400).json({ error: 'confirm:true is required to ensure the website dataset' });
          return;
        }
        const resolved = await resolveSecretsIntoEnv(process.env, [
          'META_ADS_ACCESS_TOKEN',
          'META_AD_ACCOUNT_ID',
          'META_PIXEL_ID',
          'META_DATASET_ID',
          'META_APP_ID',
          'META_APP_SECRET',
        ]);
        const cfg = getMetaIntegrationConfig(resolved.env);
        const dataset = await ensureWebsiteDataset({ config: cfg, allowCreate: true });
        if (dataset.ok && dataset.datasetId) {
          await db
            .collection('ads_guardrails')
            .doc('meta_ads_accounting')
            .set(
              {
                pixelId: String(dataset.datasetId),
                datasetId: String(dataset.datasetId),
                websiteDatasetName: dataset.datasetName || 'Resumora Website',
                metaPixelConfigured: true,
                datasetReconciledAt: new Date(nowMs).toISOString(),
                updatedAtIso: new Date(nowMs).toISOString(),
                updatedBy: 'owner',
              },
              { merge: true }
            );
        }
        result = {
          ...dataset,
          secretsResolved: resolved.resolved,
        };
      } else if (action === 'verify_whatsapp_messaging') {
        const nowMs = Date.now();
        const resolved = await resolveSecretsIntoEnv(process.env, [
          'WHATSAPP_BUSINESS_ACCOUNT_ID',
          'WHATSAPP_ACCESS_TOKEN',
          'META_APP_ID',
          'META_APP_SECRET',
        ]);
        const cfg = getMetaIntegrationConfig(resolved.env);
        const whatsapp = await verifyWhatsAppMessaging(cfg);
        await db
          .collection('ads_guardrails')
          .doc('meta_integration_state')
          .set(
            {
              whatsapp,
              whatsappCheckedAt: new Date(nowMs).toISOString(),
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        result = { ...whatsapp, secretsResolved: resolved.resolved };
      } else if (action === 'verify_threads_account') {
        const nowMs = Date.now();
        const resolved = await resolveSecretsIntoEnv(process.env, [
          'THREADS_ACCESS_TOKEN',
          'THREADS_USER_ID',
        ]);
        const cfg = getMetaIntegrationConfig(resolved.env);
        const threads = await verifyThreadsAccount(cfg);
        await db
          .collection('ads_guardrails')
          .doc('meta_integration_state')
          .set(
            {
              threads,
              threadsCheckedAt: new Date(nowMs).toISOString(),
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        result = { ...threads, secretsResolved: resolved.resolved };
      } else if (action === 'refresh_meta_integrations') {
        const nowMs = Date.now();
        const resolved = await resolveSecretsIntoEnv(process.env, [
          'META_ADS_ACCESS_TOKEN',
          'META_AD_ACCOUNT_ID',
          'META_PIXEL_ID',
          'META_DATASET_ID',
          'META_CAPI_TOKEN',
          'META_APP_ID',
          'META_APP_SECRET',
          'META_PAGE_ID',
          'FACEBOOK_PAGE_ID',
          'META_BUSINESS_ID',
          'META_GRAPH_API_VERSION',
          'WHATSAPP_BUSINESS_ACCOUNT_ID',
          'WHATSAPP_ACCESS_TOKEN',
          'WHATSAPP_VERIFY_TOKEN',
          'THREADS_ACCESS_TOKEN',
          'THREADS_USER_ID',
        ]);
        const integrations = await discoverMetaIntegrations({ env: resolved.env, nowMs });
        await db
          .collection('ads_guardrails')
          .doc('meta_integration_state')
          .set(
            {
              ...integrations,
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        result = { ...integrations, secretsResolved: resolved.resolved };
      } else if (action === 'revoke_meta_launch_approval') {
        const nowMs = Date.now();
        await db
          .collection('ads_guardrails')
          .doc('meta_ads_control')
          .set(
            {
              campaignApprovedByOwner: false,
              ownerApproval: {
                approved: false,
                revokedAt: new Date(nowMs).toISOString(),
                revokedBy: 'owner',
              },
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        await db
          .collection('ads_guardrails')
          .doc('meta_startup_funding')
          .set(
            {
              approvedByOwner: false,
              authorizedAmountCad: 0,
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        result = await setPlatformSafetyRelease({
          db,
          platform: 'meta_ads',
          released: false,
          approvedByOwner: true,
          nowMs,
        });
      } else if (action === 'approve_bing_launch' || action === 'approve_pinterest_launch') {
        const nowMs = Date.now();
        const isBing = action === 'approve_bing_launch';
        const platformId = isBing ? 'bing_ads' : 'pinterest_ads';
        const controlDoc = isBing ? 'bing_ads_control' : 'pinterest_ads_control';
        const exactExpenditureCad = Number(body.exactExpenditureCad);
        const lifetimeBudgetCad = Number(body.lifetimeBudgetCad ?? body.exactExpenditureCad);
        const endMs = body.endDate ? Date.parse(String(body.endDate)) : null;
        if (body.confirm !== true) {
          res.status(400).json({ error: 'confirm:true is required for owner approval' });
          return;
        }
        if (
          !Number.isFinite(exactExpenditureCad) ||
          exactExpenditureCad <= 0 ||
          exactExpenditureCad > 61 + 1e-9
        ) {
          res.status(400).json({
            error: 'exactExpenditureCad must be > 0 and <= CA$61 combined monthly ceiling',
          });
          return;
        }
        if (
          !Number.isFinite(lifetimeBudgetCad) ||
          lifetimeBudgetCad <= 0 ||
          lifetimeBudgetCad > exactExpenditureCad + 1e-9
        ) {
          res.status(400).json({
            error: 'lifetimeBudgetCad must be > 0 and <= exactExpenditureCad',
          });
          return;
        }
        if (body.endDate && (!Number.isFinite(endMs) || endMs <= nowMs)) {
          res.status(400).json({ error: 'endDate must be a valid future date when provided' });
          return;
        }
        const approvalId = `${isBing ? 'bing' : 'pinterest'}_owner_${nowMs}`;
        await db
          .collection('ads_guardrails')
          .doc(controlDoc)
          .set(
            {
              campaignApprovedByOwner: true,
              ownerApproval: {
                approved: true,
                exactExpenditureCad,
                lifetimeBudgetCad,
                endDate: body.endDate ? new Date(endMs).toISOString() : null,
                campaignId: body.campaignId ? String(body.campaignId).slice(0, 120) : null,
                approvedAt: new Date(nowMs).toISOString(),
                approvedBy: 'owner',
                approvalId,
              },
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        result = await setPlatformSafetyRelease({
          db,
          platform: platformId,
          released: true,
          approvedByOwner: true,
          exactExpenditureCad,
          nowMs,
        });
      } else if (action === 'verify_bing_account' || action === 'verify_pinterest_account') {
        const nowMs = Date.now();
        const isBing = action === 'verify_bing_account';
        const platformLabel = isBing ? 'Bing' : 'Pinterest';
        const controlDoc = isBing ? 'bing_ads_control' : 'pinterest_ads_control';
        const accountingDoc = isBing ? 'bing_ads_accounting' : 'pinterest_ads_accounting';
        const accountId = String(body.accountId || '').replace(/\D/g, '');
        const accountName = String(body.accountName || '')
          .trim()
          .slice(0, 160);
        const currency = String(body.accountCurrency || body.currency || '').toUpperCase();
        const minimumDailyBudgetCad = Number(body.minimumDailyBudgetCad);
        const taxesAndFeesCad = Number(body.taxesAndFeesCad);
        if (body.confirm !== true) {
          res
            .status(400)
            .json({ error: `confirm:true is required to verify the ${platformLabel} account` });
          return;
        }
        if (!accountId) {
          res
            .status(400)
            .json({ error: `accountId numeric ${platformLabel} ad account ID required` });
          return;
        }
        if (!['CAD', 'USD'].includes(currency)) {
          res.status(400).json({ error: 'accountCurrency must be CAD or USD' });
          return;
        }
        if (!Number.isFinite(minimumDailyBudgetCad) || minimumDailyBudgetCad <= 0) {
          res.status(400).json({ error: 'minimumDailyBudgetCad must be > 0' });
          return;
        }
        if (!Number.isFinite(taxesAndFeesCad) || taxesAndFeesCad < 0) {
          res.status(400).json({ error: 'taxesAndFeesCad must be >= 0' });
          return;
        }
        if (body.taxesAndFeesVerified !== true) {
          res.status(400).json({ error: 'taxesAndFeesVerified:true required after verification' });
          return;
        }
        await db
          .collection('ads_guardrails')
          .doc(controlDoc)
          .set(
            {
              accountVerifiedByOwner: true,
              verifiedAccountId: accountId,
              verifiedAdAccountName: accountName,
              verifiedAccountCurrency: currency,
              verifiedMinimumDailyBudgetCad: minimumDailyBudgetCad,
              accountVerifiedAt: new Date(nowMs).toISOString(),
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        await db
          .collection('ads_guardrails')
          .doc(accountingDoc)
          .set(
            {
              accountId,
              accountName,
              accountCurrency: currency,
              minimumDailyBudgetCad,
              taxesAndFeesCad,
              taxesAndFeesVerified: true,
              verifiedAt: new Date(nowMs).toISOString(),
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        result = {
          platform: isBing ? 'bing_ads' : 'pinterest_ads',
          accountVerifiedByOwner: true,
          verifiedAccountId: accountId,
          verifiedAdAccountName: accountName,
          verifiedAccountCurrency: currency,
          verifiedMinimumDailyBudgetCad: minimumDailyBudgetCad,
          taxesAndFeesCad,
          taxesAndFeesVerified: true,
        };
      } else if (action === 'verify_bing_tracking' || action === 'verify_pinterest_tracking') {
        const nowMs = Date.now();
        const isBing = action === 'verify_bing_tracking';
        const platformLabel = isBing ? 'Bing' : 'Pinterest';
        const accountingDoc = isBing ? 'bing_ads_accounting' : 'pinterest_ads_accounting';
        if (body.confirm !== true) {
          res
            .status(400)
            .json({ error: `confirm:true is required to verify ${platformLabel} tracking` });
          return;
        }
        const tagFlag = isBing ? body.bingUetTagConfigured : body.pinterestTagConfigured;
        const conversionFlag = isBing
          ? body.bingConversionTrackingVerified
          : body.pinterestConversionTrackingVerified;
        if (tagFlag !== true || body.purchaseTrackingVerified !== true || conversionFlag !== true) {
          res.status(400).json({
            error: isBing
              ? 'bingUetTagConfigured, purchaseTrackingVerified and bingConversionTrackingVerified must all be true after live verification'
              : 'pinterestTagConfigured, purchaseTrackingVerified and pinterestConversionTrackingVerified must all be true after live verification',
          });
          return;
        }
        const patch = {
          purchaseTrackingVerified: true,
          trackingVerifiedAt: new Date(nowMs).toISOString(),
          updatedAtIso: new Date(nowMs).toISOString(),
          updatedBy: 'owner',
        };
        if (isBing) {
          patch.bingUetTagConfigured = true;
          patch.bingPurchaseTrackingVerified = true;
          patch.bingConversionTrackingVerified = true;
        } else {
          patch.pinterestTagConfigured = true;
          patch.pinterestPurchaseTrackingVerified = true;
          patch.pinterestConversionTrackingVerified = true;
          if (body.pinterestCapiConfigured === true) patch.pinterestCapiConfigured = true;
        }
        await db.collection('ads_guardrails').doc(accountingDoc).set(patch, { merge: true });
        result = {
          platform: isBing ? 'bing_ads' : 'pinterest_ads',
          ...patch,
        };
      } else if (
        action === 'revoke_bing_launch_approval' ||
        action === 'revoke_pinterest_launch_approval'
      ) {
        const nowMs = Date.now();
        const isBing = action === 'revoke_bing_launch_approval';
        const platformId = isBing ? 'bing_ads' : 'pinterest_ads';
        const controlDoc = isBing ? 'bing_ads_control' : 'pinterest_ads_control';
        await db
          .collection('ads_guardrails')
          .doc(controlDoc)
          .set(
            {
              campaignApprovedByOwner: false,
              ownerApproval: {
                approved: false,
                revokedAt: new Date(nowMs).toISOString(),
                revokedBy: 'owner',
              },
              updatedAtIso: new Date(nowMs).toISOString(),
              updatedBy: 'owner',
            },
            { merge: true }
          );
        result = await setPlatformSafetyRelease({
          db,
          platform: platformId,
          released: false,
          approvedByOwner: true,
          nowMs,
        });
      } else {
        res.status(400).json({ error: 'Invalid action' });
        return;
      }
      const sync = await syncCentralAdvertisingFund({
        db,
        trigger: `admin_fund_${action}`,
        nowMs: Date.now(),
      });
      await verifyAndRecordGooglePause({ db });
      await logAudit(
        db,
        auditEntry(req, {
          actorLevel: 'owner',
          endpoint: 'advertisingFundControl',
          action,
          targetId: String(body.platform || 'all'),
          summary: `advertising fund control action=${action} platform=${body.platform || 'all'}`,
          success: true,
        })
      );
      res.status(200).json({
        ok: true,
        action,
        safetyControl: result,
        state: sync.state || null,
        skipped: sync.skipped || null,
      });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Advertising fund control failed' });
    }
  });

  /**
   * Owner-only live Google Ads controls (audited):
   *   action: "sync_now" | "emergency_pause" | "clear_manual_pause"
   * emergency_pause persists an owner manual pause that the scheduled
   * controller will NEVER auto-resume. Clearing manual pause is explicit.
   */
  exportsObj.googleAdsControl = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      assertOwnerAccess(req, readOwnerPassword());
      const body = parseBody(req);
      const action = String(body.action || '')
        .trim()
        .toLowerCase();
      if (!['sync_now', 'emergency_pause', 'clear_manual_pause'].includes(action)) {
        res.status(400).json({
          error: 'action must be sync_now, emergency_pause or clear_manual_pause',
        });
        return;
      }
      let manual = null;
      if (action === 'emergency_pause') {
        manual = await setOwnerManualPause({
          db,
          paused: true,
          reason: String(body.reason || 'owner_emergency_pause').slice(0, 200),
        });
      } else if (action === 'clear_manual_pause') {
        manual = await setOwnerManualPause({ db, paused: false, reason: 'owner_cleared_pause' });
      }
      const result = await syncGoogleAdsProtection({
        db,
        runId: `admin_${action}_${Date.now()}`,
      });
      await logAudit(
        db,
        auditEntry(req, {
          actorLevel: 'owner',
          endpoint: 'googleAdsControl',
          action,
          targetId: '9753489156',
          summary: `google ads control action=${action} status=${result.state ? result.state.connectionStatus : 'unknown'} protection=${result.state ? result.state.protectionStatus : 'unknown'} pauseReason=${result.state ? result.state.pauseReason || 'none' : 'unknown'}`,
          success: Boolean(result.ok),
        })
      );
      res.status(200).json({
        ok: true,
        action,
        manual,
        skipped: result.skipped || null,
        state: result.state || null,
        decision: result.decision || null,
        execution: result.execution || null,
        runId: result.runId || null,
      });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Google Ads control failed' });
    }
  });

  exportsObj.getMasterProjects = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const snapshot = await selfHeal.getHealthSnapshot(db);
      const registry = await listMasterProjects(db, snapshot);
      res.status(200).json({ ok: true, ...registry });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Master projects failed' });
    }
  });

  exportsObj.updateMasterProjectStatus = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'PATCH' && req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const body = parseBody(req);
      const pathParts = String(req.path || req.url || '')
        .split('?')[0]
        .split('/')
        .filter(Boolean);
      // /api/projects/resumora/status → ["api","projects","resumora","status"]
      let pathProjectId = '';
      const projectsIdx = pathParts.indexOf('projects');
      if (projectsIdx >= 0 && pathParts[projectsIdx + 1]) {
        pathProjectId = pathParts[projectsIdx + 1];
      }
      const projectId = String(body.projectId || req.query.projectId || pathProjectId || '')
        .trim()
        .toLowerCase();
      const status = String(body.status || req.query.status || '')
        .trim()
        .toLowerCase();
      if (!projectId) {
        res.status(400).json({ error: 'projectId required' });
        return;
      }
      if (!status) {
        res.status(400).json({ error: 'status required' });
        return;
      }
      const source = String(body.source || 'operator')
        .trim()
        .slice(0, 40);
      const out = await setMasterProjectStatus(db, projectId, status, { source });
      await logAudit(
        db,
        auditEntry(req, {
          endpoint: 'updateMasterProjectStatus',
          action: 'update',
          targetId: projectId,
          summary: `project status -> ${status}`,
        })
      );
      res.status(200).json(out);
    } catch (err) {
      const code = err.statusCode || 500;
      await logAudit(
        db,
        auditEntry(req, {
          endpoint: 'updateMasterProjectStatus',
          action: 'update',
          summary: 'project status update',
          success: false,
          errorCode: String(code),
        })
      );
      res.status(code).json({ error: err.message || 'Project status update failed' });
    }
  });

  /**
   * Owner / Super Admin master console.
   * Routes: GET|POST|PATCH|DELETE /api/owner/projects and /api/owner/master
   * Auth: ADMIN_REFUND_PASSWORD only via X-Admin-Password.
   */
  exportsObj.ownerMasterConsole = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    try {
      assertOwnerAccess(req, readOwnerPassword());
      const body = parseBody(req);
      const pathParts = String(req.path || req.url || '')
        .split('?')[0]
        .split('/')
        .filter(Boolean);
      // ["api","owner","projects", ...] or ["api","owner","master"]
      const ownerIdx = pathParts.indexOf('owner');
      const resource = ownerIdx >= 0 ? pathParts[ownerIdx + 1] || 'projects' : 'projects';
      const resourceId = ownerIdx >= 0 ? pathParts[ownerIdx + 2] || '' : '';

      if (req.method === 'GET' && (resource === 'master' || resource === 'projects')) {
        const snapshot = await selfHeal.getHealthSnapshot(db);
        if (resource === 'master' || String(req.query.health || '') === '1') {
          const out = await ownerGlobalHealthCheck(db, snapshot);
          res
            .status(200)
            .json({ ...out, owner: true, catalog: CANONICAL_PROJECTS.map((p) => p.projectId) });
          return;
        }
        const registry = await listMasterProjects(db, snapshot);
        res.status(200).json({
          ok: true,
          owner: true,
          ...registry,
          catalog: CANONICAL_PROJECTS.map((p) => ({ projectId: p.projectId, name: p.name })),
        });
        return;
      }

      if (req.method === 'POST' && resource === 'projects') {
        const action = String(body.action || '').toLowerCase();
        if (action === 'globalhealthcheck' || action === 'global_health_check') {
          const summary = await selfHeal.runSelfHealCycle(db, getStripeClient(), {
            trigger: 'owner-global-health',
          });
          const snapshot = await selfHeal.getHealthSnapshot(db);
          const out = await ownerGlobalHealthCheck(db, snapshot);
          res.status(200).json({ ...out, healSummary: summary, owner: true });
          return;
        }
        if (action === 'reviewupdateall' || action === 'review_update_all') {
          const status = String(body.status || 'active').toLowerCase();
          const batch = await setOwnerProjectsStatusBatch(db, status, body.projectIds, {
            source: 'owner-review-all',
          });
          const snapshot = await selfHeal.getHealthSnapshot(db);
          const out = await ownerGlobalHealthCheck(db, snapshot);
          res.status(200).json({ ...out, batch, owner: true });
          return;
        }
        // Create / upsert
        const created = await upsertOwnerProject(db, body);
        res.status(created.created ? 201 : 200).json({ ...created, owner: true });
        return;
      }

      if (req.method === 'PATCH' && resource === 'projects') {
        // Batch statuses: { projects: [{projectId,status}] } or single {projectId,status} or force all
        if (Array.isArray(body.projects)) {
          const updated = [];
          for (const row of body.projects) {
            if (row && row.projectId && row.status) {
              const out = await setOwnerProjectStatus(db, row.projectId, row.status, {
                source: body.source || 'owner',
              });
              updated.push(out.project);
            } else if (row && row.projectId) {
              const out = await upsertOwnerProject(db, row);
              updated.push(out.project);
            }
          }
          res.status(200).json({ ok: true, owner: true, projects: updated });
          return;
        }
        if (body.projectId && body.status && body.name == null && body.envRegistry == null) {
          const out = await setOwnerProjectStatus(db, body.projectId, body.status, {
            source: body.source || 'owner',
          });
          res.status(200).json({ ...out, owner: true });
          return;
        }
        if (body.projectId || resourceId) {
          const out = await upsertOwnerProject(db, {
            ...body,
            projectId: body.projectId || resourceId,
          });
          res.status(200).json({ ...out, owner: true });
          return;
        }
        res.status(400).json({ error: 'projectId required' });
        return;
      }

      if (req.method === 'DELETE' && resource === 'projects') {
        const id = String(body.projectId || resourceId || req.query.projectId || '').trim();
        const out = await deleteOwnerProject(db, id);
        res.status(200).json({ ...out, owner: true });
        return;
      }

      res.status(405).json({ error: 'Method not allowed' });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Owner console failed' });
    }
  });

  /**
   * BRoC Mission Control — Level 2 auth: ADMIN_REFUND_PASSWORD only.
   * Destructive Safe Mode also requires Level 3 hard-lock password in body.confirmPassword.
   */
  exportsObj.brocMissionControl = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    try {
      assertOwnerAccess(req, readOwnerPassword());
      const body = parseBody(req);
      const pathParts = String(req.path || req.url || '')
        .split('?')[0]
        .split('/')
        .filter(Boolean);
      const brocIdx = pathParts.indexOf('broc');
      const action = String((brocIdx >= 0 ? pathParts[brocIdx + 1] : '') || body.action || 'status')
        .toLowerCase()
        .trim();

      function assertHardLock() {
        const confirm = String(body.confirmPassword || body.hardLockPassword || '').trim();
        assertHardLockAccess(confirm, readHardLockPassword());
      }

      if (req.method === 'GET') {
        const out = await brocOps.getBrocStatus(db);
        res.status(200).json(out);
        return;
      }

      if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
      }

      if (action === 'status') {
        const out = await brocOps.getBrocStatus(db);
        res.status(200).json(out);
        return;
      }

      if (action === 'diagnostics' || action === 'diagnose') {
        const out = await brocOps.runDiagnostics(db, {
          hermesLocal: body.hermesLocal || null,
        });
        res.status(200).json(out);
        return;
      }

      if (action === 'auto-recover' || action === 'autorecover' || action === 'recover') {
        const out = await brocOps.autoRecover(db, { actor: 'broc' });
        res.status(out.ok ? 200 : 409).json(out);
        return;
      }

      if (action === 'backup' || action === 'auto-backup') {
        const out = await brocOps.createAutoBackup(db, {
          actor: 'broc',
          git: body.git || null,
        });
        res.status(200).json(out);
        return;
      }

      if (action === 'safe-mode' || action === 'quarantine' || action === 'panic') {
        assertHardLock();
        const out = await brocOps.enterQuarantine(db, {
          actor: 'broc-hard-lock',
          reason: body.reason || 'Safe Mode panic button',
        });
        res.status(200).json(out);
        return;
      }

      if (action === 'resume' || action === 'exit-quarantine') {
        assertHardLock();
        const out = await brocOps.exitQuarantine(db, { actor: 'broc-hard-lock' });
        res.status(200).json(out);
        return;
      }

      res.status(400).json({ error: `Unknown BRoC action: ${action}` });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'BRoC operation failed' });
    }
  });

  exportsObj.postAdminHermesCommand = onRequest(
    { ...adminHttpOpts, timeoutSeconds: 90 },
    async (req, res) => {
      adminCors(res, req);
      if (req.method === 'OPTIONS') {
        res.status(204).send('');
        return;
      }
      if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
      }
      try {
        // Primary auth: ADMIN_REFUND_PASSWORD (via assertAdminAccess / Secret Manager).
        await assertAdminAccess(req, db, readAdminPassword());
        const body = parseBody(req);
        const message = String(body.message || body.text || '')
          .trim()
          .slice(0, 8000);
        const codePatch = String(body.codeDiff || body.codePatch || '')
          .trim()
          .slice(0, 40000);
        if (!message && !codePatch) {
          res.status(400).json({ error: 'message required' });
          return;
        }
        const rawProject = String(body.projectId || body.project || '')
          .trim()
          .toLowerCase();
        const scope = String(body.scope || '')
          .trim()
          .toLowerCase();
        const isGlobal =
          scope === 'global' ||
          rawProject === 'global' ||
          rawProject === 'master' ||
          rawProject === 'bossmind';
        const project = isGlobal
          ? {
              projectId: 'global',
              name: 'Global Admin',
              tools: [],
              envRegistry: {},
            }
          : getProjectContext(rawProject || 'resumora');
        const lang = String(body.lang || 'en');
        const conversationId = String(body.conversation_id || body.conversationId || '').trim();
        if (isGlobal && !conversationId) {
          res.status(400).json({ error: 'conversation_id required' });
          return;
        }
        const effectiveMessage =
          message ||
          (isGlobal
            ? 'Please review the attached code patch (global admin scope).'
            : 'Please review the attached code patch for this project.');

        async function persistChatTurn(userText, assistantText, engine) {
          try {
            if (conversationId) {
              await adminChatThreads.persistTurn(db, {
                conversationId,
                userText,
                assistantText,
                engine,
              });
            }
            // Legacy flat archive (backward compatible)
            const col = db.collection('admin_global_chat');
            const base = {
              conversation_id: conversationId || null,
              projectId: project.projectId,
              scope: isGlobal ? 'global' : 'project',
              source: isGlobal ? 'admin_global_chat' : 'admin_hermes_chat',
              createdAt: FieldValue.serverTimestamp(),
            };
            if (userText) {
              await col.add({ ...base, role: 'user', text: String(userText).slice(0, 16000) });
            }
            if (assistantText) {
              await col.add({
                ...base,
                role: 'assistant',
                text: String(assistantText).slice(0, 32000),
                engine: engine || null,
              });
            }
          } catch (_) {
            /* never fail the chat response on history write */
          }
        }

        let patchStored = false;
        if (codePatch) {
          await db.collection('hermes_chat_patches').add({
            projectId: project.projectId,
            codeDiff: codePatch,
            message: effectiveMessage.slice(0, 2000),
            source: isGlobal ? 'admin_global_chat' : 'admin_hermes_chat',
            createdAt: FieldValue.serverTimestamp(),
          });
          if (!isGlobal) {
            await db
              .collection('projects')
              .doc(project.projectId)
              .set(
                {
                  lastCodePatchAt: FieldValue.serverTimestamp(),
                  lastCodePatchPreview: codePatch.slice(0, 500),
                  updatedAt: FieldValue.serverTimestamp(),
                },
                { merge: true }
              );
          }
          patchStored = true;
        }

        const route = routeTool({
          message: effectiveMessage,
          projectId: project.projectId,
          taskType: body.taskType,
        });

        if (route === 'skill:project-health') {
          const { runProjectHealth } = require('./lib/skills/project-health');
          const snapshot = await selfHeal.getHealthSnapshot(db).catch(() => null);
          const skillOut = await runProjectHealth({ db, snapshot, lang });
          await persistChatTurn(effectiveMessage, skillOut.reply, route);
          res.status(200).json({
            ok: true,
            engine: route,
            projectId: project.projectId,
            reply: skillOut.reply,
            patchStored,
          });
          return;
        }

        if (route.startsWith('skill:')) {
          const skillOut = await runSkill(route, {
            message: effectiveMessage,
            lang,
            projectId: project.projectId,
          });
          const reply = (skillOut && skillOut.reply) || 'Skill completed.';
          await persistChatTurn(effectiveMessage, reply, route);
          res.status(200).json({
            ok: true,
            engine: route,
            projectId: project.projectId,
            reply,
            patchStored,
          });
          return;
        }

        const context = JSON.stringify({
          project,
          scope: isGlobal ? 'global' : 'project',
          note: isGlobal
            ? 'Global Admin Chat. Not tied to a single project. Non-sensitive context only.'
            : 'Admin harness command. Non-sensitive envRegistry only.',
          codePatchAttached: Boolean(codePatch),
          codePatchPreview: codePatch ? codePatch.slice(0, 2500) : undefined,
        }).slice(0, 6000);

        const promptWithPatch = codePatch
          ? `${effectiveMessage}\n\n--- Attached code patch (${isGlobal ? 'global admin' : `project ${project.projectId}`}) ---\n${codePatch.slice(0, 12000)}`
          : effectiveMessage;

        if (route === 'gemini') {
          const gem = await callGeminiChat({
            prompt: promptWithPatch,
            lang,
            context,
            timeoutMs: 25000,
          });
          await persistChatTurn(effectiveMessage, gem.text, 'gemini');
          res.status(200).json({
            ok: true,
            engine: 'gemini',
            projectId: project.projectId,
            reply: gem.text,
            patchStored,
          });
          return;
        }

        try {
          const out = await hermes.callHermes({
            prompt: promptWithPatch,
            context,
            lang,
            projectId: project.projectId,
            timeoutMs: 70000,
            db,
          });
          await persistChatTurn(effectiveMessage, out.text, 'hermes');
          res.status(200).json({
            ok: true,
            engine: 'hermes',
            projectId: project.projectId,
            reply: out.text,
            patchStored,
          });
        } catch (err) {
          try {
            const gem = await callGeminiChat({
              prompt: promptWithPatch,
              lang,
              context,
              timeoutMs: 25000,
            });
            await persistChatTurn(effectiveMessage, gem.text, 'gemini');
            res.status(200).json({
              ok: true,
              engine: 'gemini',
              projectId: project.projectId,
              reply: gem.text,
              fallbackFrom: err.code || 'hermes_error',
              patchStored,
            });
          } catch {
            res.status(503).json({
              error: err.message || 'Harness command failed',
              projectId: project.projectId,
            });
          }
        }
      } catch (err) {
        const code = err.statusCode || 500;
        res.status(code).json({ error: err.message || 'Harness command failed' });
      }
    }
  );

  /** Full Global Chat history (user + Hermes/assistant turns). */
  exportsObj.getAdminGlobalChat = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const limitRaw = Number(req.query.limit || 500);
      const limit = Number.isFinite(limitRaw)
        ? Math.min(Math.max(Math.floor(limitRaw), 1), 1000)
        : 500;
      let snap;
      try {
        snap = await db
          .collection('admin_global_chat')
          .orderBy('createdAt', 'asc')
          .limit(limit)
          .get();
      } catch (_) {
        snap = await db.collection('admin_global_chat').limit(limit).get();
      }
      const messages = snap.docs.map((doc) => {
        const d = doc.data() || {};
        const created = d.createdAt;
        let createdAt = null;
        if (created && typeof created.toDate === 'function') {
          createdAt = created.toDate().toISOString();
        } else if (typeof created === 'string') {
          createdAt = created;
        }
        return {
          id: doc.id,
          role: d.role === 'assistant' || d.role === 'hermes' ? 'assistant' : 'user',
          text: String(d.text || d.message || d.reply || ''),
          engine: d.engine || null,
          projectId: d.projectId || null,
          scope: d.scope || null,
          source: d.source || null,
          createdAt,
        };
      });
      messages.sort((a, b) => {
        const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
        const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
        return ta - tb;
      });
      res.status(200).json({ ok: true, count: messages.length, messages });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Global chat history failed' });
    }
  });

  /**
   * Multi-thread chat API:
   * GET/POST /api/admin/chat/conversations
   * GET/DELETE /api/admin/chat/conversations/:id
   */
  exportsObj.adminChatRouter = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const raw = String(req.originalUrl || req.url || '');
      const pathOnly = raw.split('?')[0];
      const match = pathOnly.match(/\/api\/admin\/chat\/conversations(?:\/([^/?#]+))?\/?$/i);
      if (!match) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const conversationId = match[1] ? decodeURIComponent(match[1]) : null;

      if (!conversationId && req.method === 'GET') {
        const rows = await adminChatThreads.listConversations(db, {
          limit: Number(req.query.limit || 100),
        });
        res.status(200).json({ ok: true, count: rows.length, conversations: rows });
        return;
      }

      if (!conversationId && req.method === 'POST') {
        const body = parseBody(req);
        const created = await adminChatThreads.createConversation(db, {
          title: body.title || body.firstQuestion || 'New chat',
        });
        res.status(201).json({ ok: true, conversation: created });
        return;
      }

      if (conversationId && req.method === 'GET') {
        const full = await adminChatThreads.getConversation(db, conversationId);
        res.status(200).json({ ok: true, conversation: full, messages: full.messages });
        return;
      }

      if (conversationId && req.method === 'DELETE') {
        const out = await adminChatThreads.deleteConversation(db, conversationId);
        res.status(200).json(out);
        return;
      }

      res.status(405).json({ error: 'Method not allowed' });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Chat router failed' });
    }
  });

  exportsObj.updateSystemManual = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const body = parseBody(req);
      const out = await systemManual.updateSystemManual(db, {
        trigger: body.trigger || 'admin',
        changelogGitSha: body.changelogGitSha || body.gitSha || null,
        changelogSynced: body.changelogSynced === true,
      });
      res.status(200).json(out);
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Manual update failed' });
    }
  });

  exportsObj.getHermesStatus = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const status = await hermes.getHermesAdminStatus(db);
      res.status(200).json({ ok: true, status });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Hermes status failed' });
    }
  });

  exportsObj.setHermesChat = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const body = parseBody(req);
      const enabled = body.enabled === true || body.enabled === 'true' || body.enabled === 1;
      await hermes.setChatEnabled(db, enabled);
      const status = await hermes.getHermesAdminStatus(db);
      res.status(200).json({ ok: true, status });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Hermes toggle failed' });
    }
  });

  exportsObj.getHermesInsights = onRequest(
    { ...adminHttpOpts, timeoutSeconds: 90 },
    async (req, res) => {
      adminCors(res, req);
      if (req.method === 'OPTIONS') {
        res.status(204).send('');
        return;
      }
      if (req.method !== 'GET') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
      }
      try {
        await assertAdminAccess(req, db, readAdminPassword());
        const snapshot = await selfHeal.getHealthSnapshot(db);
        const hermesStatus = await hermes.getHermesAdminStatus(db);
        const prompt =
          'Summarize Resumora/BossMind operational health for the owner. Cover status, notable risks, and 3 next actions. Do not invent revenue. Do not request or repeat secrets.';
        const context = JSON.stringify({
          health: {
            status: snapshot.status || snapshot.globalHealth || null,
            score: snapshot.score || snapshot.healthScore || null,
          },
          hermes: {
            active: hermesStatus.active,
            chatEnabled: hermesStatus.chatEnabled,
            latencyMs: hermesStatus.latencyMs,
            errorRate: hermesStatus.errorRate,
          },
        }).slice(0, 3000);
        const out = await hermes.callHermes({
          prompt,
          context,
          lang: String(req.query.lang || 'en'),
          timeoutMs: 70000,
          db,
        });
        res.status(200).json({ ok: true, summary: out.text, status: hermesStatus });
      } catch (err) {
        const code = err.statusCode || (err.code === 'not_configured' ? 503 : 500);
        res.status(code).json({
          error: err.message || 'Hermes insights failed',
          offline: err.code === 'not_configured' || err.code === 'unreachable',
        });
      }
    }
  );

  // Public (rate-limited) admin password reset — emails OTP to configured admin inbox.
  exportsObj.requestAdminPasswordReset = onRequest(
    { ...adminHttpOpts, timeoutSeconds: 60, memory: '256MiB', secrets: [adminRefundPassword] },
    async (req, res) => {
      adminCors(res, req);
      if (req.method === 'OPTIONS') {
        res.status(204).send('');
        return;
      }
      if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
      }
      try {
        const out = await requestAdminPasswordReset(db, req);
        res.status(200).json(out);
      } catch (err) {
        const code = err.statusCode || 500;
        res.status(code).json({ error: err.message || 'Reset request failed' });
      }
    }
  );

  exportsObj.confirmAdminPasswordReset = onRequest(
    { ...adminHttpOpts, timeoutSeconds: 60, memory: '256MiB', secrets: [adminRefundPassword] },
    async (req, res) => {
      adminCors(res, req);
      if (req.method === 'OPTIONS') {
        res.status(204).send('');
        return;
      }
      if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
      }
      try {
        const out = await confirmAdminPasswordReset(db, parseBody(req));
        res.status(200).json(out);
      } catch (err) {
        const code = err.statusCode || 500;
        res.status(code).json({ error: err.message || 'Reset confirm failed' });
      }
    }
  );

  exportsObj.listHarnessTasks = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const status = String(req.query.status || '').trim();
      const tasks = await harnessTasks.listTasks(db, { status: status || undefined });
      const settings = await harnessTasks.readAutomationSettings(db);
      const healthyRevision = await harnessTasks.readHealthyRevision(db);
      const quarantined = await harnessTasks.isQuarantined(db);
      res.status(200).json({
        ok: true,
        tasks,
        settings,
        healthyRevision,
        isQuarantined: quarantined,
      });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'List tasks failed' });
    }
  });

  /** Admin Video Asset Manager — authenticated proxy over videoCatalog (Firestore/Admin SDK). */
  async function handleAdminVideoAssets(req, res) {
    adminCors(res, req);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.set('Pragma', 'no-cache');
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const videoCatalog = require('./videoCatalog');
      const catalog = await videoCatalog.getCatalog();
      const videos = Array.isArray(catalog.videos) ? catalog.videos : [];
      const demos = Array.isArray(videoCatalog.PLAYABLE_DEMOS) ? videoCatalog.PLAYABLE_DEMOS : [];
      const rows = videos.map((v, i) => {
        const video_id = String(v.video_id || v.id || '');
        const title = String(v.title_EN || v.title || v.name || video_id || 'untitled');
        const status = String(
          v.status ||
            v.publish_status ||
            v.state ||
            (v.source === 'interview-series' ||
            v.source === 'fallback' ||
            v.source === 'public-demo'
              ? 'public-demo'
              : 'available')
        );
        const bucket_path = String(
          v.bucket_path ||
            v.gcs_path ||
            v.gs_uri ||
            v.storagePath ||
            v.storage_path ||
            v.master_path ||
            (video_id ? `gs://resumora-videos/masters/interview-series-v1/${video_id}` : '—')
        );
        const demo = String(demos[i % Math.max(demos.length, 1)] || demos[0] || '').trim();
        const forced =
          demo || 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4';
        const urls = {
          en: String(v.url_mp4_en || v.urls?.en || forced),
          fr: String(v.url_mp4_fr || v.urls?.fr || forced),
          es: String(v.url_mp4_es || v.urls?.es || forced),
        };
        return {
          video_id,
          title,
          status,
          bucket_path,
          urls,
          duration_sec: Number(v.duration || 480),
          series_id: String(v.series_id || catalog.series_id || 'premium-interview-series-v1'),
          script_path: String(v.script_path || ''),
        };
      });
      res.status(200).json({
        ok: true,
        source: catalog.source || 'interview-series',
        series_id: catalog.series_id || 'premium-interview-series-v1',
        count: rows.length,
        videos: rows,
        bilibiliConfigured: catalog.bilibiliConfigured === true,
        cacheControl: 'no-store',
      });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Video assets load failed' });
    }
  }

  exportsObj.getAdminVideoAssets = onRequest(adminHttpOpts, handleAdminVideoAssets);
  /** Canonical path alias used by the Videos sidebar page. */
  exportsObj.getAdminVideos = onRequest(adminHttpOpts, handleAdminVideoAssets);

  /** video_registry Current/Archived list for archival UI. */
  exportsObj.getAdminVideoRegistry = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const videoRegistry = require('./lib/videoRegistry');
      const status = String(req.query.status || 'Current').trim();
      const out = await videoRegistry.listVideoRegistry(db, { status });
      res.status(200).json({ ok: true, ...out });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Video registry load failed' });
    }
  });

  /** Admin-authenticated restore (proxy — no public unauthenticated restore). */
  exportsObj.postAdminRestoreVideo = onRequest(
    { ...adminHttpOpts, timeoutSeconds: 120, memory: '512MiB' },
    async (req, res) => {
      adminCors(res, req);
      if (req.method === 'OPTIONS') {
        res.status(204).send('');
        return;
      }
      if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
      }
      try {
        await assertAdminAccess(req, db, readAdminPassword());
        const body = parseBody(req);
        const videoRegistry = require('./lib/videoRegistry');
        const out = await videoRegistry.restoreRegistryVideo(
          db,
          body.docId || body.doc_id || body.id
        );
        res.status(200).json(out);
      } catch (err) {
        const code = err.statusCode || 500;
        res.status(code).json({ error: err.message || 'Restore failed' });
      }
    }
  );

  exportsObj.createHarnessTask = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const body = parseBody(req);
      const task = await harnessTasks.createTask(db, {
        description: body.description,
        codeDiff: body.codeDiff,
        commands: body.commands,
        projectId: body.projectId || body.project,
        actor: body.actor === 'hermes' ? 'hermes' : 'admin',
        risk: body.risk,
      });
      res.status(200).json({ ok: true, task });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Create task failed' });
    }
  });

  exportsObj.ackHarnessTask = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const body = parseBody(req);
      const taskId = body.taskId || body.id;
      const task = await harnessTasks.ackTask(db, taskId, {
        ack: body.ack !== false && body.reject !== true,
        note: body.note || body.ACK || 'ACK',
      });
      res.status(200).json({ ok: true, task });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'ACK failed' });
    }
  });

  exportsObj.markHarnessTaskApplied = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const body = parseBody(req);
      const task = await harnessTasks.markApplied(db, body.taskId || body.id, {
        log: body.log || 'cursor',
      });
      res.status(200).json({
        ok: true,
        task,
        note: 'Server did not run commands. Use local Cursor/scripts after ACK.',
      });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Mark applied failed' });
    }
  });

  exportsObj.setHarnessAutomation = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const body = parseBody(req);
      const settings = await harnessTasks.setAutomationSettings(db, body);
      res.status(200).json({ ok: true, settings });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Settings update failed' });
    }
  });

  // GitHub webhook — signature required; no admin password.
  exportsObj.githubDeployWebhook = onRequest(
    {
      region: 'us-central1',
      cors: false,
      timeoutSeconds: 60,
      memory: '256MiB',
    },
    async (req, res) => {
      if (req.method === 'GET') {
        res.status(200).json({ ok: true, service: 'githubDeployWebhook' });
        return;
      }
      if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
      }
      try {
        const out = await handleGitHubWebhook(db, req);
        res.status(200).json(out);
      } catch (err) {
        const code = err.statusCode || 500;
        res.status(code).json({ error: err.message || 'Webhook failed' });
      }
    }
  );

  exportsObj.getAdminFinancials = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const snapshot = await selfHeal.getHealthSnapshot(db).catch(() => null);
      let revenueHint = null;
      try {
        const dash = await getMasterDashboardData(db, snapshot);
        revenueHint = dash?.analytics?.revenueCents30d;
      } catch {
        /* optional */
      }
      const url = String(req.originalUrl || req.url || '');
      let view = String(req.query.view || '').toLowerCase();
      if (!view) {
        if (url.includes('/export')) view = 'export';
        else if (url.includes('/overview') || url.includes('/trends')) view = 'overview';
        else view = 'dashboard';
      }
      const projectId = String(req.query.projectId || req.query.project || 'all').trim();
      const fromMonth = String(req.query.from || req.query.fromMonth || '').trim() || undefined;
      const toMonth = String(req.query.to || req.query.toMonth || '').trim() || undefined;

      if (view === 'export' || view === 'csv') {
        const overview = await buildFinanceOverview(db, {
          revenueCents30d: revenueHint,
          projectId,
          fromMonth,
          toMonth,
        });
        const csv = overviewToCsv(overview);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="bossmind-financials-${overview.filters.toMonth}.csv"`
        );
        res.status(200).send(csv);
        return;
      }

      if (view === 'overview' || view === 'trends' || view === 'full') {
        const overview = await buildFinanceOverview(db, {
          revenueCents30d: revenueHint,
          projectId,
          fromMonth,
          toMonth,
        });
        const fx = await getFxRates();
        const ledgerRows = await listLedger(db).catch(() => []);
        const adsense = adsenseMonetization.buildAdsenseDashboard({ rows: ledgerRows });
        res.status(200).json({ ok: true, overview, fx, adsense });
        return;
      }

      const financials = await buildFinancialDashboard(db, {
        revenueCents30d: revenueHint,
      });
      const ledgerRows = await listLedger(db).catch(() => []);
      const adsense = adsenseMonetization.buildAdsenseDashboard({ rows: ledgerRows });
      res.status(200).json({ ok: true, financials, adsense });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Financials load failed' });
    }
  });

  exportsObj.updateAdminFinanceSettings = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const settings = await writeFinanceSettings(db, body);
      res.status(200).json({ ok: true, settings });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Settings update failed' });
    }
  });

  exportsObj.runFinanceAllocation = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const out = await runDailyStockAllocation(db);
      res.status(200).json({ ok: true, ...out });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'Allocation failed' });
    }
  });

  /**
   * Read-only Google AdSense monetization status + independent ledger summary.
   * Reuses existing publisher pub-4012521753139352; never injects ads and
   * never claims approval/delivery/revenue without live evidence.
   */
  exportsObj.getAdsenseStatus = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      await assertAdminAccess(req, db, readAdminPassword());
      const rows = await listLedger(db).catch(() => []);
      const adsense = adsenseMonetization.buildAdsenseDashboard({ rows });
      res.status(200).json({ ok: true, adsense });
    } catch (err) {
      const code = err.statusCode || 500;
      res.status(code).json({ error: err.message || 'AdSense status failed' });
    }
  });

  /**
   * Owner-only verified AdSense revenue import into the independent project
   * ledger (financials). Deterministic doc IDs make re-import idempotent.
   * Requires explicit verified=true + trusted reportSource; never fabricates
   * revenue and never touches paid Google Ads campaigns or Stripe code.
   */
  exportsObj.importAdsenseRevenue = onRequest(adminHttpOpts, async (req, res) => {
    adminCors(res, req);
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      assertOwnerAccess(req, readOwnerPassword());
      const body = parseBody(req);
      const out = await adsenseMonetization.importAdsenseRevenue(db, {
        projectId: body.projectId || 'elegancyart',
        rows: body.rows,
        reportSource: body.reportSource,
        verified: body.verified === true,
        fx: body.fx || null,
        importedBy: 'owner',
      });
      await logAudit(
        db,
        auditEntry(req, {
          actorLevel: 'owner',
          endpoint: 'importAdsenseRevenue',
          action: 'import',
          targetId: String(out.projectId || 'elegancyart'),
          summary: `AdSense revenue import days=${out.daysWritten} source=${out.reportSource}`,
        })
      );
      res.status(200).json({ ok: true, ...out });
    } catch (err) {
      const code = err.statusCode || 500;
      await logAudit(
        db,
        auditEntry(req, {
          actorLevel: 'owner',
          endpoint: 'importAdsenseRevenue',
          action: 'import',
          summary: 'AdSense revenue import rejected',
          success: false,
          errorCode: String(code),
        })
      );
      res.status(code).json({ error: err.message || 'AdSense revenue import failed' });
    }
  });

  exportsObj.financeAllocationCron = onSchedule(
    {
      schedule: '15 7 * * *',
      timeZone: 'America/Toronto',
      region: 'us-central1',
      timeoutSeconds: 120,
      memory: '512MiB',
    },
    async () => {
      await runDailyStockAllocation(db);
    }
  );

  /**
   * Live Google Ads protection sync every 30 minutes.
   * Reads live account/campaign/spend through Google Ads API (when credentials
   * are mounted from Secret Manager), computes net20 shared allocation + CAD
   * controls, pauses/resumes/reduces budget fail-closed, verifies via read-back,
   * writes live state + admin_audit and emails failures to bossmind369@gmail.com.
   */
  exportsObj.googleAdsProtectionCron = onSchedule(
    {
      schedule: '*/30 * * * *',
      timeZone: 'America/Toronto',
      region: 'us-central1',
      timeoutSeconds: 120,
      memory: '512MiB',
      secrets: [resendApiKey],
    },
    async () => {
      try {
        await syncCentralAdvertisingFund({ db, trigger: 'google_ads_protection_cron' });
      } catch (err) {
        console.error(
          '[googleAdsProtection] cron failed',
          err && err.message ? String(err.message).slice(0, 240) : 'unknown'
        );
      }
    }
  );

  /**
   * Central advertising fund reconciliation (15 min). Event-driven webhook
   * trigger below also runs immediately after each revenue_ledger write.
   */
  exportsObj.advertisingFundCron = onSchedule(
    {
      schedule: '*/15 * * * *',
      timeZone: 'America/Toronto',
      region: 'us-central1',
      timeoutSeconds: 120,
      memory: '512MiB',
      secrets: [resendApiKey],
    },
    async () => {
      try {
        await syncCentralAdvertisingFund({ db, trigger: 'advertising_fund_cron' });
      } catch (err) {
        console.error(
          '[advertisingFund] cron failed',
          err && err.message ? String(err.message).slice(0, 240) : 'unknown'
        );
      }
    }
  );

  /** Independent watchdog every 5 min: stale sync / disconnected protection alerts. */
  exportsObj.advertisingWatchdogCron = onSchedule(
    {
      schedule: '*/5 * * * *',
      timeZone: 'America/Toronto',
      region: 'us-central1',
      timeoutSeconds: 60,
      memory: '256MiB',
      secrets: [resendApiKey],
    },
    async () => {
      try {
        await runAdvertisingWatchdog({ db });
      } catch (err) {
        console.error(
          '[advertisingWatchdog] failed',
          err && err.message ? String(err.message).slice(0, 240) : 'unknown'
        );
      }
    }
  );

  /**
   * Immediate event-driven activation/reconciliation when a verified Stripe
   * payment writes revenue_ledger/{sessionId}; never waits for daily schedule.
   */
  exportsObj.advertisingFundTrigger = onDocumentWritten(
    {
      document: 'revenue_ledger/{sessionId}',
      region: 'us-central1',
      timeoutSeconds: 120,
      memory: '512MiB',
      secrets: [resendApiKey],
    },
    async (event) => {
      try {
        const sessionId = event.params && event.params.sessionId ? event.params.sessionId : '';
        await syncCentralAdvertisingFund({
          db,
          trigger: `revenue_ledger:${sessionId || 'unknown'}`,
        });
        await verifyAndRecordGooglePause({ db });
        if (sessionId) {
          try {
            const resolvedCapi = await resolveSecretsIntoEnv(process.env, [
              'META_CAPI_TOKEN',
              'META_PIXEL_ID',
              'META_DATASET_ID',
              'META_GRAPH_API_VERSION',
              'META_CAPI_TEST_EVENT_CODE',
            ]);
            await forwardVerifiedPurchaseToMetaCapi({
              db,
              sessionId,
              env: resolvedCapi.env,
            });
          } catch {
            /* best effort; consent + configuration required inside helper */
          }
        }
      } catch (err) {
        console.error(
          '[advertisingFund] revenue trigger failed',
          err && err.message ? String(err.message).slice(0, 240) : 'unknown'
        );
      }
    }
  );

  exportsObj.systemManualCron = onSchedule(
    {
      schedule: '0 6 * * 1',
      timeZone: 'America/Toronto',
      region: 'us-central1',
      timeoutSeconds: 120,
      memory: '512MiB',
      secrets: [geminiApiKey],
    },
    async () => {
      await systemManual.updateSystemManual(db, { trigger: 'weekly_cron' });
    }
  );

  /** Google-only health tick — every minute while score climbs to 100. */
  exportsObj.systemHealthCron = onSchedule(
    {
      schedule: 'every 1 minutes',
      timeZone: 'America/Toronto',
      region: 'us-central1',
      timeoutSeconds: 300,
      memory: '512MiB',
      secrets: [adminRefundPassword, ...stripeWebhookSecrets],
      environmentVariables: {
        SELF_HEAL_ALLOW_GCLOUD: 'true',
        SELF_HEAL_ALLOW_AUTO_ACK: 'true',
        CHECKOUT_SESSION_PREFIX: 'cs_live_',
      },
    },
    async () => {
      const { getStripeClient } = require('./lib/stripeSecrets');
      const stripe = getStripeClient();
      await selfHeal.runSelfHealCycle(db, stripe, { trigger: 'scheduler' });
    }
  );
}

module.exports = { registerAdminEndpoints };

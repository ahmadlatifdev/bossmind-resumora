#!/usr/bin/env node
/**
 * meta-page-token.mjs - read-only Facebook Page publishing token validation and
 * recovery for the Resumora Page (default 1029999840194518).
 *
 * What it does (never creates a post, never revokes/regenerates a token):
 *   1. Reads META_APP_ID, META_APP_SECRET and the candidate tokens
 *      (META_ADS_ACCESS_TOKEN, optional META_SYSTEM_USER_TOKEN and the stored
 *      FACEBOOK_PAGE_ACCESS_TOKEN) from env or GCP Secret Manager (resumora-live).
 *      Values are never printed.
 *   2. debug_token on META_ADS_ACCESS_TOKEN: reports is_valid, type, expires_at,
 *      scopes, and whether the target Page appears in granular_scopes.
 *   3. Attempts READ-ONLY recovery of a Page access token via:
 *        - GET /{page-id}?fields=id,name,access_token   (each candidate token)
 *        - GET /me/accounts?fields=id,name,access_token  (each candidate token)
 *   4. If a Page token is recovered, validates it with debug_token and checks the
 *      required scopes (pages_manage_posts + pages_read_engagement +
 *      pages_show_list, optional read_insights) and the granular target includes
 *      the Page.
 *   5. Non-destructive functional checks:
 *        - GET /{page-id}/posts?limit=1
 *        - GET /{page-id}/insights?metric=page_impressions&period=day
 *   6. If a valid Page token was recovered and --store is passed, writes it as a
 *      NEW version of Secret Manager secret FACEBOOK_PAGE_ACCESS_TOKEN; otherwise
 *      prints a masked confirmation only.
 *
 * If no valid Page token can be recovered, it prints the exact owner action and
 * exits 2 (no looping, no token minting).
 *
 * Usage:
 *   node scripts/meta-page-token.mjs                 # validate + try recovery
 *   node scripts/meta-page-token.mjs --store         # + write recovered token
 *   node scripts/meta-page-token.mjs --json          # machine-readable output
 *   node scripts/meta-page-token.mjs --page-id 123 --graph-version v27.0
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROJECT = process.env.GCP_PROJECT || 'resumora-live';
const DEFAULT_PAGE_ID = '1029999840194518';
const DEFAULT_GRAPH_VERSION = 'v27.0';
const REQUIRED_PAGE_SCOPES = ['pages_manage_posts', 'pages_read_engagement', 'pages_show_list'];
const OPTIONAL_PAGE_SCOPES = ['read_insights'];
const STORE_SECRET = 'FACEBOOK_PAGE_ACCESS_TOKEN';
const SYSTEM_USER_SECRET = 'META_SYSTEM_USER_TOKEN';
// Live-verified via GET /1846537562512056/system_users (business_management): the
// business currently has exactly one system user "BossMind Resumora" (ADMIN) with
// this id. NOTE: an owner message referenced id 615979864531879, which does NOT
// appear in the live system_users list; confirm the correct id before regenerating.
const SYSTEM_USER_ID = '122098472811595484';
const APP_ID = '2667063943813628';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : '';
};
const has = (name) => process.argv.includes(`--${name}`);

const PAGE_ID = arg('page-id') || process.env.META_PAGE_ID || DEFAULT_PAGE_ID;
const GRAPH_VERSION = /^v\d+\.\d+$/.test(arg('graph-version'))
  ? arg('graph-version')
  : DEFAULT_GRAPH_VERSION;
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

function secret(name) {
  try {
    return execFileSync(
      'gcloud.cmd',
      ['secrets', 'versions', 'access', 'latest', `--secret=${name}`, `--project=${PROJECT}`],
      { encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
  } catch {
    // Optional secret missing (e.g. META_SYSTEM_USER_TOKEN) is not an error.
    return '';
  }
}

function env(name) {
  return String(process.env[name] || '').trim();
}

// Never print token values; redact them from any message we emit.
function redact(text, tokens = []) {
  let out = String(text || '');
  for (const t of tokens) if (t) out = out.split(t).join('***TOKEN***');
  return out
    .replace(/(access_token|token|client_secret|appsecret_proof)\s*[=:]\s*\S+/gi, '$1=***')
    .slice(0, 400);
}

function mask(value) {
  if (!value) return '(empty)';
  return value.length <= 8 ? '***' : `${value.slice(0, 4)}…${value.slice(-4)} (${value.length} chars)`;
}

async function graphGet(path, token) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${GRAPH}${path}${sep}access_token=${encodeURIComponent(token)}`);
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, http: res.status, data: json };
}

async function debugToken(token, appId, appSecret) {
  if (!token || !appId || !appSecret) {
    return { is_valid: false, error: 'missing token or app credentials' };
  }
  const u = new URL(`${GRAPH}/debug_token`);
  u.searchParams.set('input_token', token);
  u.searchParams.set('access_token', `${appId}|${appSecret}`);
  u.searchParams.set(
    'fields',
    'is_valid,type,expires_at,data_access_expires_at,scopes,granular_scopes,user_id,app_id'
  );
  const res = await fetch(u.toString());
  const json = await res.json().catch(() => ({}));
  const d = json?.data || json;
  if (!res.ok || d?.error) {
    return {
      is_valid: false,
      error: redact(d?.error?.message || 'debug_token failed', [token]),
      code: d?.error?.code ?? null,
      subcode: d?.error?.error_subcode ?? null,
    };
  }
  const scopes = Array.isArray(d.scopes) ? d.scopes : [];
  const granular = Array.isArray(d.granular_scopes) ? d.granular_scopes : [];
  return {
    is_valid: d.is_valid === true,
    type: d.type ?? null,
    expires_at: d.expires_at ?? 0,
    data_access_expires_at: d.data_access_expires_at ?? 0,
    user_id: d.user_id ?? null,
    app_id: d.app_id ?? null,
    scopes,
    granular_scopes: granular,
  };
}

function granularTargetsPage(granularScopes, pageId) {
  return granularScopes.some(
    (g) => Array.isArray(g.target_ids) && g.target_ids.map(String).includes(String(pageId))
  );
}

async function main() {
  const appId = env('META_APP_ID') || secret('META_APP_ID');
  const appSecret = env('META_APP_SECRET') || secret('META_APP_SECRET');
  const adsToken = env('META_ADS_ACCESS_TOKEN') || secret('META_ADS_ACCESS_TOKEN');
  const sysUserToken = env('META_SYSTEM_USER_TOKEN') || secret('META_SYSTEM_USER_TOKEN');
  const storedPageToken = env('FACEBOOK_PAGE_ACCESS_TOKEN') || secret('FACEBOOK_PAGE_ACCESS_TOKEN');

  const report = {
    checkedAt: new Date().toISOString(),
    project: PROJECT,
    graphVersion: GRAPH_VERSION,
    pageId: PAGE_ID,
    systemUserId: SYSTEM_USER_ID,
    requiredScopes: REQUIRED_PAGE_SCOPES,
    optionalScopes: OPTIONAL_PAGE_SCOPES,
  };

  if (!appId || !appSecret) {
    console.error('Missing META_APP_ID / META_APP_SECRET (env or Secret Manager).');
    process.exit(2);
  }
  if (!adsToken) {
    console.error('Missing META_ADS_ACCESS_TOKEN (env or Secret Manager).');
    process.exit(2);
  }

  // 1. Validate the ads system-user token (read-only).
  const adsDebug = await debugToken(adsToken, appId, appSecret);
  report.adsToken = {
    is_valid: adsDebug.is_valid,
    type: adsDebug.type,
    expires_at: adsDebug.expires_at,
    scopes: adsDebug.scopes,
    has_pages_manage_posts: adsDebug.scopes.includes('pages_manage_posts'),
    has_pages_read_engagement: adsDebug.scopes.includes('pages_read_engagement'),
    has_pages_show_list: adsDebug.scopes.includes('pages_show_list'),
    page_in_granular_scopes: granularTargetsPage(adsDebug.granular_scopes || [], PAGE_ID),
    error: adsDebug.error || null,
  };

  // 1b. Validate the (optional) page-scoped system-user token, if present.
  let sysUserDebug = null;
  if (sysUserToken) {
    sysUserDebug = await debugToken(sysUserToken, appId, appSecret);
  }
  report.systemUserToken = sysUserDebug
    ? {
        is_present: true,
        is_valid: sysUserDebug.is_valid,
        type: sysUserDebug.type,
        scopes: sysUserDebug.scopes,
        has_pages_manage_posts: sysUserDebug.scopes.includes('pages_manage_posts'),
        has_pages_read_engagement: sysUserDebug.scopes.includes('pages_read_engagement'),
        has_pages_show_list: sysUserDebug.scopes.includes('pages_show_list'),
        has_optional_read_insights: sysUserDebug.scopes.includes('read_insights'),
        page_in_granular_scopes: granularTargetsPage(sysUserDebug.granular_scopes || [], PAGE_ID),
        error: sysUserDebug.error || null,
      }
    : { is_present: false };

  // 2. Read-only recovery attempts with labeled candidate tokens.
  const candidates = [
    { label: 'ads_token', token: adsToken },
    { label: 'system_user_token', token: sysUserToken },
    { label: 'stored_page_token', token: storedPageToken },
  ].filter((c) => c.token);
  const recoveries = [];
  for (const { label, token } of candidates) {
    // 2a. Direct page access_token (works when the token has Page manage/list scopes).
    const direct = await graphGet(`/${PAGE_ID}?fields=id,name,access_token`, token);
    if (direct.ok && typeof direct.data?.access_token === 'string' && direct.data.access_token) {
      recoveries.push({
        source: 'page_access_token',
        fromToken: label,
        token: direct.data.access_token,
        name: direct.data.name,
      });
    }
    // 2b. /me/accounts listing (user tokens only; system-user tokens usually omit this).
    const me = await graphGet('/me/accounts?fields=id,name,access_token', token);
    if (me.ok && Array.isArray(me.data?.data)) {
      const hit = me.data.data.find((p) => String(p.id) === String(PAGE_ID));
      if (hit && typeof hit.access_token === 'string' && hit.access_token) {
        recoveries.push({
          source: 'me_accounts',
          fromToken: label,
          token: hit.access_token,
          name: hit.name,
        });
      }
    }
  }
  report.recoveryAttempts = {
    directPageReadOk: (await graphGet(`/${PAGE_ID}?fields=id,name`, adsToken)).ok,
    recoveredTokens: recoveries.length,
  };

  // 3. Validate recovered page tokens.
  let validPageToken = null;
  for (const rec of recoveries) {
    const dbg = await debugToken(rec.token, appId, appSecret);
    const hasRequired = REQUIRED_PAGE_SCOPES.every((s) => dbg.scopes.includes(s));
    const hasOptional = OPTIONAL_PAGE_SCOPES.filter((s) => dbg.scopes.includes(s));
    const granularTargeted = granularTargetsPage(dbg.granular_scopes || [], PAGE_ID);
    // A PAGE-type token recovered via /{page-id}?fields=access_token is inherently
    // scoped to that page (granular target_ids are a USER-token concept and are
    // empty for page tokens); the authoritative check is the /posts read below.
    const pageTargeted =
      granularTargeted || (dbg.type === 'PAGE' && rec.source === 'page_access_token');
    if (dbg.is_valid && hasRequired && pageTargeted) {
      validPageToken = rec.token;
      report.recovered = {
        source: rec.source,
        fromToken: rec.fromToken,
        pageName: rec.name,
        is_valid: true,
        type: dbg.type,
        scopes: dbg.scopes,
        optionalScopesGranted: hasOptional,
        pageTargeted: true,
      };
      break;
    } else {
      report.recovered = report.recovered || {
        source: rec.source,
        fromToken: rec.fromToken,
        is_valid: dbg.is_valid,
        type: dbg.type,
        scopes: dbg.scopes,
        missingRequired: REQUIRED_PAGE_SCOPES.filter((s) => !dbg.scopes.includes(s)),
        pageTargeted,
        error: dbg.error || null,
      };
    }
  }

  // 4. Functional (non-destructive) checks with a valid recovered page token.
  if (validPageToken) {
    const posts = await graphGet(`/${PAGE_ID}/posts?limit=1`, validPageToken);
    const insights = await graphGet(`/${PAGE_ID}/insights?metric=page_impressions&period=day`, validPageToken);
    report.functional = {
      postsOk: posts.ok,
      postsHttp: posts.http,
      postsError: posts.ok ? null : redact(posts.data?.error?.message || '', [validPageToken]),
      insightsOk: insights.ok,
      insightsHttp: insights.http,
      insightsError: insights.ok ? null : redact(insights.data?.error?.message || '', [validPageToken]),
    };
  }

  // 5. Store (optional) - only when a valid page token was recovered and --store.
  if (validPageToken && has('store')) {
    try {
      const dir = mkdtempSync(join(tmpdir(), 'meta-page-token-'));
      const file = join(dir, 'token.txt');
      writeFileSync(file, validPageToken, 'utf8');
      execFileSync(
        'gcloud.cmd',
        ['secrets', 'versions', 'add', STORE_SECRET, `--data-file=${file}`, `--project=${PROJECT}`],
        { encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'pipe'] }
      );
      rmSync(dir, { recursive: true, force: true });
      report.stored = { ok: true, secret: STORE_SECRET, action: 'new_version_added' };
    } catch (e) {
      report.stored = { ok: false, secret: STORE_SECRET, error: redact(e?.message || String(e), [validPageToken]) };
    }
  } else if (validPageToken) {
    report.stored = {
      ok: false,
      note: 'recovered valid page token (not written) - pass --store to persist to ' + STORE_SECRET,
      tokenMask: mask(validPageToken),
    };
  }

  // 6. Output.
  if (has('json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log('=== Meta Page token validation ===');
    console.log(`Page ${PAGE_ID} | Graph ${GRAPH_VERSION} | ${report.checkedAt}`);
    console.log(`META_ADS_ACCESS_TOKEN: valid=${report.adsToken.is_valid} type=${report.adsToken.type} scopes=${(report.adsToken.scopes || []).join(',')}`);
    console.log(
      `  pages_manage_posts=${report.adsToken.has_pages_manage_posts} pages_read_engagement=${report.adsToken.has_pages_read_engagement} pages_show_list=${report.adsToken.has_pages_show_list} pageInGranular=${report.adsToken.page_in_granular_scopes}`
    );
    if (report.systemUserToken.is_present) {
      const s = report.systemUserToken;
      console.log(
        `META_SYSTEM_USER_TOKEN: present valid=${s.is_valid} type=${s.type} scopes=${(s.scopes || []).join(',')}`
      );
      console.log(
        `  pages_manage_posts=${s.has_pages_manage_posts} pages_read_engagement=${s.has_pages_read_engagement} pages_show_list=${s.has_pages_show_list} read_insights=${s.has_optional_read_insights} pageInGranular=${s.page_in_granular_scopes}`
      );
    } else {
      console.log('META_SYSTEM_USER_TOKEN: NOT present in Secret Manager.');
    }
    if (validPageToken) {
      console.log(
        `RECOVERED valid Page token (source=${report.recovered.source}, from=${report.recovered.fromToken}): scopes=${report.recovered.scopes.join(',')}`
      );
      console.log(`  functional: posts=${report.functional.postsOk} insights=${report.functional.insightsOk}`);
      console.log(report.stored?.ok ? `STORED -> ${STORE_SECRET}` : report.stored?.note || '');
    } else {
      console.log('NO valid Page token could be recovered automatically.');
      if (report.systemUserToken.is_present && report.systemUserToken.is_valid) {
        const s = report.systemUserToken;
        const missing = REQUIRED_PAGE_SCOPES.filter((x) => !s.scopes.includes(x));
        if (missing.length) {
          console.log(`  The stored META_SYSTEM_USER_TOKEN is valid but LACKS page scopes: ${missing.join(', ')}.`);
          console.log('  Regenerate the token with these scopes ticked (see owner action below).');
        } else if (!s.page_in_granular_scopes) {
          console.log('  The stored META_SYSTEM_USER_TOKEN has page scopes but is NOT granular-targeted to this Page; re-assign Page ' + PAGE_ID + '.');
        }
      } else if (!report.systemUserToken.is_present) {
        console.log('  META_SYSTEM_USER_TOKEN is missing - generate the System User token first, then save it.');
      }
      console.log('');
      console.log('OWNER ACTION REQUIRED (no token can be minted or refreshed by this script):');
      console.log('  Option A - re-issue the Page token: log in to Facebook and re-authorize the app,');
      console.log('    then store a fresh Page access token for Page ' + PAGE_ID + ' as Secret Manager secret');
      console.log('    ' + STORE_SECRET + ' (new version).');
      console.log('  Option B - regenerate the System User token: Meta Business Settings -> Users -> System Users ->');
      console.log('    BossMind Resumora (' + SYSTEM_USER_ID + ') -> Generate New Token -> app ' + APP_ID + ',');
      console.log('    tick pages_manage_posts + pages_read_engagement + pages_show_list (optional read_insights),');
      console.log('    keep ads_management/ads_read/business_management/public_profile; assign Page ' + PAGE_ID + ';');
      console.log('    save via scripts/save-meta-token.ps1 (or npm run meta:save-token), then rerun');
      console.log('    "node scripts/meta-page-token.mjs --store" to derive + persist the Page token.');
    }
  }

  if (validPageToken) {
    process.exit(0);
  }
  process.exit(2);
}

main().catch((err) => {
  console.error('ERROR: ' + redact(err?.message || String(err), [env('META_ADS_ACCESS_TOKEN')]));
  process.exit(1);
});

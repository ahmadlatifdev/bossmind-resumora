'use strict';

const { createHmac, createHash, timingSafeEqual, randomUUID } = require('node:crypto');
const { languageAction, resolveFacebookFaq } = require('./facebookSupportFaq');

const DAY_MS = 24 * 60 * 60 * 1000;
const PERMISSIONS = Object.freeze({
  messenger: ['pages_show_list', 'pages_manage_metadata', 'pages_messaging'],
  comment: ['pages_show_list', 'pages_manage_metadata', 'pages_read_engagement', 'pages_read_user_content', 'pages_manage_engagement'],
});
const STORE_METHODS = ['enqueueBatch', 'claimEvent', 'markSending', 'markSent', 'markUncertain', 'markSkipped', 'getLanguage', 'setLanguage'];
const SAFE_ID = /^[A-Za-z0-9_-]{1,512}$/;
const PAGE_ID = /^\d{1,40}$/;
const response = (status, body) => ({ status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }, body });
const digest = (value) => createHash('sha256').update(value).digest('hex');
function timestamp(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? (number < 1e12 ? number * 1000 : number) : null;
}
function header(headers, name) {
  if (headers && typeof headers.get === 'function') return headers.get(name);
  const entry = Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name);
  return entry ? entry[1] : null;
}
function validSignature(rawBody, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || typeof signature !== 'string' || !/^sha256=[a-fA-F0-9]{64}$/.test(signature) || !secret) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const actual = Buffer.from(signature.slice(7), 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function normalizeEvents(payload, pageId, now, channels) {
  if (!payload || payload.object !== 'page' || !Array.isArray(payload.entry) || payload.entry.length > 100) throw new Error('invalid_payload');
  const events = [];
  for (const entry of payload.entry) {
    if (!entry || String(entry.id) !== pageId) throw new Error('wrong_page');
    if (channels.messenger && Array.isArray(entry.messaging)) {
      for (const item of entry.messaging) {
        const sender = String(item?.sender?.id || '');
        if (!PAGE_ID.test(sender) || sender === pageId || String(item?.recipient?.id || '') !== pageId || item?.message?.is_echo) continue;
        const message = item.message;
        const postback = item.postback;
        if (!message && !postback) continue; // delivery/read/other callbacks
        const at = timestamp(item.timestamp);
        if (!at || at > now + 60_000 || now - at >= DAY_MS) continue;
        const payloadText = message?.quick_reply?.payload || postback?.payload || '';
        const explicitLanguage = languageAction(payloadText);
        // Unknown postbacks must not be interpreted as bot instructions.
        if (postback && !explicitLanguage) continue;
        // Message IDs are opaque, not Graph object path IDs (historically they
        // include dots/colons and can use base64 punctuation).
        const sourceId = message ? message.mid : postback?.mid || digest(`${sender}|${at}|${payloadText}`);
        if (typeof sourceId !== 'string' || !sourceId || sourceId.length > 1024 || /[\u0000-\u001f]/.test(sourceId)) continue;
        const text = typeof message?.text === 'string' ? message.text.slice(0, 4000) : '';
        if (!text && !explicitLanguage && !message?.attachments?.length) continue;
        events.push({ id: `fb:${pageId}:messenger:${digest(sourceId)}`, pageId, channel: 'messenger', sourceId, recipientId: sender, at, text, explicitLanguage });
      }
    }
    if (channels.comment && Array.isArray(entry.changes)) {
      for (const change of entry.changes) {
        const value = change?.value;
        if (change?.field !== 'feed' || value?.item !== 'comment' || value?.verb !== 'add') continue;
        const author = String(value.from?.id || '');
        const commentId = String(value.comment_id || '');
        const postId = String(value.post_id || '');
        const at = timestamp(value.created_time || entry.time);
        if (!PAGE_ID.test(author) || author === pageId || !SAFE_ID.test(commentId) || !postId.startsWith(`${pageId}_`) || !SAFE_ID.test(postId) || !at || at > now + 60_000) continue;
        events.push({ id: `fb:${pageId}:comment:${digest(commentId)}`, pageId, channel: 'comment', sourceId: commentId, commentId, postId, at, text: typeof value.message === 'string' ? value.message.slice(0, 4000) : '' });
      }
    }
  }
  return [...new Map(events.map((event) => [event.id, event])).values()];
}

/**
 * Framework independent. No production in-memory fallback exists.
 * getAuthorization must return CURRENT provider-verified Page grants and tasks.
 * See docs/facebook-support-activation.md for atomic durable-store semantics.
 */
function createFacebookSupport({ config = {}, store, transport, getAuthorization, now = Date.now, workerId = randomUUID() } = {}) {
  const pageId = String(config.pageId || '');
  const channels = { messenger: config.messengerEnabled === true, comment: config.commentsEnabled === true };
  const maxBodyBytes = Math.min(Math.max(Number(config.maxBodyBytes) || 262144, 1024), 1048576);
  const leaseMs = Math.min(Math.max(Number(config.claimLeaseMs) || 30000, 1000), 120000);

  async function readiness() {
    if (config.enabled !== true) return { enabled: false, reason: 'disabled' };
    if (!PAGE_ID.test(pageId) || typeof config.appSecret !== 'string' || !config.appSecret || typeof config.verifyToken !== 'string' || !config.verifyToken || (!channels.messenger && !channels.comment)) return { enabled: false, reason: 'configuration_incomplete' };
    if (!store || STORE_METHODS.some((key) => typeof store[key] !== 'function') || !transport || typeof getAuthorization !== 'function') return { enabled: false, reason: 'integration_incomplete' };
    if ((channels.messenger && typeof transport.sendMessengerReply !== 'function') || (channels.comment && typeof transport.sendCommentReply !== 'function')) return { enabled: false, reason: 'integration_incomplete' };
    let grant;
    try { grant = await getAuthorization({ pageId }); } catch { return { enabled: false, reason: 'authorization_unavailable' }; }
    if (!grant || grant.active !== true || String(grant.pageId) !== pageId) return { enabled: false, reason: 'page_not_authorized' };
    if (!Array.isArray(grant.permissions) || !Array.isArray(grant.tasks)) return { enabled: false, reason: 'authorization_incomplete' };
    const permissions = new Set(grant.permissions || []);
    const required = [...new Set(Object.entries(channels).flatMap(([channel, selected]) => selected ? PERMISSIONS[channel] : []))];
    const missingPermissions = required.filter((permission) => !permissions.has(permission));
    if (missingPermissions.length) return { enabled: false, reason: 'missing_permissions', missingPermissions };
    const tasks = new Set(grant.tasks || []);
    if ((channels.messenger && !tasks.has('MESSAGING')) || (channels.comment && !tasks.has('MODERATE'))) return { enabled: false, reason: 'missing_page_tasks' };
    return { enabled: true, pageId, channels: { ...channels } };
  }

  async function handleVerification(request = {}) {
    // A challenge proves endpoint control, not send authorization or activation.
    if (typeof config.verifyToken !== 'string' || !config.verifyToken) return response(503, 'Verification unconfigured');
    const query = request.query || {};
    const token = query['hub.verify_token'];
    const challenge = query['hub.challenge'];
    if (query['hub.mode'] !== 'subscribe' || typeof token !== 'string' || typeof challenge !== 'string' || challenge.length > 1024 || token.length !== config.verifyToken.length) return response(403, 'Verification failed');
    const actual = Buffer.from(token);
    const expected = Buffer.from(config.verifyToken);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return response(403, 'Verification failed');
    return response(200, challenge);
  }

  async function handleDelivery(request = {}) {
    if (config.enabled !== true) return response(503, 'Service inactive');
    const rawBody = request.rawBody;
    if (!Buffer.isBuffer(rawBody)) return response(400, 'Raw body required');
    if (rawBody.length > maxBodyBytes) return response(413, 'Payload too large');
    if (!validSignature(rawBody, header(request.headers, 'x-hub-signature-256'), config.appSecret)) return response(401, 'Invalid signature');
    if (!(await readiness()).enabled) return response(503, 'Service inactive');
    let events;
    try { events = normalizeEvents(JSON.parse(rawBody.toString('utf8')), pageId, now(), channels); }
    catch (error) { return response(error.message === 'wrong_page' ? 403 : 400, 'Invalid Page payload'); }
    try {
      // Atomic durable insertion of all new event IDs, unique by ID. No send here.
      if (events.length && await store.enqueueBatch({ events, receivedAt: now() }) !== true) throw new Error('queue_not_committed');
    } catch { return response(503, 'Queue unavailable'); }
    return response(200, 'EVENT_RECEIVED');
  }

  async function processQueuedEvent(eventId) {
    if (!(await readiness()).enabled) return { status: 'blocked', reason: 'service_inactive' };
    const claim = await store.claimEvent({ eventId, workerId, now: now(), leaseMs });
    if (!claim) return { status: 'not_claimed' };
    const { event, claimToken } = claim;
    const base = { eventId, claimToken };
    const skip = async (reason) => {
      const committed = await store.markSkipped({ ...base, reason, at: now() });
      return committed === true ? { status: 'skipped', reason } : { status: 'blocked', reason: 'skip_not_committed' };
    };
    if (!event || event.id !== eventId || event.pageId !== pageId || !channels[event.channel]) return skip('invalid_stored_event');
    if (event.channel === 'messenger' && (!PAGE_ID.test(String(event.recipientId)) || event.recipientId === pageId || !Number.isFinite(event.at) || now() - event.at >= DAY_MS || event.at > now() + 60_000)) return skip('messaging_window_closed');
    if (event.channel === 'comment' && (!SAFE_ID.test(String(event.commentId || '')) || !String(event.postId || '').startsWith(`${pageId}_`))) return skip('invalid_stored_event');
    let reply;
    try {
      const preference = event.channel === 'messenger' ? await store.getLanguage({ pageId, recipientId: event.recipientId }) : null;
      const savedLanguage = preference?.source === 'explicit' ? preference.language : null;
      reply = resolveFacebookFaq({ text: event.text, channel: event.channel, explicitLanguage: event.explicitLanguage, savedLanguage });
      if (reply.skip) return skip('irrelevant_comment');
      if (event.channel === 'messenger' && event.explicitLanguage && await store.setLanguage({ pageId, recipientId: event.recipientId, language: reply.language, source: 'explicit', at: event.at }) !== true) return { status: 'blocked', reason: 'language_preference_not_committed' };
      if (!(await readiness()).enabled) return skip('authorization_changed');
      // Commit the no-blind-retry fence BEFORE crossing the network boundary.
      if (await store.markSending({ ...base, at: now(), intent: reply.intent, language: reply.language, handoff: reply.handoff }) !== true) return { status: 'blocked', reason: 'sending_claim_not_committed' };
    } catch { return { status: 'blocked', reason: 'pre_send_persistence_unavailable' }; }

    let result;
    try {
      result = event.channel === 'messenger'
        ? await transport.sendMessengerReply({ pageId, recipientId: event.recipientId, text: reply.text, quickReplies: reply.quickReplies })
        : await transport.sendCommentReply({ pageId, commentId: event.commentId, text: reply.text });
    } catch { result = { outcome: 'uncertain' }; }
    if (result?.outcome === 'sent' && typeof result.id === 'string' && result.id.length > 0 && result.id.length <= 1024) {
      const receipt = { id: result.id, channel: event.channel, language: reply.language, intent: reply.intent, handoff: reply.handoff, at: now() };
      try { if (await store.markSent({ ...base, receipt }) !== true) throw new Error('receipt_not_committed'); }
      catch { try { await store.markUncertain({ ...base, reason: 'receipt_persistence_failed', at: now(), knownReceipt: receipt }); } catch {} return { status: 'uncertain', reason: 'receipt_persistence_failed' }; }
      return { status: 'sent', receipt };
    }
    if (result?.outcome === 'rejected') {
      const committed = await store.markSkipped({ ...base, reason: 'provider_rejected', at: now() });
      return committed === true ? { status: 'rejected' } : { status: 'uncertain', reason: 'rejection_not_committed' };
    }
    try { await store.markUncertain({ ...base, reason: 'transport_outcome_unknown', at: now() }); } catch {}
    return { status: 'uncertain', reason: 'transport_outcome_unknown' };
  }

  return {
    readiness,
    handleVerification,
    handleDelivery,
    processQueuedEvent,
    async handleWebhook(request = {}) {
      if (request.method === 'GET') return handleVerification(request);
      if (request.method === 'POST') return handleDelivery(request);
      return response(405, 'Method not allowed');
    },
  };
}

// Optional transport. Does not run at import or factory creation. Tokens are
// supplied privately by the host; they are never put in URLs or error messages.
function createGraphTransport({ graphVersion = 'v27.0', getPageAccessToken, fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  if (!/^v\d+\.\d+$/.test(graphVersion) || typeof getPageAccessToken !== 'function' || typeof fetchImpl !== 'function') throw new TypeError('Invalid Graph transport configuration');
  const boundedTimeout = Math.min(Math.max(Number(timeoutMs) || 8000, 1000), 15000);
  async function send(pageId, objectId, edge, body, receiptField) {
    if (!PAGE_ID.test(String(pageId)) || !SAFE_ID.test(String(objectId))) return { outcome: 'rejected' };
    let token;
    try { token = await getPageAccessToken({ pageId }); } catch { return { outcome: 'rejected' }; }
    if (typeof token !== 'string' || !token) return { outcome: 'rejected' };
    let result;
    try {
      result = await fetchImpl(`https://graph.facebook.com/${graphVersion}/${encodeURIComponent(objectId)}/${edge}`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(boundedTimeout),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await result.json();
      if (result.ok && typeof data?.[receiptField] === 'string' && data[receiptField]) return { outcome: 'sent', id: data[receiptField] };
      if (result.status >= 400 && result.status < 500 && data?.error && !data[receiptField]) return { outcome: 'rejected' };
    } catch {}
    return { outcome: 'uncertain' };
  }
  return {
    sendMessengerReply: ({ pageId, recipientId, text, quickReplies }) => send(pageId, pageId, 'messages', { messaging_type: 'RESPONSE', recipient: { id: recipientId }, message: { text, ...(quickReplies?.length ? { quick_replies: quickReplies } : {}) } }, 'message_id'),
    sendCommentReply: ({ pageId, commentId, text }) => send(pageId, commentId, 'comments', { message: text }, 'id'),
  };
}

module.exports = { createFacebookSupport, createGraphTransport, validSignature, PERMISSIONS, DAY_MS };

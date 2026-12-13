/**
 * Lightweight in-memory sliding-window rate limiter for Cloud Functions Gen2.
 *
 * Guards public endpoints (checkout / chat) against scripted abuse and simple
 * DDoS by capping requests-per-minute per client IP.
 *
 * IMPORTANT LIMITATION: state is per-function-instance (Gen2 autoscales), so a
 * determined distributed attacker could spread across instances. This is a
 * first-line guard — not a substitute for a shared store (Memorystore/Redis) or
 * a CDN/WAF edge rate-limit. Documented in docs/RUNBOOK.md as a hardening
 * follow-up.
 */
'use strict';

/** key -> sorted array of timestamps (ms) within the current window */
const buckets = new Map();

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX = 5;

/** Extract the best-effort client IP (Cloud Run sets X-Forwarded-For). */
function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || req.headers['X-Forwarded-For'] || '');
  const first = xff.split(',')[0].trim();
  if (first) return first;
  if (req.socket && req.socket.remoteAddress) return req.socket.remoteAddress;
  return req.ip || 'unknown';
}

/**
 * @param {string} prefix   e.g. 'checkout' or 'chat'
 * @param {object} req      Express-style request
 * @param {{ windowMs?: number, max?: number }} [opts]
 * @returns {boolean} true if the request is allowed
 */
function rateLimit(prefix, req, opts = {}) {
  const windowMs = Number(opts.windowMs) || DEFAULT_WINDOW_MS;
  const max = Number(opts.max) || DEFAULT_MAX;
  const key = prefix + ':' + clientIp(req);
  const now = Date.now();

  const list = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    buckets.set(key, list);
    return false;
  }
  list.push(now);
  buckets.set(key, list);

  // Opportunistic cleanup to bound memory (avoid unbounded Map growth).
  if (buckets.size > 20000) {
    for (const [k, arr] of buckets) {
      const fresh = arr.filter((t) => now - t < windowMs);
      if (fresh.length === 0) buckets.delete(k);
      else buckets.set(k, fresh);
    }
  }
  return true;
}

module.exports = { rateLimit, clientIp };

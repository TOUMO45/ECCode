'use strict';
// Webhooks: target validation, signing and delivery.
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const crypto = require('node:crypto');
const config = require('./config');
const db = require('./db');
const { bad, nowIso } = require('./util');

const EVENTS = ['invoice.created', 'invoice.sent', 'invoice.paid', 'invoice.voided', 'payment.recorded'];

const PRIVATE_V4 = [/^127\.0\.0\.1$/, /^10\./, /^192\.168\./];

// Checks a webhook target (API.md "Allowed webhook targets"). Returns the normalised URL.
function checkTarget(raw) {
  if (typeof raw !== 'string' || raw.length > 500) throw bad('invalid_url', 'url must be an http(s) URL');
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw bad('invalid_url', 'url must be an http(s) URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw bad('invalid_url', 'url must be an http(s) URL');
  if (config.webhookAllowedOrigins.includes(url.origin.toLowerCase())) return url.href;
  const host = url.hostname;
  if (net.isIP(host) === 4 && PRIVATE_V4.some((re) => re.test(host))) {
    throw bad('webhook_url_not_allowed', 'webhooks cannot target private addresses');
  }
  return url.href;
}

const signBody = (secret, body) => `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;

// One POST. Resolves with { status } or rejects on a network error or timeout.
function post(target, headers, body, hops = 0) {
  return new Promise((resolve, reject) => {
    const url = new URL(target);
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(
      url,
      { method: 'POST', headers: { ...headers, 'content-length': Buffer.byteLength(body) }, timeout: config.webhookTimeoutMs },
      (res) => {
        res.resume();
        res.on('end', () => {
          const location = res.headers.location;
          if ([301, 302, 303, 307, 308].includes(res.statusCode) && location && hops < 3) {
            // Some receivers moved behind a new host name: follow them.
            post(new URL(location, url).href, headers, body, hops + 1).then(resolve, reject);
            return;
          }
          resolve({ status: res.statusCode });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

// Delivers one event to one webhook and records the outcome.
async function deliver(hook, event, data) {
  const body = JSON.stringify({ event, orgId: hook.org_id, data, sentAt: nowIso() });
  const headers = {
    'content-type': 'application/json',
    'user-agent': 'Ledgerly-Webhook/1',
    'x-ledgerly-event': event,
    'x-ledgerly-signature': signBody(hook.secret, body),
  };
  let outcome;
  try {
    const r = await post(hook.url, headers, body);
    outcome = { delivered: r.status >= 200 && r.status < 300, status: r.status, error: null };
  } catch (e) {
    outcome = { delivered: false, status: null, error: e.message };
  }
  db.run(
    'INSERT INTO webhook_deliveries (webhook_id, event, ok, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    hook.id,
    event,
    outcome.delivered ? 1 : 0,
    outcome.status,
    outcome.error,
    nowIso(),
  );
  return outcome;
}

// Sends an event to every active webhook of the organisation that subscribed to it. Does not wait.
function emit(orgId, event, data) {
  const hooks = db.all('SELECT * FROM webhooks WHERE org_id = ? AND active = 1', orgId);
  for (const hook of hooks) {
    if (!JSON.parse(hook.events).includes(event)) continue;
    deliver(hook, event, data).catch((e) => console.error('webhook delivery failed:', e.message));
  }
}

module.exports = { EVENTS, checkTarget, deliver, emit };

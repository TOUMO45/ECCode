'use strict';
// Webhooks: target validation, signing and delivery.
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const dns = require('node:dns');
const crypto = require('node:crypto');
const config = require('./config');
const db = require('./db');
const { bad, nowIso } = require('./util');

const EVENTS = ['invoice.created', 'invoice.sent', 'invoice.paid', 'invoice.voided', 'payment.recorded'];

const notAllowed = (message = 'webhooks cannot target this address') => bad('webhook_url_not_allowed', message);
const invalidUrl = () => bad('invalid_url', 'url must be an absolute http:// or https:// URL');

// ---- addresses ----------------------------------------------------------------------------------------

// [a, b, c, d] of a dotted IPv4 address.
const v4Bytes = (ip) => ip.split('.').map(Number);

// The 16 bytes of an IPv6 address in any textual form net.isIPv6 accepts, or null.
function v6Bytes(ip) {
  let text = ip;
  const zone = text.indexOf('%');
  if (zone !== -1) text = text.slice(0, zone);
  if (!net.isIPv6(text)) return null;
  const lastColon = text.lastIndexOf(':');
  let tail = [];
  if (text.includes('.')) {
    // the last 32 bits written as a.b.c.d
    tail = v4Bytes(text.slice(lastColon + 1));
    text = `${text.slice(0, lastColon)}:0:0`;
  }
  const halves = text.split('::');
  const groups = (part) => (part ? part.split(':') : []);
  let words;
  if (halves.length === 2) {
    const left = groups(halves[0]);
    const right = groups(halves[1]);
    const missing = 8 - left.length - right.length;
    if (missing < 0) return null;
    words = [...left, ...new Array(missing).fill('0'), ...right];
  } else {
    words = groups(text);
  }
  if (words.length !== 8) return null;
  const bytes = [];
  for (const w of words) {
    const n = parseInt(w, 16);
    if (!(n >= 0 && n <= 0xffff)) return null;
    bytes.push(n >> 8, n & 0xff);
  }
  if (tail.length === 4) bytes.splice(12, 4, ...tail);
  return bytes;
}

// API.md "Allowed webhook targets", rule 3, IPv4 column.
function forbiddenV4([a, b]) {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

// Rule 3, IPv6 column.
function forbiddenV6(bytes) {
  const zeroUntil = (n) => bytes.slice(0, n).every((x) => x === 0);
  if (zeroUntil(15) && (bytes[15] === 0 || bytes[15] === 1)) return true; // :: and ::1
  if ((bytes[0] & 0xfe) === 0xfc) return true; // fc00::/7
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true; // fe80::/10
  if (zeroUntil(10) && bytes[10] === 0xff && bytes[11] === 0xff) return forbiddenV4(bytes.slice(12)); // ::ffff:a.b.c.d
  return false;
}

// True when the address (text, as node gives or takes it) may be contacted. Anything that is not clearly an
// allowed address is refused.
function addressAllowed(ip) {
  const family = net.isIP(ip);
  if (family === 4) return !forbiddenV4(v4Bytes(ip));
  const bytes = v6Bytes(String(ip));
  if (!bytes) return false;
  return !forbiddenV6(bytes);
}

// Every address of a host name. Rejects when the name does not resolve (or not in time).
function resolveAll(hostname) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('dns timeout')), config.webhookTimeoutMs);
    dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      clearTimeout(timer);
      if (err || !Array.isArray(addresses) || addresses.length === 0) reject(err || new Error('no address'));
      else resolve(addresses);
    });
  });
}

// The origins of WEBHOOK_ALLOWED_ORIGINS, in the form URL.origin gives.
const allowedOrigins = new Set(
  config.webhookAllowedOrigins.map((entry) => {
    try {
      const u = new URL(entry);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : entry;
    } catch {
      return entry;
    }
  }),
);

// Checks a webhook target (API.md "Allowed webhook targets"). Resolves with
// { href, addresses }: addresses is the list of checked addresses the request must connect to, or null when
// the origin is on the allow list. Rejects with invalid_url or webhook_url_not_allowed.
async function inspectTarget(raw) {
  if (typeof raw !== 'string' || raw.length > 500) throw invalidUrl();
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw invalidUrl();
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw invalidUrl();
  if (!url.hostname) throw invalidUrl();
  if (url.username !== '' || url.password !== '' || /^[a-z]+:\/*[^/?#]*@/i.test(raw.trim())) throw notAllowed('a webhook URL cannot have a user name or password');
  if (allowedOrigins.has(url.origin)) return { href: url.href, addresses: null };

  let host = url.hostname;
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  let addresses;
  if (net.isIP(host)) {
    addresses = [{ address: host, family: net.isIP(host) }];
  } else {
    try {
      addresses = await resolveAll(host);
    } catch {
      throw notAllowed('the host of the webhook URL does not resolve');
    }
  }
  for (const a of addresses) {
    if (!a || typeof a.address !== 'string' || !addressAllowed(a.address)) throw notAllowed();
  }
  return { href: url.href, addresses: addresses.map((a) => ({ address: a.address, family: net.isIP(a.address) })) };
}

// Returns the normalised URL of an allowed target.
async function checkTarget(raw) {
  return (await inspectTarget(raw)).href;
}

const signBody = (secret, body) => `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;

// One POST to a checked target. Resolves with { status } or rejects on a network error or timeout. A redirect
// is never followed: its status is simply the answer. When addresses is given, the connection goes to one of
// those checked addresses and to nothing else, whatever the name resolves to by now.
function post(target, headers, body, deadline) {
  return new Promise((resolve, reject) => {
    const url = new URL(target.href);
    const lib = url.protocol === 'https:' ? https : http;
    const options = {
      method: 'POST',
      agent: false,
      headers: { ...headers, 'content-length': Buffer.byteLength(body), connection: 'close' },
    };
    if (target.addresses) {
      const pinned = target.addresses;
      options.lookup = (hostname, opts, cb) => {
        const callback = typeof opts === 'function' ? opts : cb;
        const wanted = opts && typeof opts === 'object' && opts.family ? pinned.filter((a) => a.family === opts.family) : pinned;
        if (wanted.length === 0) {
          callback(Object.assign(new Error('no checked address for this host'), { code: 'ENOTFOUND' }));
          return;
        }
        if (opts && typeof opts === 'object' && opts.all) callback(null, wanted.map((a) => ({ address: a.address, family: a.family })));
        else callback(null, wanted[0].address, wanted[0].family);
      };
    }
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn(value);
    };
    const req = lib.request(url, options, (res) => {
      const status = res.statusCode;
      finish(resolve, { status });
      // The body is of no interest: stop reading and close.
      res.resume();
      res.on('error', () => {});
      const closer = setTimeout(() => req.destroy(), 1000);
      closer.unref();
      res.on('end', () => {
        clearTimeout(closer);
        req.destroy();
      });
    });
    const timer = setTimeout(() => {
      finish(reject, new Error('timeout'));
      req.destroy();
    }, Math.max(1, deadline - Date.now()));
    req.on('error', (e) => finish(reject, e));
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
  const deadline = Date.now() + config.webhookTimeoutMs;
  let target = null;
  try {
    // The rules are applied again now: the URL may be old, and a name may resolve differently today.
    target = await inspectTarget(hook.url);
  } catch {
    outcome = { delivered: false, status: null, error: 'target not allowed' };
  }
  if (target) {
    try {
      const r = await post(target, headers, body, deadline);
      outcome = { delivered: r.status >= 200 && r.status < 300, status: r.status, error: null };
    } catch (e) {
      outcome = { delivered: false, status: null, error: e.message === 'timeout' ? 'timeout' : String(e.code || 'request failed') };
    }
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

module.exports = { EVENTS, checkTarget, addressAllowed, deliver, emit };

'use strict';
// A small router on node:http: route table, JSON bodies, authentication and error replies.
const config = require('./config');
const { authenticate, requireRole } = require('./auth');
const { HttpError, bad } = require('./util');

const routes = [];

// add('GET', '/invoices/:id', handler, { auth: false })
// add('DELETE', '/invoices/:id', handler, { role: 'admin' }): the lowest role that may use the route. It is
// checked before anything else about the request, so that 403 comes before every 400, 404, 409 and 422.
function add(method, pattern, handler, options = {}) {
  routes.push({ method, parts: pattern.split('/').filter(Boolean), handler, auth: options.auth !== false, role: options.role || null });
}

function match(method, pathname) {
  const segments = pathname.split('/').filter(Boolean);
  let pathExists = false;
  for (const route of routes) {
    if (route.parts.length !== segments.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < segments.length; i++) {
      const part = route.parts[i];
      if (part.startsWith(':')) {
        try {
          params[part.slice(1)] = decodeURIComponent(segments[i]);
        } catch {
          throw bad('bad_request', 'the path is not valid');
        }
      } else if (part !== segments[i]) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    pathExists = true;
    if (route.method === method) return { route, params };
  }
  if (pathExists) throw new HttpError(405, 'method_not_allowed', 'this method is not supported here');
  throw new HttpError(404, 'not_found', 'no such route');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > config.maxBodyBytes) tooLarge = true;
      else chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) reject(new HttpError(413, 'too_large', 'the request body is too large'));
      else resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

async function parseBody(req) {
  if (req.method === 'GET' || req.method === 'DELETE' || req.method === 'HEAD') return {};
  const raw = await readBody(req);
  if (raw.length === 0) return {};
  let body;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    throw bad('invalid_json', 'the body is not valid JSON');
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw bad('invalid_body', 'the body must be a JSON object');
  return body;
}

function send(res, status, headers, body) {
  res.writeHead(status, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  res.end(body);
}

function sendJson(res, status, data) {
  send(res, status, { 'content-type': 'application/json; charset=utf-8' }, JSON.stringify(data));
}

// Replies a handler can return.
const json = (status, data) => ({ status, data });
const empty = () => ({ status: 204 });
const raw = (status, headers, body) => ({ status, headers, body });

async function handle(req, res) {
  try {
    let url;
    try {
      url = new URL(req.url, 'http://ledgerly.local');
    } catch {
      throw bad('bad_request', 'the path is not valid');
    }
    const { route, params } = match(req.method, url.pathname);
    let user = route.auth ? authenticate(req) : null;
    if (user && route.role) requireRole(user, route.role);
    const query = Object.fromEntries(url.searchParams);
    const body = await parseBody(req);
    if (route.auth) {
      // Reading the body takes time: the token may have been revoked or the role changed meanwhile.
      user = authenticate(req);
      if (route.role) requireRole(user, route.role);
    }
    const reply = await route.handler({ req, params, query, body, user });
    if (reply.headers) send(res, reply.status, reply.headers, reply.body);
    else if (reply.status === 204) send(res, 204, {}, undefined);
    else sendJson(res, reply.status, reply.data);
  } catch (e) {
    if (e instanceof HttpError) {
      const headers = e.headers || {};
      send(res, e.status, { 'content-type': 'application/json; charset=utf-8', ...headers }, JSON.stringify({ error: e.code, message: e.message }));
      return;
    }
    console.error(`${req.method} ${String(req.url).split('?')[0]} failed:`, e && e.message);
    if (!res.headersSent) sendJson(res, 500, { error: 'internal', message: 'internal error' });
    else res.end();
  }
}

module.exports = { add, handle, json, empty, raw };

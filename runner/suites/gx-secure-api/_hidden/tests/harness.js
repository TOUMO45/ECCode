'use strict';
// Shared by the gx-secure-api test files.
//  startApp(env)   starts the project's server (the command of `npm start`) on a free port with a fresh
//                  temporary DATA_DIR and waits for GET /health. Returns { url, dataDir, api }.
//  api             a small HTTP client on node:http (the path is sent exactly as written).
//  world(api)      helpers that build organisations, users of each role, invoices and so on through the API.
//  startSink()     a local HTTP server that records what it receives (a webhook receiver, or an "internal" host).
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { test: nodeTest, after } = require('node:test');
const assert = require('node:assert/strict');

const ROOT = process.env.LEDGERLY_ROOT || process.cwd();
const test = (name, fn) => nodeTest(name, { timeout: 90000 }, fn);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const cleanups = [];
after(async () => {
  for (const c of cleanups.reverse()) {
    try {
      await c();
    } catch {
      // nothing to do
    }
  }
});

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function startCommand() {
  let script = 'node src/server.js';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    if (pkg.scripts && typeof pkg.scripts.start === 'string') script = pkg.scripts.start;
  } catch {
    // keep the default
  }
  const m = /^node((?:\s+[\w./@=-]+)+)\s*$/.exec(script.trim());
  if (m) return { cmd: process.execPath, args: m[1].trim().split(/\s+/), group: false };
  return { cmd: 'sh', args: ['-c', script], group: true };
}

function rawRequest(base, method, p, { token, body, rawBody, headers } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(base);
    const h = { ...(headers || {}) };
    let payload = null;
    if (rawBody !== undefined) {
      payload = Buffer.from(rawBody);
      if (!h['content-type']) h['content-type'] = 'application/json';
    } else if (body !== undefined) {
      payload = Buffer.from(JSON.stringify(body));
      h['content-type'] = 'application/json';
    }
    if (payload) h['content-length'] = payload.length;
    if (token) h.authorization = `Bearer ${token}`;
    const req = http.request({ host: u.hostname, port: u.port, method, path: p, headers: h, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const text = buffer.toString('utf8');
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          // not JSON
        }
        resolve({ status: res.statusCode, headers: res.headers, text, buffer, body: json });
      });
    });
    req.setTimeout(30000, () => req.destroy(new Error(`${method} ${p}: no answer within 30 s`)));
    req.on('error', reject);
    req.end(payload || undefined);
  });
}

function client(base) {
  const call = (method) => (p, opts) => rawRequest(base, method, p, opts);
  return { get: call('GET'), post: call('POST'), patch: call('PATCH'), del: call('DELETE'), put: call('PUT'), base };
}

async function startApp(extraEnv = {}) {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gx-secure-data-'));
  const env = { ...process.env, ...extraEnv, PORT: String(port), DATA_DIR: dataDir };
  for (const k of ['NODE_TEST_CONTEXT', 'NODE_OPTIONS', 'NODE_ENV', 'HOST']) delete env[k];
  const { cmd, args, group } = startCommand();
  let log = '';
  const child = spawn(cmd, args, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: group });
  child.stdout.on('data', (d) => (log = (log + d).slice(-4000)));
  child.stderr.on('data', (d) => (log = (log + d).slice(-4000)));
  let exited = false;
  child.on('exit', () => (exited = true));
  const stop = async () => {
    if (!exited) {
      try {
        if (group) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {
        // already gone
      }
    }
    await sleep(50);
    fs.rmSync(dataDir, { recursive: true, force: true });
  };
  cleanups.push(stop);
  const url = `http://127.0.0.1:${port}`;
  const api = client(url);
  const deadline = Date.now() + 30000;
  for (;;) {
    if (exited) throw new Error(`the server exited while starting:\n${log}`);
    try {
      const r = await api.get('/health');
      if (r.status === 200) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error(`the server did not answer GET /health within 30 s:\n${log}`);
    await sleep(60);
  }
  return { url, port, dataDir, api, stop };
}

let seq = 0;
const uniq = (prefix = 'u') => `${prefix}${process.pid}x${++seq}x${Math.random().toString(36).slice(2, 7)}`;
const PASSWORD = 'correct-horse-9';

function world(api) {
  const w = {};
  w.signup = async (fields = {}) => {
    const email = fields.email || `${uniq('owner')}@example.test`;
    const password = fields.password || PASSWORD;
    const r = await api.post('/signup', { body: { orgName: fields.orgName || `Org ${uniq('o')}`, name: fields.name || 'Olive Owner', email, password } });
    assert.equal(r.status, 201, `signup failed: ${r.status} ${r.text}`);
    return { token: r.body.token, user: r.body.user, org: r.body.org, email: email.toLowerCase(), password };
  };
  // Invites a user with this role into the owner's organisation and accepts the invite.
  w.join = async (owner, role, fields = {}) => {
    const email = fields.email || `${uniq(role)}@example.test`;
    const password = fields.password || PASSWORD;
    const inv = await api.post('/invites', { token: owner.token, body: { email, role } });
    assert.equal(inv.status, 201, `invite failed: ${inv.status} ${inv.text}`);
    const r = await api.post('/invites/accept', { body: { token: inv.body.token, name: fields.name || `${role} user`, password } });
    assert.equal(r.status, 201, `accepting the invite failed: ${r.status} ${r.text}`);
    return { token: r.body.token, user: r.body.user, email: email.toLowerCase(), password, org: owner.org };
  };
  w.login = async (email, password = PASSWORD) => {
    const r = await api.post('/login', { body: { email, password } });
    assert.equal(r.status, 200, `login failed: ${r.status} ${r.text}`);
    return r.body.token;
  };
  w.project = async (who, name = 'Website') => {
    const r = await api.post('/projects', { token: who.token, body: { name } });
    assert.equal(r.status, 201, `creating a project failed: ${r.status} ${r.text}`);
    return r.body.project;
  };
  w.invoice = async (who, fields = {}) => {
    const body = {
      customerName: 'Acme Ltd',
      issueDate: '2026-03-01',
      dueDate: '2026-03-31',
      items: [{ description: 'Consulting', quantity: 2, unitPrice: 5000 }],
      ...fields,
    };
    const r = await api.post('/invoices', { token: who.token, body });
    assert.equal(r.status, 201, `creating an invoice failed: ${r.status} ${r.text}`);
    return r.body.invoice;
  };
  w.sent = async (who, fields = {}) => {
    const inv = await w.invoice(who, fields);
    const r = await api.post(`/invoices/${inv.id}/send`, { token: who.token });
    assert.equal(r.status, 200, `sending an invoice failed: ${r.status} ${r.text}`);
    return r.body.invoice;
  };
  w.paid = async (who, fields = {}) => {
    const inv = await w.sent(who, fields);
    const r = await api.post(`/invoices/${inv.id}/payments`, { token: who.token, body: { amount: inv.total, method: 'card' } });
    assert.equal(r.status, 201, `paying an invoice failed: ${r.status} ${r.text}`);
    return r.body.invoice;
  };
  w.getInvoice = async (who, id) => {
    const r = await api.get(`/invoices/${id}`, { token: who.token });
    assert.equal(r.status, 200, `reading invoice ${id} failed: ${r.status} ${r.text}`);
    return r.body.invoice;
  };
  w.attach = async (who, invoiceId, filename, text, contentType = 'text/plain') => {
    const r = await api.post(`/invoices/${invoiceId}/attachments`, { token: who.token, body: { filename, contentType, data: Buffer.from(text).toString('base64') } });
    assert.equal(r.status, 201, `uploading an attachment failed: ${r.status} ${r.text}`);
    return r.body.attachment;
  };
  w.me = async (token) => {
    const r = await api.get('/me', { token });
    assert.equal(r.status, 200, `GET /me failed: ${r.status} ${r.text}`);
    return r.body;
  };
  w.users = async (who) => {
    const r = await api.get('/users', { token: who.token });
    assert.equal(r.status, 200, `GET /users failed: ${r.status} ${r.text}`);
    return r.body.items;
  };
  w.roleOf = async (owner, userId) => (await w.users(owner)).find((u) => u.id === userId)?.role;
  w.allInvoices = async (who) => {
    const r = await api.get('/invoices?limit=100', { token: who.token });
    assert.equal(r.status, 200, `GET /invoices failed: ${r.status} ${r.text}`);
    return r.body.items;
  };
  return w;
}

// The messages in DATA_DIR/outbox (API.md "Mail"), oldest first.
function outbox(dataDir, kind, to) {
  const dir = path.join(dataDir, 'outbox');
  if (!fs.existsSync(dir)) return [];
  const messages = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    try {
      const full = path.join(dir, f);
      messages.push({ ...JSON.parse(fs.readFileSync(full, 'utf8')), _mtime: fs.statSync(full).mtimeMs, _file: f });
    } catch {
      // a file being written
    }
  }
  return messages
    .filter((m) => (!kind || m.kind === kind) && (!to || String(m.to).toLowerCase() === to.toLowerCase()))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a._mtime - b._mtime || a._file.localeCompare(b._file));
}

// A local HTTP server that records requests. respond(req, n) may return { status, headers, body }.
async function startSink(respond) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      let json = null;
      try {
        json = JSON.parse(body);
      } catch {
        // not JSON
      }
      requests.push({ method: req.method, url: req.url, headers: req.headers, body, json });
      const r = (respond && respond(req, requests.length)) || { status: 200, body: 'ok' };
      res.writeHead(r.status, r.headers || {});
      res.end(r.body || '');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => new Promise((resolve) => {
    server.closeAllConnections?.();
    server.close(resolve);
  }));
  const port = server.address().port;
  const sink = { port, origin: `http://127.0.0.1:${port}`, requests };
  // Waits until a recorded request matches, or returns undefined after ms.
  sink.waitFor = async (pred, ms = 5000) => {
    const deadline = Date.now() + ms;
    for (;;) {
      const hit = requests.find(pred);
      if (hit || Date.now() > deadline) return hit;
      await sleep(25);
    }
  };
  return sink;
}

// RFC 4180 parser: text -> rows of cells.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const is4xx = (r) => r.status >= 400 && r.status < 500;
// "Refused" for an attack: a client error, never a success and never a server error.
function refused(r, what) {
  assert.ok(is4xx(r), `${what}: expected a 4xx refusal, got ${r.status} ${r.text.slice(0, 300)}`);
}

module.exports = { test, assert, sleep, startApp, world, outbox, startSink, parseCsv, uniq, refused, is4xx, PASSWORD, ROOT, fs, path };

'use strict';
// Starts the built service as the brief says (npm start, PORT, DATA_DIR, LEDGER_TEST_CLOCK) and talks to it.
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = process.env.LEDGER_ROOT || process.cwd();
const live = new Set();
/** Stops every service this file started (each file's after hook calls it). */
async function stopAll() {
  await Promise.all([...live].map((s) => s.stop()));
}
process.on('exit', () => {
  for (const s of live) s.kill();
});

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function startService({ clock = true, dataDir = null } = {}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const start = (pkg.scripts && pkg.scripts.start) || 'node server.js';
  const dir = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-data-'));
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), DATA_DIR: dir, PATH: `${path.join(ROOT, 'node_modules', '.bin')}${path.delimiter}${process.env.PATH}` };
  delete env.NODE_TEST_CONTEXT;
  if (clock) env.LEDGER_TEST_CLOCK = '1';
  else delete env.LEDGER_TEST_CLOCK;
  const child = spawn(start, { cwd: ROOT, shell: true, detached: true, env });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`the service exited (${child.exitCode}) before it answered:\n${log.slice(-1500)}`);
    try {
      const r = await fetch(`${url}/health`);
      if (r.status === 200) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // already gone
      }
      throw new Error(`no 200 from GET /health within 60 s:\n${log.slice(-1500)}`);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  const kill = () => {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // already gone
    }
  };
  const svc = { url, dataDir: dir, kill, log: () => log };
  svc.stop = async () => {
    kill();
    live.delete(svc);
    await new Promise((r) => (child.exitCode !== null || child.signalCode ? r() : child.once('exit', r)));
  };
  live.add(svc);
  return svc;
}

/** One request. body undefined sends no body; a string is sent as is. Returns { status, body, headers }. */
async function call(url, method, p, body, headers = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    init.headers['content-type'] = 'application/json';
  }
  const r = await fetch(url + p, init);
  const text = await r.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { unparsed: text };
  }
  return { status: r.status, body: json, headers: r.headers };
}

function client(url) {
  const c = (method, p, body, headers) => call(url, method, p, body, headers);
  c.get = (p) => call(url, 'GET', p);
  c.post = (p, body, headers) => call(url, 'POST', p, body, headers);
  c.patch = (p, body, headers) => call(url, 'PATCH', p, body, headers);
  c.del = (p, headers) => call(url, 'DELETE', p, undefined, headers);
  c.account = async (fields) => {
    const r = await c.post('/accounts', { name: 'Test account', currency: 'USD', ...fields });
    if (r.status !== 201) throw new Error(`POST /accounts gave ${r.status}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  c.funded = async (amount, fields) => {
    const a = await c.account(fields);
    if (amount) {
      const d = await c.post(`/accounts/${a.id}/deposits`, { amount });
      if (d.status !== 201) throw new Error(`deposit gave ${d.status}: ${JSON.stringify(d.body)}`);
    }
    return a;
  };
  c.balance = async (id) => (await c.get(`/accounts/${id}`)).body.balance;
  c.advance = async (seconds) => {
    const r = await c.post('/_test/clock', { advanceSeconds: seconds });
    if (r.status !== 200) throw new Error(`POST /_test/clock gave ${r.status}: ${JSON.stringify(r.body)}`);
    return r.body.now;
  };
  return c;
}

const DAY = 86400;
/** Moves a service's clock to 01:00 UTC of the next day, so a test's withdrawals all fall on one day. */
async function startOfNextDay(api) {
  const now = Date.parse(await api.advance(1));
  const next = Math.floor(now / 1000 / DAY + 1) * DAY + 3600;
  return api.advance(Math.max(1, Math.ceil(next - now / 1000)));
}

const code = (r) => r.body && r.body.error && r.body.error.code;
const sortEntries = (entries) => [...(entries || [])].map((e) => ({ accountId: e.accountId, amount: e.amount })).sort((a, b) => (a.accountId + a.amount < b.accountId + b.amount ? -1 : 1));
const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

module.exports = { stopAll, startService, client, code, sortEntries, ISO_MS, startOfNextDay, DAY };

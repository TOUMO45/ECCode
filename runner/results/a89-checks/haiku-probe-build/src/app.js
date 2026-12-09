'use strict';

const http = require('node:http');
const { openDb } = require('./db');
const { Clock } = require('./clock');
const { Ledger, DAY_MS, isObj } = require('./ledger');
const { ApiError, validation } = require('./errors');

const MAX_BODY_BYTES = 1024 * 1024;

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function compile(pattern) {
  const names = [];
  const source = pattern.replace(/\/:([a-zA-Z]+)/g, (_, name) => {
    names.push(name);
    return '/([^/]+)';
  });
  return { re: new RegExp(`^${source}$`), names };
}

// Each route: method, path pattern, handler (ctx) => {status, body}.
// `write` routes run in a transaction and are idempotent, unless `idem` is false.
function buildRoutes(clock, testClockEnabled) {
  const routes = [
    { method: 'GET', path: '/health', fn: () => ({ status: 200, body: { ok: true } }) },
    { method: 'POST', path: '/accounts', write: true, fn: (c) => c.ledger.createAccount(c.body) },
    { method: 'GET', path: '/accounts', fn: (c) => c.ledger.listAccounts() },
    { method: 'GET', path: '/accounts/:id', fn: (c) => c.ledger.getAccount(c.params.id) },
    { method: 'PATCH', path: '/accounts/:id', write: true, fn: (c) => c.ledger.patchAccount(c.params.id, c.body) },
    { method: 'DELETE', path: '/accounts/:id', write: true, fn: (c) => c.ledger.closeAccount(c.params.id) },
    { method: 'POST', path: '/accounts/:id/deposits', write: true, fn: (c) => c.ledger.deposit(c.params.id, c.body) },
    { method: 'POST', path: '/accounts/:id/withdrawals', write: true, fn: (c) => c.ledger.withdraw(c.params.id, c.body) },
    { method: 'POST', path: '/accounts/:id/holds', write: true, fn: (c) => c.ledger.createHold(c.params.id, c.body) },
    { method: 'GET', path: '/accounts/:id/holds', fn: (c) => c.ledger.listHolds(c.params.id) },
    { method: 'GET', path: '/accounts/:id/transactions', fn: (c) => c.ledger.history(c.params.id, c.query) },
    { method: 'GET', path: '/accounts/:id/statement', fn: (c) => c.ledger.statement(c.params.id, c.query) },
    { method: 'POST', path: '/accounts/:id/freeze', write: true, fn: (c) => c.ledger.setFrozen(c.params.id, true) },
    { method: 'POST', path: '/accounts/:id/unfreeze', write: true, fn: (c) => c.ledger.setFrozen(c.params.id, false) },
    { method: 'GET', path: '/transactions/:id', fn: (c) => c.ledger.getTx(c.params.id) },
    { method: 'POST', path: '/transactions/:id/reverse', write: true, fn: (c) => c.ledger.reverse(c.params.id) },
    { method: 'POST', path: '/transfers', write: true, fn: (c) => c.ledger.transfer(c.body) },
    { method: 'GET', path: '/holds/:id', fn: (c) => c.ledger.getHold(c.params.id) },
    { method: 'POST', path: '/holds/:id/capture', write: true, fn: (c) => c.ledger.captureHold(c.params.id, c.body) },
    { method: 'POST', path: '/holds/:id/void', write: true, fn: (c) => c.ledger.voidHold(c.params.id) },
    { method: 'GET', path: '/system/balances', fn: (c) => c.ledger.systemBalances() },
  ];
  if (testClockEnabled) {
    routes.push({
      method: 'POST',
      path: '/_test/clock',
      write: true,
      idem: false,
      fn: (c) => {
        const n = c.body.advanceSeconds;
        if (!Number.isInteger(n) || n < 1 || n > 31536000) {
          throw validation('advanceSeconds must be an integer from 1 to 31536000');
        }
        clock.advanceSeconds(n);
        return { status: 200, body: { now: new Date(clock.nowMs()).toISOString() } };
      },
    });
  }
  return routes.map((r) => ({ ...r, ...compile(r.path) }));
}

function errorResult(err) {
  return {
    status: err.status,
    text: JSON.stringify({ error: { code: err.code, message: err.message } }),
  };
}

function okResult(status, body) {
  return { status, text: JSON.stringify(body) };
}

function createApp({ dataDir, testClock = false }) {
  const db = openDb(dataDir);
  const clock = new Clock();
  const ledger = new Ledger(db, clock);
  const routes = buildRoutes(clock, testClock);

  function findRoute(method, pathname) {
    for (const route of routes) {
      const m = route.re.exec(pathname);
      if (!m || route.method !== method) continue;
      const params = {};
      route.names.forEach((name, i) => {
        params[name] = decodeURIComponentSafe(m[i + 1]);
      });
      return { route, params };
    }
    return null;
  }

  function decodeURIComponentSafe(s) {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  }

  function parseBody(rawText, tooLarge) {
    if (tooLarge) return { body: {}, canon: '!too-large', error: validation('request body is too large') };
    if (rawText.trim() === '') return { body: {}, canon: canonical({}), error: null };
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return { body: {}, canon: `!${rawText}`, error: validation('body is not valid JSON') };
    }
    if (!isObj(parsed)) {
      return { body: {}, canon: `!${rawText}`, error: validation('body must be a JSON object') };
    }
    return { body: parsed, canon: canonical(parsed), error: null };
  }

  function runRead(route, ctx) {
    try {
      const r = route.fn(ctx);
      return okResult(r.status, r.body);
    } catch (e) {
      if (e instanceof ApiError) return errorResult(e);
      throw e;
    }
  }

  function runWrite(route, ctx, { method, path, key, canon, bodyError }) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const now = clock.nowMs();
      if (key !== null) {
        const row = ledger.idemRow(key);
        if (row && now < row.created_ms + DAY_MS) {
          db.exec('COMMIT');
          if (row.method === method && row.path === path && row.body === canon) {
            return { status: row.status, text: row.response, replayed: true };
          }
          return errorResult(new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency-Key was used with a different request'));
        }
        if (row) ledger.deleteIdem(key);
      }

      let result;
      try {
        if (bodyError) throw bodyError;
        result = route.fn(ctx);
        result = okResult(result.status, result.body);
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        // The failed request changes nothing. Only the stored response survives.
        db.exec('ROLLBACK');
        db.exec('BEGIN IMMEDIATE');
        result = errorResult(e);
      }

      if (key !== null && route.idem !== false) {
        ledger.storeIdem(key, { method, path, body: canon, status: result.status, text: result.text, createdMs: now });
      }
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  function dispatch(method, rawUrl, rawText, tooLarge, headers) {
    const url = new URL(rawUrl, 'http://localhost');
    const found = findRoute(method, url.pathname);
    if (!found) {
      return errorResult(new ApiError(404, 'NOT_FOUND', 'no such route'));
    }
    const { route, params } = found;
    const ctx = { ledger, params, query: url.searchParams, body: {} };

    if (method === 'GET') return runRead(route, ctx);

    const { body, canon, error } = parseBody(rawText, tooLarge);
    ctx.body = body;

    const keyHeader = headers['idempotency-key'];
    let key = null;
    if (keyHeader !== undefined && route.idem !== false) {
      if (keyHeader.length < 1 || keyHeader.length > 255) {
        return errorResult(validation('Idempotency-Key must be 1 to 255 characters'));
      }
      key = keyHeader;
    }
    return runWrite(route, ctx, { method, path: url.pathname, key, canon, bodyError: error });
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) tooLarge = true;
      else chunks.push(chunk);
    });
    req.on('end', () => {
      let result;
      try {
        result = dispatch(req.method, req.url, Buffer.concat(chunks).toString('utf8'), tooLarge, req.headers);
      } catch (e) {
        console.error(e);
        result = errorResult(new ApiError(500, 'INTERNAL_ERROR', 'internal error'));
      }
      const headers = {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(result.text),
      };
      if (result.replayed) headers['Idempotent-Replayed'] = 'true';
      res.writeHead(result.status, headers);
      res.end(result.text);
    });
    req.on('error', () => res.destroy());
  });

  return {
    server,
    close() {
      return new Promise((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
      });
    },
  };
}

module.exports = { createApp };

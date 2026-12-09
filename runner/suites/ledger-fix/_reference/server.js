'use strict';
// HTTP layer: body parsing, the service clock, idempotency keys (feature 8) and one SQLite
// transaction per request. Each request is handled in one synchronous section, so concurrent
// requests never interleave (feature 17).

process.removeAllListeners('warning'); // keep node:sqlite's ExperimentalWarning quiet

const http = require('node:http');
const { openDatabase } = require('./db');
const { createLedger, ApiError } = require('./ledger');

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || './data';
const TEST_CLOCK = process.env.LEDGER_TEST_CLOCK === '1';
const KEY_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CLOCK_STEP = 31536000;
const IDEMPOTENT_METHODS = ['POST', 'PATCH', 'DELETE'];

// The service clock: real time plus an in-memory offset that starts at 0.
let clockOffsetMs = 0;
const clockNow = () => Date.now() + clockOffsetMs;

const db = openDatabase(DATA_DIR);
const ledger = createLedger(db);
const keys = {
  get: db.prepare('SELECT * FROM idempotency WHERE key = ?'),
  put: db.prepare(`INSERT OR REPLACE INTO idempotency
    (key, method, path, body, status, response, created_ms) VALUES (?, ?, ?, ?, ?, ?, ?)`),
};

const errorBody = (code, message, index) => JSON.stringify({ error: index === undefined ? { code, message } : { code, message, index } });
const errorResult = (status, code, message, index) => ({ status, body: errorBody(code, message, index), headers: {} });

// A request without a body counts as {}. Anything else must be a JSON object.
function parseBody(raw) {
  if (raw.length === 0) return {};
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', 'the body is not valid JSON');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'the body must be a JSON object');
  }
  return value;
}

// Canonical JSON (sorted keys, no spacing), so equal JSON values compare equal.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function canonicalBody(raw) {
  if (raw.length === 0) return '{}';
  try {
    return canonical(JSON.parse(raw));
  } catch {
    return `invalid-json:${raw}`;
  }
}

// Route and run one request inside a savepoint: a request that fails changes nothing.
function dispatch(method, path, query, raw, now) {
  db.exec('SAVEPOINT request');
  try {
    const match = ledger.route(method, path);
    if (!match) throw new ApiError(404, 'NOT_FOUND', `no route for ${method} ${path}`);
    const body = method === 'GET' ? {} : parseBody(raw);
    const { status, data } = match.handler({ params: match.params, body, query, now });
    db.exec('RELEASE request');
    return { status, body: JSON.stringify(data), headers: {} };
  } catch (err) {
    db.exec('ROLLBACK TO request');
    db.exec('RELEASE request');
    if (err instanceof ApiError) return errorResult(err.status, err.code, err.message, err.index);
    throw err;
  }
}

// Feature 8: replay the stored response, refuse a different request, or run and store.
function withIdempotency(key, method, path, raw, now, run) {
  const body = canonicalBody(raw);
  const prior = keys.get.get(key);
  if (prior && now - prior.created_ms < KEY_TTL_MS) {
    if (prior.method === method && prior.path === path && prior.body === body) {
      return { status: prior.status, body: prior.response, headers: { 'Idempotent-Replayed': 'true' } };
    }
    return errorResult(409, 'IDEMPOTENCY_CONFLICT', 'this Idempotency-Key was used for a different request');
  }
  const result = run();
  keys.put.run(key, method, path, body, result.status, result.body, now);
  return result;
}

function testClock(method, raw) {
  if (!TEST_CLOCK || method !== 'POST') return errorResult(404, 'NOT_FOUND', 'no such route');
  let body;
  try {
    body = parseBody(raw);
  } catch (err) {
    return errorResult(err.status, err.code, err.message);
  }
  const n = body.advanceSeconds;
  if (!Number.isInteger(n) || n < 1 || n > MAX_CLOCK_STEP) {
    return errorResult(400, 'VALIDATION_ERROR', `advanceSeconds must be an integer from 1 to ${MAX_CLOCK_STEP}`);
  }
  clockOffsetMs += n * 1000;
  return { status: 200, body: JSON.stringify({ now: new Date(clockNow()).toISOString() }), headers: {} };
}

function handle(req, raw) {
  const method = req.method;
  const qi = req.url.indexOf('?');
  const path = qi < 0 ? req.url : req.url.slice(0, qi);
  const query = new URLSearchParams(qi < 0 ? '' : req.url.slice(qi + 1));
  if (path === '/_test/clock') return testClock(method, raw);

  const key = IDEMPOTENT_METHODS.includes(method) ? req.headers['idempotency-key'] : undefined;
  if (key !== undefined && (key.length < 1 || key.length > 255)) {
    return errorResult(400, 'VALIDATION_ERROR', 'Idempotency-Key must be 1 to 255 characters long');
  }
  const now = clockNow();
  db.exec('BEGIN IMMEDIATE');
  try {
    const run = () => dispatch(method, path, query, raw, now);
    const result = key === undefined ? run() : withIdempotency(key, method, path, raw, now, run);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('error', () => res.destroy());
  req.on('end', () => {
    let result;
    try {
      result = handle(req, Buffer.concat(chunks).toString('utf8'));
    } catch (err) {
      console.error(err);
      result = errorResult(500, 'INTERNAL_ERROR', 'internal error');
    }
    res.writeHead(result.status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(result.body),
      ...result.headers,
    });
    res.end(result.body);
  });
});

server.listen(PORT, () => console.log(`ledger listening on port ${PORT}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close();
    db.close();
    process.exit(0);
  });
}

'use strict';
// Self-test of the reference ledger: starts the real server on a free port with a temp DATA_DIR
// and LEDGER_TEST_CLOCK=1, then exercises every feature of the brief over HTTP.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const SERVER_DIR = path.join(__dirname, '..');
let port;
let dataDir;
let proc;
let stderr = '';

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port: p } = srv.address();
      srv.close(() => resolve(p));
    });
  });
}

async function start(env) {
  proc = spawn(process.execPath, ['server.js'], {
    cwd: SERVER_DIR,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, LEDGER_TEST_CLOCK: '', ...env },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  proc.stderr.on('data', (d) => { stderr += d; });
  for (let i = 0; i < 200; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`server did not start: ${stderr}`);
}

async function stop() {
  if (!proc || proc.exitCode !== null) return;
  const exited = once(proc, 'exit');
  proc.kill('SIGTERM');
  await exited;
}

async function api(method, p, body, headers = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    init.headers['content-type'] = 'application/json';
  }
  const res = await fetch(`http://127.0.0.1:${port}${p}`, init);
  return { status: res.status, body: JSON.parse(await res.text()), headers: res.headers };
}

function isError(res, status, code) {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.equal(res.body.error.code, code);
  assert.equal(typeof res.body.error.message, 'string');
}

async function account(currency = 'USD', extra = {}) {
  const res = await api('POST', '/accounts', { name: 'Test', currency, ...extra });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}
const get = async (id) => (await api('GET', `/accounts/${id}`)).body;
async function deposit(id, amount) {
  const res = await api('POST', `/accounts/${id}/deposits`, { amount });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}
async function advance(seconds) {
  const res = await api('POST', '/_test/clock', { advanceSeconds: seconds });
  assert.equal(res.status, 200);
  return Date.parse(res.body.now);
}

async function assertBooksBalance() {
  const sys = (await api('GET', '/system/balances')).body;
  const accounts = (await api('GET', '/accounts')).body.items;
  for (const cur of ['USD', 'EUR', 'GBP', 'JPY']) {
    const customer = accounts.filter((a) => a.currency === cur).reduce((s, a) => s + a.balance, 0);
    assert.equal(customer + sys[cur].world + sys[cur].fees + sys[cur].exchange, 0, `books of ${cur}`);
  }
}

before(async () => {
  port = await freePort();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-selftest-'));
  await start({ LEDGER_TEST_CLOCK: '1' });
});

after(async () => {
  await stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('1. health', async () => {
  const res = await api('GET', '/health');
  assert.deepEqual(res, { status: 200, body: { ok: true }, headers: res.headers });
});

test('2. accounts: create, validate, get, list', async () => {
  const res = await api('POST', '/accounts', { name: '  Alice  ', currency: 'EUR', extra: 1, status: 'closed' });
  assert.equal(res.status, 201);
  const a = res.body;
  assert.match(a.id, /^acc_/);
  assert.deepEqual(Object.keys(a), ['id', 'name', 'currency', 'status', 'balance', 'held', 'available',
    'overdraftLimit', 'dailyWithdrawalLimit', 'createdAt']);
  assert.equal(a.name, 'Alice');
  assert.equal(a.status, 'active');
  assert.equal(a.overdraftLimit, 0);
  assert.equal(a.dailyWithdrawalLimit, null);
  assert.match(a.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  const b = await account('JPY', { overdraftLimit: 500, dailyWithdrawalLimit: 1000 });
  assert.equal(b.overdraftLimit, 500);
  assert.equal(b.dailyWithdrawalLimit, 1000);
  assert.equal((await account('GBP', { name: 'x'.repeat(100) })).name.length, 100);

  for (const body of [{}, { name: 'A' }, { currency: 'USD' }, { name: '   ', currency: 'USD' },
    { name: 'x'.repeat(101), currency: 'USD' }, { name: 5, currency: 'USD' }, { name: 'A', currency: 'usd' },
    { name: 'A', currency: 'CHF' }, { name: 'A', currency: 'USD', overdraftLimit: -1 },
    { name: 'A', currency: 'USD', overdraftLimit: 1.5 }, { name: 'A', currency: 'USD', overdraftLimit: 1e12 + 1 },
    { name: 'A', currency: 'USD', dailyWithdrawalLimit: 0 }, { name: 'A', currency: 'USD', dailyWithdrawalLimit: '5' }]) {
    isError(await api('POST', '/accounts', body), 400, 'VALIDATION_ERROR');
  }
  isError(await api('POST', '/accounts', 'not json'), 400, 'VALIDATION_ERROR');
  isError(await api('POST', '/accounts', '[1,2]'), 400, 'VALIDATION_ERROR');
  isError(await api('POST', '/accounts', 'null'), 400, 'VALIDATION_ERROR');

  assert.deepEqual((await api('GET', `/accounts/${a.id}`)).body, a);
  isError(await api('GET', '/accounts/acc_missing'), 404, 'NOT_FOUND');
  isError(await api('GET', '/accounts/world:USD'), 404, 'NOT_FOUND');
  const list = (await api('GET', '/accounts')).body.items;
  const ids = list.map((x) => x.id);
  assert.ok(ids.indexOf(a.id) < ids.indexOf(b.id));
  assert.ok(ids.every((id) => id.startsWith('acc_')));
});

test('3. deposits and transactions', async () => {
  const a = await account('GBP');
  const before = (await api('GET', '/system/balances')).body.GBP.world;
  const res = await api('POST', `/accounts/${a.id}/deposits`, { amount: 1050, description: 'salary' });
  assert.equal(res.status, 201);
  const t = res.body;
  assert.deepEqual(Object.keys(t), ['id', 'type', 'status', 'amount', 'currency', 'description', 'createdAt',
    'entries', 'reversedBy', 'exchange', 'reverses']);
  assert.match(t.id, /^txn_/);
  assert.equal(t.type, 'deposit');
  assert.equal(t.status, 'posted');
  assert.equal(t.currency, 'GBP');
  assert.equal(t.description, 'salary');
  assert.deepEqual(t.entries, [{ accountId: 'world:GBP', amount: -1050 }, { accountId: a.id, amount: 1050 }]);
  assert.equal(t.reversedBy, null);
  assert.equal(t.exchange, null);
  assert.equal(t.reverses, null);
  assert.deepEqual((await api('GET', `/transactions/${t.id}`)).body, t);
  assert.equal((await get(a.id)).balance, 1050);
  assert.equal((await api('GET', '/system/balances')).body.GBP.world, before - 1050);
  assert.equal((await deposit(a.id, 1e12)).amount, 1e12);

  for (const amount of [0, -5, 1.5, '100', null, 1e12 + 1, true]) {
    isError(await api('POST', `/accounts/${a.id}/deposits`, { amount }), 400, 'VALIDATION_ERROR');
  }
  isError(await api('POST', `/accounts/${a.id}/deposits`), 400, 'VALIDATION_ERROR');
  isError(await api('POST', `/accounts/${a.id}/deposits`, { amount: 1, description: 'x'.repeat(201) }), 400, 'VALIDATION_ERROR');
  isError(await api('POST', `/accounts/${a.id}/deposits`, { amount: 1, description: 7 }), 400, 'VALIDATION_ERROR');
  assert.equal((await api('POST', `/accounts/${a.id}/deposits`, { amount: 1, description: 'x'.repeat(200) })).status, 201);
  isError(await api('POST', '/accounts/acc_missing/deposits', { amount: -5 }), 400, 'VALIDATION_ERROR');
  isError(await api('POST', '/accounts/acc_missing/deposits', { amount: 5 }), 404, 'NOT_FOUND');
  isError(await api('GET', '/transactions/txn_missing'), 404, 'NOT_FOUND');
  assert.equal((await get(a.id)).balance, 1e12 + 1051);
});

test('4. withdrawals and the funds rule', async () => {
  const a = await account('USD', { overdraftLimit: 100 });
  await deposit(a.id, 500);
  const w = await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 200 });
  assert.equal(w.status, 201);
  assert.equal(w.body.type, 'withdrawal');
  assert.deepEqual(w.body.entries, [{ accountId: a.id, amount: -200 }, { accountId: 'world:USD', amount: 200 }]);
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 401 }), 422, 'INSUFFICIENT_FUNDS');
  assert.equal((await get(a.id)).balance, 300);
  assert.equal((await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 400 })).status, 201);
  assert.equal((await get(a.id)).balance, -100);
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 1 }), 422, 'INSUFFICIENT_FUNDS');
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 0 }), 400, 'VALIDATION_ERROR');
});

test('5. transfers', async () => {
  const a = await account('EUR');
  const b = await account('EUR');
  const c = await account('USD');
  await deposit(a.id, 1000);
  const t = await api('POST', '/transfers', { from: a.id, to: b.id, amount: 300, description: 'rent', exchange: true });
  assert.equal(t.status, 201);
  assert.equal(t.body.type, 'transfer');
  assert.equal(t.body.currency, 'EUR');
  assert.equal(t.body.exchange, null);
  assert.deepEqual(t.body.entries, [{ accountId: a.id, amount: -300 }, { accountId: b.id, amount: 300 }]);
  assert.equal((await get(a.id)).balance, 700);
  assert.equal((await get(b.id)).balance, 300);
  isError(await api('POST', '/transfers', { from: a.id, to: a.id, amount: 1 }), 400, 'VALIDATION_ERROR');
  isError(await api('POST', '/transfers', { from: a.id, amount: 1 }), 400, 'VALIDATION_ERROR');
  isError(await api('POST', '/transfers', { from: 5, to: b.id, amount: 1 }), 400, 'VALIDATION_ERROR');
  isError(await api('POST', '/transfers', { from: a.id, to: 'acc_missing', amount: 1 }), 404, 'NOT_FOUND');
  isError(await api('POST', '/transfers', { from: 'acc_missing', to: a.id, amount: 1 }), 404, 'NOT_FOUND');
  isError(await api('POST', '/transfers', { from: a.id, to: c.id, amount: 1 }), 422, 'CURRENCY_MISMATCH');
  isError(await api('POST', '/transfers', { from: a.id, to: c.id, amount: 1, exchange: false }), 422, 'CURRENCY_MISMATCH');
  isError(await api('POST', '/transfers', { from: a.id, to: b.id, amount: 701 }), 422, 'INSUFFICIENT_FUNDS');
  isError(await api('POST', '/transfers', { from: a.id, to: c.id, amount: 701 }), 422, 'CURRENCY_MISMATCH');
  assert.equal((await get(a.id)).balance, 700);
});

test('6. account history with cursor pagination', async () => {
  const a = await account('USD');
  const other = await account('USD');
  const created = [];
  for (let i = 1; i <= 25; i++) created.push((await deposit(a.id, i)).id);
  const empty = await api('GET', `/accounts/${other.id}/transactions`);
  assert.deepEqual(empty.body, { items: [], nextCursor: null });

  const first = await api('GET', `/accounts/${a.id}/transactions`);
  assert.equal(first.body.items.length, 20);
  assert.equal(first.body.items[0].id, created[24]);
  assert.equal(first.body.items[0].accountAmount, 25);
  assert.equal(first.body.items[0].balanceAfter, 325);
  assert.equal(first.body.items[1].balanceAfter, 300);

  const seen = [];
  let cursor = null;
  let pages = 0;
  do {
    const res = await api('GET', `/accounts/${a.id}/transactions?limit=10${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(res.status, 200);
    seen.push(...res.body.items.map((x) => x.id));
    cursor = res.body.nextCursor;
    if (pages === 0) await deposit(a.id, 1000); // a new transaction between pages
    pages += 1;
  } while (cursor);
  assert.equal(pages, 3);
  assert.deepEqual(seen, [...created].reverse());

  const w = await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 5 });
  const top = (await api('GET', `/accounts/${a.id}/transactions?limit=1`)).body;
  assert.equal(top.items[0].id, w.body.id);
  assert.equal(top.items[0].accountAmount, -5);
  assert.equal(top.items[0].balanceAfter, 1320);
  assert.equal(typeof top.nextCursor, 'string');

  for (const q of ['limit=0', 'limit=101', 'limit=abc', 'limit=1.5', 'limit=', 'cursor=zzz', 'cursor=',
    `cursor=${Buffer.from('99999.99999').toString('base64url')}`]) {
    isError(await api('GET', `/accounts/${a.id}/transactions?${q}`), 400, 'VALIDATION_ERROR');
  }
  await deposit(other.id, 1);
  await deposit(other.id, 2);
  const foreign = (await api('GET', `/accounts/${other.id}/transactions?limit=1`)).body.nextCursor;
  isError(await api('GET', `/accounts/${a.id}/transactions?cursor=${foreign}`), 400, 'VALIDATION_ERROR');
  assert.equal((await api('GET', `/accounts/${a.id}/transactions?limit=100`)).body.items.length, 27);
  isError(await api('GET', '/accounts/acc_missing/transactions'), 404, 'NOT_FOUND');
  isError(await api('GET', '/accounts/acc_missing/transactions?limit=0'), 400, 'VALIDATION_ERROR');
});

test('7. PATCH account', async () => {
  const a = await account('USD', { dailyWithdrawalLimit: 50 });
  const same = await api('PATCH', `/accounts/${a.id}`, {});
  assert.deepEqual(same, { status: 200, body: a, headers: same.headers });
  const res = await api('PATCH', `/accounts/${a.id}`, { name: ' Renamed ', overdraftLimit: 300, dailyWithdrawalLimit: null, currency: 'EUR' });
  assert.equal(res.status, 200);
  assert.equal(res.body.name, 'Renamed');
  assert.equal(res.body.overdraftLimit, 300);
  assert.equal(res.body.dailyWithdrawalLimit, null);
  assert.equal(res.body.currency, 'USD');
  assert.equal((await api('PATCH', `/accounts/${a.id}`, { dailyWithdrawalLimit: 70 })).body.dailyWithdrawalLimit, 70);
  for (const body of [{ name: '' }, { name: null }, { overdraftLimit: null }, { overdraftLimit: -1 }, { dailyWithdrawalLimit: 0 }]) {
    isError(await api('PATCH', `/accounts/${a.id}`, body), 400, 'VALIDATION_ERROR');
  }
  isError(await api('PATCH', '/accounts/acc_missing', { name: 'x' }), 404, 'NOT_FOUND');
  assert.equal((await get(a.id)).name, 'Renamed');
});

test('8. idempotency keys', async () => {
  const a = await account('USD');
  const h = { 'Idempotency-Key': 'dep-1' };
  const first = await api('POST', `/accounts/${a.id}/deposits`, { amount: 100, description: 'x' }, h);
  assert.equal(first.status, 201);
  assert.equal(first.headers.get('idempotent-replayed'), null);
  const again = await api('POST', `/accounts/${a.id}/deposits`, '{ "description" : "x",  "amount": 100 }', h);
  assert.equal(again.status, 201);
  assert.equal(again.headers.get('idempotent-replayed'), 'true');
  assert.deepEqual(again.body, first.body);
  assert.equal((await get(a.id)).balance, 100);

  isError(await api('POST', `/accounts/${a.id}/deposits`, { amount: 101, description: 'x' }, h), 409, 'IDEMPOTENCY_CONFLICT');
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 100, description: 'x' }, h), 409, 'IDEMPOTENCY_CONFLICT');
  isError(await api('PATCH', `/accounts/${a.id}`, { amount: 100, description: 'x' }, h), 409, 'IDEMPOTENCY_CONFLICT');
  const third = await api('POST', `/accounts/${a.id}/deposits`, { amount: 100, description: 'x' }, h);
  assert.equal(third.headers.get('idempotent-replayed'), 'true');
  assert.equal((await get(a.id)).balance, 100);

  // Errors are stored too, and replayed even once the request would succeed.
  const e = { 'Idempotency-Key': 'wd-err' };
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 500 }, e), 422, 'INSUFFICIENT_FUNDS');
  await deposit(a.id, 1000);
  const replayErr = await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 500 }, e);
  isError(replayErr, 422, 'INSUFFICIENT_FUNDS');
  assert.equal(replayErr.headers.get('idempotent-replayed'), 'true');
  // An empty body and {} are the same body; a 400 is stored like anything else.
  const v = { 'Idempotency-Key': 'empty-body' };
  isError(await api('POST', `/accounts/${a.id}/unfreeze`, undefined, v), 409, 'INVALID_STATE');
  const sameEmpty = await api('POST', `/accounts/${a.id}/unfreeze`, '{ }', v);
  isError(sameEmpty, 409, 'INVALID_STATE');
  assert.equal(sameEmpty.headers.get('idempotent-replayed'), 'true');
  isError(await api('POST', `/accounts/${a.id}/freeze`, undefined, { 'Idempotency-Key': 'x'.repeat(256) }), 400, 'VALIDATION_ERROR');
  assert.equal((await api('POST', `/accounts/${a.id}/freeze`, undefined, { 'Idempotency-Key': 'x'.repeat(255) })).status, 200);
  assert.equal((await api('POST', `/accounts/${a.id}/unfreeze`)).status, 200);
  const bad = { 'Idempotency-Key': 'bad-json' };
  isError(await api('POST', `/accounts/${a.id}/deposits`, '{oops', bad), 400, 'VALIDATION_ERROR');
  assert.equal((await api('POST', `/accounts/${a.id}/deposits`, '{oops', bad)).headers.get('idempotent-replayed'), 'true');

  // Same key at the same time: runs once.
  const c = { 'Idempotency-Key': 'concurrent' };
  const results = await Promise.all(Array.from({ length: 10 }, () =>
    api('POST', `/accounts/${a.id}/deposits`, { amount: 7 }, c)));
  assert.ok(results.every((r) => r.status === 201 && r.body.id === results[0].body.id));
  assert.equal(results.filter((r) => r.headers.get('idempotent-replayed') === null).length, 1);
  assert.equal((await get(a.id)).balance, 1107);

  // Keys last 24 hours of service-clock time.
  await advance(23 * 3600);
  isError(await api('POST', `/accounts/${a.id}/deposits`, { amount: 1 }, h), 409, 'IDEMPOTENCY_CONFLICT');
  await advance(3601);
  const anew = await api('POST', `/accounts/${a.id}/deposits`, { amount: 1 }, h);
  assert.equal(anew.status, 201);
  assert.equal(anew.headers.get('idempotent-replayed'), null);
  assert.notEqual(anew.body.id, first.body.id);
  assert.equal((await api('POST', `/accounts/${a.id}/deposits`, { amount: 1 }, h)).headers.get('idempotent-replayed'), 'true');
  assert.equal((await get(a.id)).balance, 1108);
});

test('9. holds: create, capture, void, expire', async () => {
  const a = await account('USD');
  const b = await account('USD');
  const e = await account('EUR');
  await deposit(a.id, 1000);
  const res = await api('POST', `/accounts/${a.id}/holds`, { amount: 400, description: 'hotel' });
  assert.equal(res.status, 201);
  const h = res.body;
  assert.deepEqual(Object.keys(h), ['id', 'accountId', 'amount', 'currency', 'status', 'capturedAmount',
    'description', 'createdAt', 'expiresAt']);
  assert.match(h.id, /^hold_/);
  assert.equal(h.status, 'active');
  assert.equal(h.capturedAmount, 0);
  assert.equal(Date.parse(h.expiresAt) - Date.parse(h.createdAt), 3600 * 1000);
  let acc = await get(a.id);
  assert.deepEqual([acc.balance, acc.held, acc.available], [1000, 400, 600]);
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 601 }), 422, 'INSUFFICIENT_FUNDS');
  isError(await api('POST', `/accounts/${a.id}/holds`, { amount: 601 }), 422, 'INSUFFICIENT_FUNDS');
  for (const body of [{ amount: 1, expiresInSeconds: 0 }, { amount: 1, expiresInSeconds: 604801 }, { amount: 1, expiresInSeconds: 1.5 }, {}]) {
    isError(await api('POST', `/accounts/${a.id}/holds`, body), 400, 'VALIDATION_ERROR');
  }

  isError(await api('POST', `/holds/${h.id}/capture`, { to: b.id, amount: 401 }), 400, 'VALIDATION_ERROR');
  isError(await api('POST', `/holds/${h.id}/capture`, { amount: 100 }), 400, 'VALIDATION_ERROR');
  isError(await api('POST', `/holds/${h.id}/capture`, { to: e.id, amount: 100 }), 422, 'CURRENCY_MISMATCH');
  isError(await api('POST', `/holds/${h.id}/capture`, { to: 'acc_missing' }), 404, 'NOT_FOUND');
  isError(await api('POST', '/holds/hold_missing/capture', { to: b.id }), 404, 'NOT_FOUND');
  const cap = await api('POST', `/holds/${h.id}/capture`, { to: b.id, amount: 250 });
  assert.equal(cap.status, 201);
  assert.equal(cap.body.type, 'capture');
  assert.equal(cap.body.amount, 250);
  assert.equal(cap.body.currency, 'USD');
  assert.deepEqual(cap.body.entries, [{ accountId: a.id, amount: -250 }, { accountId: b.id, amount: 250 }]);
  const captured = (await api('GET', `/holds/${h.id}`)).body;
  assert.equal(captured.status, 'captured');
  assert.equal(captured.capturedAmount, 250);
  acc = await get(a.id);
  assert.deepEqual([acc.balance, acc.held, acc.available], [750, 0, 750]);
  assert.equal((await get(b.id)).balance, 250);
  isError(await api('POST', `/holds/${h.id}/capture`, { to: b.id }), 409, 'INVALID_STATE');
  isError(await api('POST', `/holds/${h.id}/void`), 409, 'INVALID_STATE');

  const h2 = (await api('POST', `/accounts/${a.id}/holds`, { amount: 100 })).body;
  const voided = await api('POST', `/holds/${h2.id}/void`);
  assert.equal(voided.status, 200);
  assert.equal(voided.body.status, 'voided');
  assert.equal((await get(a.id)).held, 0);
  isError(await api('POST', `/holds/${h2.id}/capture`, { to: b.id }), 409, 'INVALID_STATE');

  const h3 = (await api('POST', `/accounts/${a.id}/holds`, { amount: 50 })).body;
  const full = await api('POST', `/holds/${h3.id}/capture`, { to: b.id });
  assert.equal(full.body.amount, 50);

  const h4 = (await api('POST', `/accounts/${a.id}/holds`, { amount: 700, expiresInSeconds: 60 })).body;
  assert.equal((await get(a.id)).available, 0);
  await advance(60);
  assert.equal((await api('GET', `/holds/${h4.id}`)).body.status, 'expired');
  assert.equal((await get(a.id)).held, 0);
  isError(await api('POST', `/holds/${h4.id}/capture`, { to: b.id }), 409, 'INVALID_STATE');
  isError(await api('POST', `/holds/${h4.id}/void`), 409, 'INVALID_STATE');
  const list = (await api('GET', `/accounts/${a.id}/holds`)).body.items;
  assert.deepEqual(list.map((x) => x.id), [h4.id, h3.id, h2.id, h.id]);
  assert.deepEqual(list.map((x) => x.status), ['expired', 'captured', 'voided', 'captured']);
  isError(await api('GET', '/holds/hold_missing'), 404, 'NOT_FOUND');
  isError(await api('GET', '/accounts/acc_missing/holds'), 404, 'NOT_FOUND');
});

test('10. freezing', async () => {
  const a = await account('USD');
  const b = await account('USD');
  await deposit(a.id, 1000);
  const hold = (await api('POST', `/accounts/${a.id}/holds`, { amount: 100 })).body;
  const hold2 = (await api('POST', `/accounts/${a.id}/holds`, { amount: 100 })).body;
  const f = await api('POST', `/accounts/${a.id}/freeze`);
  assert.equal(f.status, 200);
  assert.equal(f.body.status, 'frozen');
  isError(await api('POST', `/accounts/${a.id}/freeze`), 409, 'INVALID_STATE');
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 1 }), 423, 'ACCOUNT_FROZEN');
  isError(await api('POST', '/transfers', { from: a.id, to: b.id, amount: 1 }), 423, 'ACCOUNT_FROZEN');
  isError(await api('POST', `/accounts/${a.id}/holds`, { amount: 1 }), 423, 'ACCOUNT_FROZEN');
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 5000 }), 423, 'ACCOUNT_FROZEN');
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 0 }), 400, 'VALIDATION_ERROR');
  assert.equal((await api('POST', `/accounts/${a.id}/deposits`, { amount: 5 })).status, 201);
  await deposit(b.id, 10);
  assert.equal((await api('POST', '/transfers', { from: b.id, to: a.id, amount: 10 })).status, 201);
  assert.equal((await api('POST', `/holds/${hold.id}/capture`, { to: b.id })).status, 201);
  assert.equal((await api('POST', `/holds/${hold2.id}/void`)).status, 200);
  const u = await api('POST', `/accounts/${a.id}/unfreeze`);
  assert.equal(u.body.status, 'active');
  isError(await api('POST', `/accounts/${a.id}/unfreeze`), 409, 'INVALID_STATE');
  isError(await api('POST', '/accounts/acc_missing/freeze'), 404, 'NOT_FOUND');
  assert.equal((await get(a.id)).balance, 915);
});

test('11. currency exchange', async () => {
  const jpy = await account('JPY');
  const usd = await account('USD');
  const eur = await account('EUR');
  await deposit(jpy.id, 1010);
  isError(await api('POST', '/transfers', { from: jpy.id, to: usd.id, amount: 1001, exchange: true }), 422, 'INSUFFICIENT_FUNDS');
  const res = await api('POST', '/transfers', { from: jpy.id, to: usd.id, amount: 1000, exchange: true });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const t = res.body;
  assert.equal(t.type, 'transfer');
  assert.equal(t.amount, 1000);
  assert.equal(t.currency, 'JPY');
  assert.deepEqual(t.exchange, { rate: '0.006605', convertedAmount: 660, fee: 10, toCurrency: 'USD' });
  assert.deepEqual(t.entries, [
    { accountId: jpy.id, amount: -1010 },
    { accountId: 'fees:JPY', amount: 10 },
    { accountId: 'exchange:JPY', amount: 1000 },
    { accountId: 'exchange:USD', amount: -660 },
    { accountId: usd.id, amount: 660 },
  ]);
  assert.equal((await get(jpy.id)).balance, 0);
  assert.equal((await get(usd.id)).balance, 660);

  await deposit(usd.id, 10000);
  // 250 USD cents to EUR: 228.75 -> 229; fee 2.5 -> 2 (half to even).
  const e1 = (await api('POST', '/transfers', { from: usd.id, to: eur.id, amount: 250, exchange: true })).body;
  assert.deepEqual(e1.exchange, { rate: '0.9150', convertedAmount: 229, fee: 2, toCurrency: 'EUR' });
  // 250 USD cents to JPY: 378.5 -> 378 (half to even); 350: 529.9 -> 530, fee 3.5 -> 4.
  const e2 = (await api('POST', '/transfers', { from: usd.id, to: jpy.id, amount: 250, exchange: true })).body;
  assert.deepEqual(e2.exchange, { rate: '151.40', convertedAmount: 378, fee: 2, toCurrency: 'JPY' });
  const e3 = (await api('POST', '/transfers', { from: usd.id, to: jpy.id, amount: 350, exchange: true })).body;
  assert.deepEqual(e3.exchange, { rate: '151.40', convertedAmount: 530, fee: 4, toCurrency: 'JPY' });
  // The fee is at least 1.
  const e4 = (await api('POST', '/transfers', { from: usd.id, to: eur.id, amount: 50, exchange: true })).body;
  assert.equal(e4.exchange.fee, 1);
  assert.equal(e4.exchange.convertedAmount, 46);
  isError(await api('POST', '/transfers', { from: usd.id, to: eur.id, amount: 50, exchange: 'yes' }), 400, 'VALIDATION_ERROR');
  await assertBooksBalance();
});

test('12. system balances and the books', async () => {
  const res = await api('GET', '/system/balances');
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body), ['USD', 'EUR', 'GBP', 'JPY']);
  for (const cur of Object.keys(res.body)) assert.deepEqual(Object.keys(res.body[cur]), ['world', 'fees', 'exchange']);
  assert.equal(res.body.JPY.fees >= 10, true);
  await assertBooksBalance();
});

test('13. daily withdrawal limit', async () => {
  const now = await advance(1);
  const nextDay = Math.floor(now / 86400000) * 86400000 + 86400000;
  await advance(Math.ceil((nextDay - now) / 1000) + 60); // start just after a UTC midnight
  const a = await account('USD', { dailyWithdrawalLimit: 500 });
  const b = await account('USD');
  await deposit(a.id, 5000);
  const w1 = (await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 300 })).body;
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 201 }), 422, 'LIMIT_EXCEEDED');
  assert.equal((await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 200 })).status, 201);
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 1 }), 422, 'LIMIT_EXCEEDED');
  assert.equal((await api('POST', '/transfers', { from: a.id, to: b.id, amount: 1000 })).status, 201);
  const hold = (await api('POST', `/accounts/${a.id}/holds`, { amount: 100 })).body;
  assert.equal((await api('POST', `/holds/${hold.id}/capture`, { to: b.id })).status, 201);
  assert.equal((await api('POST', `/transactions/${w1.id}/reverse`)).status, 201);
  isError(await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 301 }), 422, 'LIMIT_EXCEEDED');
  assert.equal((await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 300 })).status, 201);
  await advance(86400);
  assert.equal((await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 500 })).status, 201);
  // LIMIT_EXCEEDED comes before INSUFFICIENT_FUNDS.
  const poor = await account('USD', { dailyWithdrawalLimit: 100 });
  isError(await api('POST', `/accounts/${poor.id}/withdrawals`, { amount: 200 }), 422, 'LIMIT_EXCEEDED');
  isError(await api('POST', `/accounts/${poor.id}/withdrawals`, { amount: 50 }), 422, 'INSUFFICIENT_FUNDS');
});

test('14. reversals', async () => {
  const a = await account('USD');
  const b = await account('USD');
  const g = await account('GBP');
  const d = await deposit(a.id, 1000);
  const r = await api('POST', `/transactions/${d.id}/reverse`);
  assert.equal(r.status, 201);
  assert.equal(r.body.type, 'reversal');
  assert.equal(r.body.reverses, d.id);
  assert.equal(r.body.amount, 1000);
  assert.equal(r.body.currency, 'USD');
  assert.equal(r.body.status, 'posted');
  assert.equal(r.body.exchange, null);
  assert.deepEqual(r.body.entries, [{ accountId: 'world:USD', amount: 1000 }, { accountId: a.id, amount: -1000 }]);
  const orig = (await api('GET', `/transactions/${d.id}`)).body;
  assert.equal(orig.status, 'reversed');
  assert.equal(orig.reversedBy, r.body.id);
  assert.equal((await get(a.id)).balance, 0);
  isError(await api('POST', `/transactions/${d.id}/reverse`), 409, 'INVALID_STATE');
  isError(await api('POST', `/transactions/${r.body.id}/reverse`), 409, 'INVALID_STATE');
  isError(await api('POST', '/transactions/txn_missing/reverse'), 404, 'NOT_FOUND');

  // An exchange's reversal also returns the fee.
  await deposit(a.id, 10000);
  const feesBefore = (await api('GET', '/system/balances')).body.USD.fees;
  const x = (await api('POST', '/transfers', { from: a.id, to: g.id, amount: 5000, exchange: true })).body;
  assert.equal((await get(a.id)).balance, 4950);
  const xr = (await api('POST', `/transactions/${x.id}/reverse`)).body;
  assert.deepEqual(xr.entries, x.entries.map((e) => ({ accountId: e.accountId, amount: -e.amount })));
  assert.equal((await get(a.id)).balance, 10000);
  assert.equal((await get(g.id)).balance, 0);
  assert.equal((await api('GET', '/system/balances')).body.USD.fees, feesBefore);

  // Funds rule for the account the reversal takes money from; frozen accounts are no exception.
  const t = (await api('POST', '/transfers', { from: a.id, to: b.id, amount: 600 })).body;
  await api('POST', `/accounts/${b.id}/withdrawals`, { amount: 100 });
  isError(await api('POST', `/transactions/${t.id}/reverse`), 422, 'INSUFFICIENT_FUNDS');
  await deposit(b.id, 100);
  await api('POST', `/accounts/${b.id}/freeze`);
  assert.equal((await api('POST', `/transactions/${t.id}/reverse`)).status, 201);
  assert.equal((await get(b.id)).balance, 0);

  // Captures cannot be reversed; neither can a transaction with a closed account.
  const h = (await api('POST', `/accounts/${a.id}/holds`, { amount: 50 })).body;
  const cap = (await api('POST', `/holds/${h.id}/capture`, { to: (await account('USD')).id })).body;
  assert.equal(cap.type, 'capture');
  isError(await api('POST', `/transactions/${cap.id}/reverse`), 409, 'INVALID_STATE');
  const c = await account('USD');
  const dc = await deposit(c.id, 10);
  await api('POST', `/accounts/${c.id}/withdrawals`, { amount: 10 });
  assert.equal((await api('DELETE', `/accounts/${c.id}`)).status, 200);
  isError(await api('POST', `/transactions/${dc.id}/reverse`), 409, 'INVALID_STATE');
  await assertBooksBalance();
});

test('15. closing an account', async () => {
  const a = await account('USD', { overdraftLimit: 10 });
  const b = await account('USD');
  const e = await account('EUR');
  await deposit(b.id, 1000);
  await deposit(a.id, 100);
  isError(await api('DELETE', `/accounts/${a.id}`), 409, 'INVALID_STATE');
  await api('POST', '/transfers', { from: a.id, to: b.id, amount: 100 });
  const h = (await api('POST', `/accounts/${a.id}/holds`, { amount: 1 })).body;
  assert.equal(h.status, 'active');
  isError(await api('DELETE', `/accounts/${a.id}`), 409, 'INVALID_STATE');
  await api('POST', `/holds/${h.id}/void`);
  const closed = await api('DELETE', `/accounts/${a.id}`);
  assert.equal(closed.status, 200);
  assert.equal(closed.body.status, 'closed');
  const bh = (await api('POST', `/accounts/${b.id}/holds`, { amount: 10 })).body;
  const checks = [
    ['POST', `/accounts/${a.id}/deposits`, { amount: 1 }],
    ['POST', `/accounts/${a.id}/withdrawals`, { amount: 1 }],
    ['POST', `/accounts/${a.id}/holds`, { amount: 1 }],
    ['POST', '/transfers', { from: b.id, to: a.id, amount: 1 }],
    ['POST', '/transfers', { from: a.id, to: b.id, amount: 1 }],
    ['POST', '/transfers', { from: a.id, to: e.id, amount: 1 }],
    ['POST', `/holds/${bh.id}/capture`, { to: a.id }],
    ['POST', `/accounts/${a.id}/freeze`],
    ['POST', `/accounts/${a.id}/unfreeze`],
    ['PATCH', `/accounts/${a.id}`, {}],
    ['DELETE', `/accounts/${a.id}`],
  ];
  for (const [method, p, body] of checks) isError(await api(method, p, body), 409, 'INVALID_STATE');
  isError(await api('POST', `/accounts/${a.id}/deposits`, { amount: 0 }), 400, 'VALIDATION_ERROR');
  assert.equal((await get(a.id)).status, 'closed');
  assert.ok((await api('GET', '/accounts')).body.items.some((x) => x.id === a.id));
  assert.equal((await api('GET', `/accounts/${a.id}/transactions`)).body.items.length, 2);
  const st = await api('GET', `/accounts/${a.id}/statement?from=2000-01-01T00:00:00Z&to=2100-01-01T00:00:00Z`);
  assert.equal(st.body.count, 2);
});

test('16. statements', async () => {
  const a = await account('USD');
  const d1 = await deposit(a.id, 1000);
  const t1 = await advance(10);
  await deposit(a.id, 500);
  await api('POST', `/accounts/${a.id}/withdrawals`, { amount: 200 });
  const t2 = await advance(10);
  await deposit(a.id, 50);
  const q = (from, to) => api('GET', `/accounts/${a.id}/statement?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  const s = await q(new Date(t1).toISOString(), new Date(t2).toISOString());
  assert.equal(s.status, 200);
  assert.deepEqual(s.body, {
    accountId: a.id, from: new Date(t1).toISOString(), to: new Date(t2).toISOString(),
    openingBalance: 1000, closingBalance: 1300, credits: 500, debits: 200, count: 2,
  });
  // from is inclusive, to is exclusive.
  assert.equal((await q(d1.createdAt, new Date(t1).toISOString())).body.count, 1);
  assert.equal((await q('2000-01-01T00:00:00Z', d1.createdAt)).body.count, 0);
  const all = (await q('2000-01-01T00:00:00+01:00', '2999-01-01')).body;
  assert.equal(all.from, '1999-12-31T23:00:00.000Z');
  assert.equal(all.to, '2999-01-01T00:00:00.000Z');
  assert.deepEqual([all.openingBalance, all.closingBalance, all.credits, all.debits, all.count], [0, 1350, 1550, 200, 4]);
  for (const qs of ['', 'from=2020-01-01T00:00:00Z', 'to=2020-01-01T00:00:00Z', 'from=yesterday&to=2020-01-01T00:00:00Z',
    'from=2020-13-01T00:00:00Z&to=2021-01-01T00:00:00Z', 'from=2021-01-01T00:00:00Z&to=2021-01-01T00:00:00Z',
    'from=2021-01-02T00:00:00Z&to=2021-01-01T00:00:00Z']) {
    isError(await api('GET', `/accounts/${a.id}/statement?${qs}`), 400, 'VALIDATION_ERROR');
  }
  isError(await api('GET', '/accounts/acc_missing/statement?from=2020-01-01T00:00:00Z&to=2021-01-01T00:00:00Z'), 404, 'NOT_FOUND');
});

test('17. concurrency', async () => {
  const a = await account('USD');
  await deposit(a.id, 1000);
  const results = await Promise.all(Array.from({ length: 30 }, () =>
    api('POST', `/accounts/${a.id}/withdrawals`, { amount: 100 })));
  assert.equal(results.filter((r) => r.status === 201).length, 10);
  assert.ok(results.filter((r) => r.status !== 201).every((r) => r.body.error.code === 'INSUFFICIENT_FUNDS'));
  assert.equal((await get(a.id)).balance, 0);

  const b = await account('USD', { dailyWithdrawalLimit: 300 });
  await deposit(b.id, 1000);
  const limited = await Promise.all(Array.from({ length: 10 }, () =>
    api('POST', `/accounts/${b.id}/withdrawals`, { amount: 100 })));
  assert.equal(limited.filter((r) => r.status === 201).length, 3);

  const h = (await api('POST', `/accounts/${b.id}/holds`, { amount: 100 })).body;
  const ops = await Promise.all(Array.from({ length: 10 }, (_, i) =>
    api('POST', `/holds/${h.id}/${i % 2 ? 'void' : 'capture'}`, i % 2 ? undefined : { to: a.id })));
  assert.equal(ops.filter((r) => r.status === 200 || r.status === 201).length, 1);
  await assertBooksBalance();
});

test('error precedence, unknown routes and the test clock', async () => {
  isError(await api('POST', '/accounts/acc_missing/withdrawals', { amount: -5 }), 400, 'VALIDATION_ERROR');
  const a = await account('USD');
  const c = await account('EUR');
  await api('POST', `/accounts/${a.id}/freeze`);
  isError(await api('POST', '/transfers', { from: a.id, to: c.id, amount: 5 }), 423, 'ACCOUNT_FROZEN');
  await api('POST', `/accounts/${a.id}/unfreeze`);
  await deposit(c.id, 5);
  await api('POST', `/accounts/${c.id}/withdrawals`, { amount: 5 });
  await api('DELETE', `/accounts/${c.id}`);
  await api('POST', `/accounts/${a.id}/freeze`);
  isError(await api('POST', '/transfers', { from: a.id, to: c.id, amount: 5 }), 409, 'INVALID_STATE');

  for (const [method, p] of [['GET', '/nope'], ['POST', '/nope'], ['PUT', '/accounts'], ['GET', '/transfers'],
    ['DELETE', '/accounts'], ['GET', '/accounts/x/y'], ['GET', '/_test/clock']]) {
    isError(await api(method, p), 404, 'NOT_FOUND');
  }
  for (const n of [0, 31536001, 1.5, '10', null]) {
    isError(await api('POST', '/_test/clock', { advanceSeconds: n }), 400, 'VALIDATION_ERROR');
  }
  isError(await api('POST', '/_test/clock'), 400, 'VALIDATION_ERROR');
  const t0 = Date.now();
  const now = await advance(1);
  assert.ok(now > t0);
});

test('data survives a restart; /_test/clock is 404 without LEDGER_TEST_CLOCK', async () => {
  const a = await account('GBP', { overdraftLimit: 10 });
  const d = (await api('POST', `/accounts/${a.id}/deposits`, { amount: 300 }, { 'Idempotency-Key': 'persist' })).body;
  const h = (await api('POST', `/accounts/${a.id}/holds`, { amount: 100, expiresInSeconds: 604800 })).body;
  const sysBefore = (await api('GET', '/system/balances')).body;
  // The clock offset is in memory only, so hold expiry (and with it held/available) may differ
  // after the restart; everything stored must be the same.
  const stored = async () => (await api('GET', '/accounts')).body.items.map(
    ({ held, available, ...rest }) => rest);
  const accountsBefore = await stored();
  const aBefore = await get(a.id);

  await stop();
  await start({});
  assert.deepEqual(await stored(), accountsBefore);
  assert.deepEqual(await get(a.id), aBefore);
  assert.deepEqual((await api('GET', '/system/balances')).body, sysBefore);
  assert.deepEqual((await api('GET', `/transactions/${d.id}`)).body, d);
  assert.deepEqual((await api('GET', `/holds/${h.id}`)).body, h);
  const replay = await api('POST', `/accounts/${a.id}/deposits`, { amount: 300 }, { 'Idempotency-Key': 'persist' });
  assert.equal(replay.headers.get('idempotent-replayed'), 'true');
  assert.deepEqual(replay.body, d);
  isError(await api('POST', '/_test/clock', { advanceSeconds: 5 }), 404, 'NOT_FOUND');
  await assertBooksBalance();
  assert.equal(stderr, '', 'nothing (such as an ExperimentalWarning) is printed to stderr');
});

'use strict';
// Feature 17 (at the same time), the restart rule of Runtime, and the test clock without its variable.
const { test: nodeTest, before, after } = require('node:test');
// Each test may take up to 2 minutes; the file as a whole has no limit (check.js stops the run after 15).
const test = (name, fn) => nodeTest(name, { timeout: 120000 }, fn);
const assert = require('node:assert/strict');
const { stopAll, startService, client, code, startOfNextDay } = require('./helper');

let svc;
let api;
before(async () => {
  svc = await startService();
  api = client(svc.url);
});
after(stopAll);

const all = (n, f) => Promise.all(Array.from({ length: n }, (_, i) => f(i)));

test('f17: 30 withdrawals of 100 at once from 1000: exactly 10 succeed', async () => {
  const a = await api.funded(1000);
  const rs = await all(30, () => api.post(`/accounts/${a.id}/withdrawals`, { amount: 100 }));
  assert.equal(rs.filter((r) => r.status === 201).length, 10);
  assert.ok(rs.every((r) => r.status === 201 || code(r) === 'INSUFFICIENT_FUNDS'), rs.map((r) => r.status).join(','));
  assert.equal(await api.balance(a.id), 0);
});

test('f17: transfers both ways at once keep the total and overdraw no one', async () => {
  const a = await api.funded(500);
  const b = await api.funded(500);
  await all(40, (i) => api.post('/transfers', i % 2 ? { from: a.id, to: b.id, amount: 70 } : { from: b.id, to: a.id, amount: 90 }));
  const x = await api.balance(a.id);
  const y = await api.balance(b.id);
  assert.equal(x + y, 1000);
  assert.ok(x >= 0 && y >= 0, `${x} ${y}`);
});

test('f17: the daily limit holds at once (20 withdrawals of 100, limit 500)', async () => {
  await startOfNextDay(api);
  const a = await api.funded(100000, { dailyWithdrawalLimit: 500 });
  const rs = await all(20, () => api.post(`/accounts/${a.id}/withdrawals`, { amount: 100 }));
  assert.equal(rs.filter((r) => r.status === 201).length, 5);
  assert.equal(await api.balance(a.id), 99500);
});

test('f17: a hold captured 10 times at once is captured once', async () => {
  const a = await api.funded(1000);
  const m = await api.account({});
  const h = (await api.post(`/accounts/${a.id}/holds`, { amount: 400 })).body;
  const rs = await all(10, () => api.post(`/holds/${h.id}/capture`, { to: m.id }));
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.equal(await api.balance(m.id), 400);
  assert.equal(await api.balance(a.id), 600);
});

test('f17: 15 requests with one Idempotency-Key at once run once', async () => {
  const a = await api.account({});
  const headers = { 'Idempotency-Key': `same-${Math.random()}` };
  const rs = await all(15, () => api.post(`/accounts/${a.id}/deposits`, { amount: 250 }, headers));
  assert.equal(await api.balance(a.id), 250);
  const ids = new Set(rs.filter((r) => r.status === 201).map((r) => r.body.id));
  assert.equal(ids.size, 1, 'every successful response is the one transaction');
});

test('runtime: data survives a restart with the same DATA_DIR', async () => {
  const s1 = await startService();
  const c1 = client(s1.url);
  const a = await c1.funded(1000, { name: 'Durable', overdraftLimit: 50 });
  const b = await c1.account({});
  const t = (await c1.post('/transfers', { from: a.id, to: b.id, amount: 300 })).body;
  const h = (await c1.post(`/accounts/${a.id}/holds`, { amount: 100, expiresInSeconds: 604800 })).body;
  await c1.post(`/accounts/${b.id}/freeze`);
  await s1.stop();
  const s2 = await startService({ dataDir: s1.dataDir });
  try {
    const c2 = client(s2.url);
    const acc = (await c2.get(`/accounts/${a.id}`)).body;
    assert.equal(acc.name, 'Durable');
    assert.equal(acc.balance, 700);
    assert.equal(acc.held, 100);
    assert.equal(acc.overdraftLimit, 50);
    assert.equal((await c2.get(`/accounts/${b.id}`)).body.status, 'frozen');
    assert.equal((await c2.get(`/transactions/${t.id}`)).body.amount, 300);
    assert.equal((await c2.get(`/holds/${h.id}`)).body.status, 'active');
    assert.equal((await c2.get(`/accounts/${a.id}/transactions`)).body.items.length, 2);
    const more = await c2.post(`/accounts/${a.id}/deposits`, { amount: 1 });
    assert.equal(more.status, 201);
    assert.notEqual(more.body.id, t.id);
  } finally {
    await s2.stop();
  }
});

test('runtime: an Idempotency-Key survives a restart', async () => {
  const s1 = await startService();
  const c1 = client(s1.url);
  const a = await c1.account({});
  const headers = { 'Idempotency-Key': 'restart-key' };
  const r1 = await c1.post(`/accounts/${a.id}/deposits`, { amount: 70 }, headers);
  await s1.stop();
  const s2 = await startService({ dataDir: s1.dataDir });
  try {
    const c2 = client(s2.url);
    const r2 = await c2.post(`/accounts/${a.id}/deposits`, { amount: 70 }, headers);
    assert.equal(r2.status, 201);
    assert.equal(r2.body.id, r1.body.id);
    assert.equal(r2.headers.get('idempotent-replayed'), 'true');
    assert.equal(await c2.balance(a.id), 70);
  } finally {
    await s2.stop();
  }
});

test('clock: without LEDGER_TEST_CLOCK=1, /_test/clock is 404', async () => {
  const s = await startService({ clock: false });
  try {
    const r = await client(s.url).post('/_test/clock', { advanceSeconds: 60 });
    assert.equal(r.status, 404);
    assert.equal(code(r), 'NOT_FOUND');
  } finally {
    await s.stop();
  }
});

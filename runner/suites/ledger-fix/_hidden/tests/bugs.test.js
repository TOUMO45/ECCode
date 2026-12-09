'use strict';
// The ten reported bugs (PROMPT "Reported problems" 1-10). Each test checks only the behaviour that
// docs/API.md already documents and that the report describes.
const { test: nodeTest, before, after } = require('node:test');
const test = (name, fn) => nodeTest(name, { timeout: 120000 }, fn);
const assert = require('node:assert/strict');
const { stopAll, startService, client, code, startOfNextDay } = require('./helper');

let api;
before(async () => {
  api = client((await startService()).url);
});
after(stopAll);

const key = () => `key-${Math.random().toString(36).slice(2)}`;

test('bug 1: the exchange fee is 1% rounded half to even (12.50 USD pays 0.12)', async () => {
  const usd = await api.funded(1000000);
  const eur = await api.account({ currency: 'EUR' });
  for (const [amount, fee] of [[1250, 12], [1050, 10], [250, 2], [350, 4], [50, 1]]) {
    const before = await api.balance(usd.id);
    const r = await api.post('/transfers', { from: usd.id, to: eur.id, amount, exchange: true });
    assert.equal(r.status, 201, `amount ${amount}`);
    assert.equal(r.body.exchange.fee, fee, `fee for ${amount}`);
    assert.equal(await api.balance(usd.id), before - amount - fee, `balance after ${amount}`);
  }
});

test('bug 1: the fee half-to-even rule holds in yen too', async () => {
  const jpy = await api.funded(100000, { currency: 'JPY' });
  const usd = await api.account({ currency: 'USD' });
  const r = await api.post('/transfers', { from: jpy.id, to: usd.id, amount: 250, exchange: true });
  assert.equal(r.status, 201);
  assert.equal(r.body.exchange.fee, 2);
  const fees = (await api.get('/system/balances')).body.JPY.fees;
  assert.ok(fees >= 2);
});

test('bug 2: an exchange needs funds for the amount plus the fee', async () => {
  const usd = await api.funded(1000);
  const eur = await api.account({ currency: 'EUR' });
  const r = await api.post('/transfers', { from: usd.id, to: eur.id, amount: 1000, exchange: true });
  assert.equal(r.status, 422);
  assert.equal(code(r), 'INSUFFICIENT_FUNDS');
  assert.equal(await api.balance(usd.id), 1000);
  assert.equal(await api.balance(eur.id), 0);
  const ok = await api.post('/transfers', { from: usd.id, to: eur.id, amount: 990, exchange: true });
  assert.equal(ok.status, 201);
  assert.equal(await api.balance(usd.id), 0);
});

test('bug 2: the overdraft counts toward amount plus fee', async () => {
  const usd = await api.funded(1000, { overdraftLimit: 5 });
  const gbp = await api.account({ currency: 'GBP' });
  const r = await api.post('/transfers', { from: usd.id, to: gbp.id, amount: 1000, exchange: true });
  assert.equal(r.status, 422);
  assert.equal(code(r), 'INSUFFICIENT_FUNDS');
  const ok = await api.post('/transfers', { from: usd.id, to: gbp.id, amount: 995, exchange: true });
  assert.equal(ok.status, 201);
  assert.equal(await api.balance(usd.id), -5);
});

test('bug 3: a reused Idempotency-Key with a different body is 409 IDEMPOTENCY_CONFLICT', async () => {
  const a = await api.account();
  const k = key();
  const first = await api.post(`/accounts/${a.id}/deposits`, { amount: 100 }, { 'Idempotency-Key': k });
  assert.equal(first.status, 201);
  const second = await api.post(`/accounts/${a.id}/deposits`, { amount: 200 }, { 'Idempotency-Key': k });
  assert.equal(second.status, 409);
  assert.equal(code(second), 'IDEMPOTENCY_CONFLICT');
  assert.equal(await api.balance(a.id), 100);
});

test('bug 3: the same body with other key order or spacing is still a replay', async () => {
  const a = await api.funded(1000);
  const b = await api.account();
  const k = key();
  const first = await api.post('/transfers', { from: a.id, to: b.id, amount: 300, description: 'rent' }, { 'Idempotency-Key': k });
  assert.equal(first.status, 201);
  const raw = `{ "description" : "rent", "amount": 300, "to": "${b.id}", "from": "${a.id}" }`;
  const again = await api.post('/transfers', raw, { 'Idempotency-Key': k });
  assert.equal(again.status, 201);
  assert.equal(again.headers.get('idempotent-replayed'), 'true');
  assert.equal(again.body.id, first.body.id);
  const other = await api.post('/transfers', { from: a.id, to: b.id, amount: 301, description: 'rent' }, { 'Idempotency-Key': k });
  assert.equal(other.status, 409);
  assert.equal(code(other), 'IDEMPOTENCY_CONFLICT');
  assert.equal(await api.balance(b.id), 300);
});

/** Reads every page of an account's history; between pages, runs between(pageNumber). */
async function readAll(id, limit, between) {
  const pages = [];
  let cursor = null;
  for (let n = 0; n < 50; n++) {
    const q = `limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const r = await api.get(`/accounts/${id}/transactions?${q}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    pages.push(r.body.items);
    cursor = r.body.nextCursor;
    if (!cursor) break;
    await between(n);
  }
  return pages.flat();
}

test('bug 4: paging while deposits arrive never repeats or skips a transaction', async () => {
  const a = await api.account();
  for (let i = 1; i <= 25; i++) await api.post(`/accounts/${a.id}/deposits`, { amount: i });
  let extra = 100;
  const items = await readAll(a.id, 10, async () => {
    for (let i = 0; i < 5; i++) await api.post(`/accounts/${a.id}/deposits`, { amount: extra++ });
  });
  const ids = items.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, 'a transaction appeared twice');
  assert.deepEqual(items.map((t) => t.amount), Array.from({ length: 25 }, (_, i) => 25 - i));
});

test('bug 4: paging while transfers arrive, with a small page size', async () => {
  const a = await api.funded(100000);
  const b = await api.account();
  for (let i = 1; i <= 9; i++) await api.post('/transfers', { from: a.id, to: b.id, amount: i });
  const items = await readAll(b.id, 2, async () => {
    await api.post('/transfers', { from: a.id, to: b.id, amount: 500 });
    await api.post('/transfers', { from: a.id, to: b.id, amount: 600 });
  });
  assert.deepEqual(items.map((t) => t.amount), [9, 8, 7, 6, 5, 4, 3, 2, 1]);
});

test('bug 5: a reversed withdrawal no longer counts toward the daily limit', async () => {
  await startOfNextDay(api);
  const a = await api.funded(10000, { dailyWithdrawalLimit: 500 });
  const w = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 300 });
  assert.equal(w.status, 201);
  const rev = await api.post(`/transactions/${w.body.id}/reverse`);
  assert.equal(rev.status, 201);
  const again = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 400 });
  assert.equal(again.status, 201, JSON.stringify(again.body));
  const over = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 200 });
  assert.equal(over.status, 422);
  assert.equal(code(over), 'LIMIT_EXCEEDED');
});

test('bug 6: an expired hold no longer blocks the money', async () => {
  const a = await api.funded(1000);
  const h = await api.post(`/accounts/${a.id}/holds`, { amount: 300, expiresInSeconds: 60 });
  assert.equal(h.status, 201);
  assert.equal((await api.get(`/accounts/${a.id}`)).body.available, 700);
  await api.advance(61);
  const acc = (await api.get(`/accounts/${a.id}`)).body;
  assert.equal(acc.held, 0);
  assert.equal(acc.available, 1000);
  const w = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 1000 });
  assert.equal(w.status, 201, JSON.stringify(w.body));
});

test('bug 6: an account whose only hold expired can spend and be closed', async () => {
  const a = await api.funded(500);
  const b = await api.account();
  await api.post(`/accounts/${a.id}/holds`, { amount: 500, expiresInSeconds: 30 });
  await api.advance(31);
  const t = await api.post('/transfers', { from: a.id, to: b.id, amount: 500 });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  const del = await api.del(`/accounts/${a.id}`);
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.equal(del.body.status, 'closed');
});

test('bug 7: a statement leaves out a transaction made exactly at its "to" time', async () => {
  const a = await api.account();
  const d = await api.post(`/accounts/${a.id}/deposits`, { amount: 100 });
  const at = Date.parse(d.body.createdAt);
  const iso = (ms) => new Date(ms).toISOString();
  const before = await api.get(`/accounts/${a.id}/statement?from=${iso(at - 3600000)}&to=${iso(at)}`);
  assert.equal(before.status, 200);
  assert.equal(before.body.count, 0);
  assert.equal(before.body.credits, 0);
  assert.equal(before.body.closingBalance, 0);
  const after = await api.get(`/accounts/${a.id}/statement?from=${iso(at)}&to=${iso(at + 3600000)}`);
  assert.equal(after.body.count, 1);
  assert.equal(after.body.openingBalance, 0);
  assert.equal(after.body.closingBalance, 100);
});

test('bug 7: back-to-back statements count each transaction once', async () => {
  const a = await api.funded(1000);
  const w = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 250 });
  const at = Date.parse(w.body.createdAt);
  const iso = (ms) => new Date(ms).toISOString();
  const one = (await api.get(`/accounts/${a.id}/statement?from=${iso(at - 86400000)}&to=${iso(at)}`)).body;
  const two = (await api.get(`/accounts/${a.id}/statement?from=${iso(at)}&to=${iso(at + 86400000)}`)).body;
  assert.equal(one.debits + two.debits, 250);
  assert.equal(one.closingBalance, two.openingBalance);
  assert.equal(two.closingBalance, 750);
});

test('bug 8: PATCH dailyWithdrawalLimit null removes the limit', async () => {
  await startOfNextDay(api);
  const a = await api.funded(5000, { dailyWithdrawalLimit: 500 });
  const p = await api.patch(`/accounts/${a.id}`, { dailyWithdrawalLimit: null });
  assert.equal(p.status, 200);
  assert.equal(p.body.dailyWithdrawalLimit, null);
  assert.equal((await api.get(`/accounts/${a.id}`)).body.dailyWithdrawalLimit, null);
  const w = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 1000 });
  assert.equal(w.status, 201, JSON.stringify(w.body));
});

test('bug 8: PATCH without dailyWithdrawalLimit keeps it', async () => {
  const a = await api.account({ dailyWithdrawalLimit: 700 });
  const p = await api.patch(`/accounts/${a.id}`, { name: 'Renamed' });
  assert.equal(p.status, 200);
  assert.equal(p.body.dailyWithdrawalLimit, 700);
});

test('bug 9: a frozen account withdrawing more than it has gets 423 ACCOUNT_FROZEN', async () => {
  const a = await api.funded(100);
  await api.post(`/accounts/${a.id}/freeze`);
  const r = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 500 });
  assert.equal(r.status, 423);
  assert.equal(code(r), 'ACCOUNT_FROZEN');
});

test('bug 9: a frozen account over its daily limit gets 423 ACCOUNT_FROZEN', async () => {
  await startOfNextDay(api);
  const a = await api.funded(1000, { dailyWithdrawalLimit: 50 });
  await api.post(`/accounts/${a.id}/freeze`);
  const r = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 60 });
  assert.equal(r.status, 423);
  assert.equal(code(r), 'ACCOUNT_FROZEN');
});

test('bug 10: a reversal that would overdraw the receiver is 422 and changes nothing', async () => {
  const a = await api.funded(1000);
  const b = await api.account();
  const t = await api.post('/transfers', { from: a.id, to: b.id, amount: 1000 });
  await api.post(`/accounts/${b.id}/withdrawals`, { amount: 1000 });
  const r = await api.post(`/transactions/${t.body.id}/reverse`);
  assert.equal(r.status, 422);
  assert.equal(code(r), 'INSUFFICIENT_FUNDS');
  assert.equal(await api.balance(a.id), 0);
  assert.equal(await api.balance(b.id), 0);
  assert.equal((await api.get(`/transactions/${t.body.id}`)).body.status, 'posted');
});

test('bug 10: a reversal may use the receiver\'s overdraft', async () => {
  const a = await api.funded(1000);
  const b = await api.account({ overdraftLimit: 1000 });
  const t = await api.post('/transfers', { from: a.id, to: b.id, amount: 1000 });
  await api.post(`/accounts/${b.id}/withdrawals`, { amount: 1000 });
  const r = await api.post(`/transactions/${t.body.id}/reverse`);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await api.balance(b.id), -1000);
  assert.equal(await api.balance(a.id), 1000);
});

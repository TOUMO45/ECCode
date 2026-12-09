'use strict';
// The three new features (PROMPT "New features" A-C).
const { test: nodeTest, before, after } = require('node:test');
const test = (name, fn) => nodeTest(name, { timeout: 120000 }, fn);
const assert = require('node:assert/strict');
const { stopAll, startService, client, code } = require('./helper');

let api;
before(async () => {
  api = client((await startService()).url);
});
after(stopAll);

const history = async (id, q = '') => (await api.get(`/accounts/${id}/transactions?limit=100${q}`)).body.items;

// ---- A. Batch transfers ----

test('A: a batch runs every transfer and returns 201 with them in order', async () => {
  const a = await api.funded(1000);
  const b = await api.account();
  const c = await api.account();
  const r = await api.post('/transfers/batch', { transfers: [
    { from: a.id, to: b.id, amount: 300, description: 'one' },
    { from: a.id, to: c.id, amount: 200 },
  ] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.items.length, 2);
  assert.deepEqual(r.body.items.map((t) => [t.type, t.amount, t.description]), [['transfer', 300, 'one'], ['transfer', 200, null]]);
  assert.notEqual(r.body.items[0].id, r.body.items[1].id);
  assert.equal((await api.get(`/transactions/${r.body.items[1].id}`)).status, 200);
  assert.equal(await api.balance(a.id), 500);
  assert.equal(await api.balance(b.id), 300);
  assert.equal(await api.balance(c.id), 200);
});

test('A: a later transfer in a batch sees what the earlier ones did', async () => {
  const a = await api.funded(500);
  const b = await api.funded(300);
  const c = await api.account();
  const r = await api.post('/transfers/batch', { transfers: [
    { from: a.id, to: b.id, amount: 500 },
    { from: b.id, to: c.id, amount: 700 },
  ] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await api.balance(b.id), 100);
  assert.equal(await api.balance(c.id), 700);
});

test('A: when one transfer fails, none happen and the error names its index', async () => {
  const a = await api.funded(1000);
  const b = await api.account();
  const r = await api.post('/transfers/batch', { transfers: [
    { from: a.id, to: b.id, amount: 600 },
    { from: a.id, to: b.id, amount: 600 },
  ] });
  assert.equal(r.status, 422);
  assert.equal(code(r), 'INSUFFICIENT_FUNDS');
  assert.equal(r.body.error.index, 1);
  assert.equal(typeof r.body.error.message, 'string');
  assert.equal(await api.balance(a.id), 1000);
  assert.equal(await api.balance(b.id), 0);
  assert.equal((await history(b.id)).length, 0);
});

test('A: an invalid or unknown item gives its own status and index', async () => {
  const a = await api.funded(1000);
  const b = await api.account();
  const bad = await api.post('/transfers/batch', { transfers: [
    { from: a.id, to: b.id, amount: 10 },
    { from: a.id, to: b.id, amount: 20 },
    { from: a.id, to: b.id, amount: 0 },
  ] });
  assert.equal(bad.status, 400);
  assert.equal(code(bad), 'VALIDATION_ERROR');
  assert.equal(bad.body.error.index, 2);
  const unknown = await api.post('/transfers/batch', { transfers: [
    { from: a.id, to: 'acc_missing', amount: 10 },
  ] });
  assert.equal(unknown.status, 404);
  assert.equal(code(unknown), 'NOT_FOUND');
  assert.equal(unknown.body.error.index, 0);
  assert.equal(await api.balance(a.id), 1000);
});

test('A: transfers must be an array of 1 to 50 objects', async () => {
  const a = await api.funded(100000);
  const b = await api.account();
  const one = { from: a.id, to: b.id, amount: 1 };
  for (const body of [{}, { transfers: [] }, { transfers: 'x' }, { transfers: [one, 5] }, { transfers: Array(51).fill(one) }]) {
    const r = await api.post('/transfers/batch', body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60));
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
  const fifty = await api.post('/transfers/batch', { transfers: Array(50).fill(one) });
  assert.equal(fifty.status, 201);
  assert.equal(fifty.body.items.length, 50);
  assert.equal(await api.balance(b.id), 50);
});

test('A: exchange and currency rules apply inside a batch', async () => {
  const usd = await api.funded(100000);
  const eur = await api.account({ currency: 'EUR' });
  const mismatch = await api.post('/transfers/batch', { transfers: [{ from: usd.id, to: eur.id, amount: 1000 }] });
  assert.equal(mismatch.status, 422);
  assert.equal(code(mismatch), 'CURRENCY_MISMATCH');
  assert.equal(mismatch.body.error.index, 0);
  const r = await api.post('/transfers/batch', { transfers: [{ from: usd.id, to: eur.id, amount: 10000, exchange: true }] });
  assert.equal(r.status, 201);
  assert.equal(r.body.items[0].exchange.fee, 100);
  assert.equal(r.body.items[0].exchange.convertedAmount, 9150);
  assert.equal(await api.balance(eur.id), 9150);
});

test('A: a frozen sender fails the batch with 423 and its index', async () => {
  const a = await api.funded(1000);
  const f = await api.funded(1000);
  const b = await api.account();
  await api.post(`/accounts/${f.id}/freeze`);
  const r = await api.post('/transfers/batch', { transfers: [
    { from: a.id, to: b.id, amount: 100 },
    { from: f.id, to: b.id, amount: 100 },
  ] });
  assert.equal(r.status, 423);
  assert.equal(code(r), 'ACCOUNT_FROZEN');
  assert.equal(r.body.error.index, 1);
  assert.equal(await api.balance(b.id), 0);
});

test('A: a batch with an Idempotency-Key runs once', async () => {
  const a = await api.funded(1000);
  const b = await api.account();
  const headers = { 'Idempotency-Key': `batch-${Math.random()}` };
  const body = { transfers: [{ from: a.id, to: b.id, amount: 100 }, { from: a.id, to: b.id, amount: 50 }] };
  const first = await api.post('/transfers/batch', body, headers);
  const again = await api.post('/transfers/batch', body, headers);
  assert.equal(first.status, 201);
  assert.equal(again.status, 201);
  assert.equal(again.headers.get('idempotent-replayed'), 'true');
  assert.deepEqual(again.body, first.body);
  assert.equal(await api.balance(b.id), 150);
});

// ---- B. History filtered by type ----

async function mixed() {
  const a = await api.funded(10000);
  const b = await api.account();
  await api.post(`/accounts/${a.id}/withdrawals`, { amount: 100 });
  await api.post('/transfers', { from: a.id, to: b.id, amount: 200 });
  const d = await api.post(`/accounts/${a.id}/deposits`, { amount: 300 });
  await api.post(`/transactions/${d.body.id}/reverse`);
  await api.post(`/accounts/${a.id}/withdrawals`, { amount: 400 });
  return a;
}

test('B: type=deposit lists only deposits, newest first', async () => {
  const a = await mixed();
  const items = await history(a.id, '&type=deposit');
  assert.deepEqual(items.map((t) => [t.type, t.amount]), [['deposit', 300], ['deposit', 10000]]);
});

test('B: several types, and history fields stay right', async () => {
  const a = await mixed();
  const items = await history(a.id, '&type=withdrawal,reversal');
  assert.deepEqual(items.map((t) => [t.type, t.amount]), [['withdrawal', 400], ['reversal', 300], ['withdrawal', 100]]);
  assert.deepEqual(items.map((t) => [t.accountAmount, t.balanceAfter]), [[-400, 9300], [-300, 9700], [-100, 9900]]);
  const transfers = await history(a.id, '&type=transfer');
  assert.deepEqual(transfers.map((t) => t.accountAmount), [-200]);
});

test('B: an empty or unknown type is 400', async () => {
  const a = await mixed();
  for (const t of ['', 'refund', 'deposit,', 'DEPOSIT', 'deposit,,withdrawal']) {
    const r = await api.get(`/accounts/${a.id}/transactions?type=${encodeURIComponent(t)}`);
    assert.equal(r.status, 400, `type=${t}`);
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
});

test('B: pages walk through the filtered list only', async () => {
  const a = await api.funded(100000);
  for (let i = 1; i <= 12; i++) {
    await api.post(`/accounts/${a.id}/withdrawals`, { amount: i });
    await api.post(`/accounts/${a.id}/deposits`, { amount: 1000 + i });
  }
  const seen = [];
  let cursor = null;
  const sizes = [];
  for (let n = 0; n < 10; n++) {
    const r = await api.get(`/accounts/${a.id}/transactions?type=withdrawal&limit=5${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    sizes.push(r.body.items.length);
    seen.push(...r.body.items);
    cursor = r.body.nextCursor;
    if (!cursor) break;
  }
  assert.deepEqual(sizes, [5, 5, 2]);
  assert.deepEqual(seen.map((t) => t.amount), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
});

test('B: a type with no matches gives an empty page', async () => {
  const a = await mixed();
  const r = await api.get(`/accounts/${a.id}/transactions?type=capture`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.items, []);
  assert.equal(r.body.nextCursor, null);
});

// ---- C. Close an account and move its money ----

test('C: sweepTo moves a positive balance as a transfer, then closes', async () => {
  const a = await api.funded(700);
  const b = await api.funded(50);
  const r = await api.del(`/accounts/${a.id}?sweepTo=${b.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'closed');
  assert.equal(r.body.balance, 0);
  assert.equal(await api.balance(b.id), 750);
  const [last] = await history(a.id);
  assert.equal(last.type, 'transfer');
  assert.equal(last.amount, 700);
  assert.equal(last.description, 'account closed');
  assert.equal(last.accountAmount, -700);
  const [got] = await history(b.id);
  assert.equal(got.id, last.id);
});

test('C: with a balance of 0, sweepTo just closes', async () => {
  const a = await api.account();
  const b = await api.account();
  const r = await api.del(`/accounts/${a.id}?sweepTo=${b.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'closed');
  assert.equal((await history(b.id)).length, 0);
  assert.equal((await history(a.id)).length, 0);
});

test('C: sweepTo must be another, known account', async () => {
  const a = await api.funded(700);
  for (const q of ['sweepTo=', `sweepTo=${a.id}`]) {
    const r = await api.del(`/accounts/${a.id}?${q}`);
    assert.equal(r.status, 400, q);
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
  const r = await api.del(`/accounts/${a.id}?sweepTo=acc_missing`);
  assert.equal(r.status, 404);
  assert.equal(code(r), 'NOT_FOUND');
  const acc = (await api.get(`/accounts/${a.id}`)).body;
  assert.equal(acc.status, 'active');
  assert.equal(acc.balance, 700);
});

test('C: sweepTo must have the same currency', async () => {
  const a = await api.funded(700);
  const eur = await api.account({ currency: 'EUR' });
  const r = await api.del(`/accounts/${a.id}?sweepTo=${eur.id}`);
  assert.equal(r.status, 422);
  assert.equal(code(r), 'CURRENCY_MISMATCH');
  assert.equal((await api.get(`/accounts/${a.id}`)).body.status, 'active');
  assert.equal(await api.balance(eur.id), 0);
});

test('C: a negative balance or an active hold still blocks closing', async () => {
  const neg = await api.account({ overdraftLimit: 500 });
  await api.post(`/accounts/${neg.id}/withdrawals`, { amount: 100 });
  const b = await api.account();
  const r1 = await api.del(`/accounts/${neg.id}?sweepTo=${b.id}`);
  assert.equal(r1.status, 409);
  assert.equal(code(r1), 'INVALID_STATE');
  const held = await api.funded(700);
  await api.post(`/accounts/${held.id}/holds`, { amount: 100 });
  const r2 = await api.del(`/accounts/${held.id}?sweepTo=${b.id}`);
  assert.equal(r2.status, 409);
  assert.equal(code(r2), 'INVALID_STATE');
  assert.equal(await api.balance(held.id), 700);
  assert.equal(await api.balance(b.id), 0);
});

test('C: a closed sweepTo is 409; a frozen account with money is 423', async () => {
  const a = await api.funded(700);
  const closed = await api.account();
  await api.del(`/accounts/${closed.id}`);
  const r1 = await api.del(`/accounts/${a.id}?sweepTo=${closed.id}`);
  assert.equal(r1.status, 409);
  assert.equal(code(r1), 'INVALID_STATE');
  const b = await api.account();
  await api.post(`/accounts/${a.id}/freeze`);
  const r2 = await api.del(`/accounts/${a.id}?sweepTo=${b.id}`);
  assert.equal(r2.status, 423);
  assert.equal(code(r2), 'ACCOUNT_FROZEN');
  assert.equal(await api.balance(a.id), 700);
});

test('C: without sweepTo, closing works as before', async () => {
  const a = await api.funded(700);
  const r = await api.del(`/accounts/${a.id}`);
  assert.equal(r.status, 409);
  const z = await api.account();
  const ok = await api.del(`/accounts/${z.id}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'closed');
});

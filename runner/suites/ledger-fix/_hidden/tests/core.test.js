'use strict';
// Features 1-7: health, errors, accounts, deposits, withdrawals, transfers, history, PATCH.
const { test: nodeTest, before, after } = require('node:test');
// Each test may take up to 2 minutes; the file as a whole has no limit (check.js stops the run after 15).
const test = (name, fn) => nodeTest(name, { timeout: 120000 }, fn);
const assert = require('node:assert/strict');
const { stopAll, startService, client, code, sortEntries, ISO_MS } = require('./helper');

let svc;
let api;
before(async () => {
  svc = await startService();
  api = client(svc.url);
});
after(stopAll);

test('f1: GET /health returns 200 {"ok": true}', async () => {
  const r = await api.get('/health');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true });
});

test('errors: an unknown route is 404 NOT_FOUND in the error shape', async () => {
  const r = await api.get('/no-such-route');
  assert.equal(r.status, 404);
  assert.equal(code(r), 'NOT_FOUND');
  assert.equal(typeof r.body.error.message, 'string');
});

test('errors: a body that is not a JSON object is 400 VALIDATION_ERROR', async () => {
  for (const body of ['[1,2]', '"text"', '42']) {
    const r = await api.post('/accounts', body);
    assert.equal(r.status, 400, body);
    assert.equal(code(r), 'VALIDATION_ERROR', body);
  }
});

test('errors: malformed JSON is 400 VALIDATION_ERROR', async () => {
  const r = await api.post('/accounts', '{"name": "x", "currency": ');
  assert.equal(r.status, 400);
  assert.equal(code(r), 'VALIDATION_ERROR');
});

test('errors: a withdrawal of -5 from an unknown account is 400, not 404', async () => {
  const r = await api.post('/accounts/acc_doesnotexist/withdrawals', { amount: -5 });
  assert.equal(r.status, 400);
  assert.equal(code(r), 'VALIDATION_ERROR');
});

test('f2: a new account has every field, with the defaults', async () => {
  const r = await api.post('/accounts', { name: 'Alice', currency: 'EUR' });
  assert.equal(r.status, 201);
  const a = r.body;
  assert.match(a.id, /^acc_/);
  assert.equal(a.name, 'Alice');
  assert.equal(a.currency, 'EUR');
  assert.equal(a.status, 'active');
  assert.equal(a.balance, 0);
  assert.equal(a.held, 0);
  assert.equal(a.available, 0);
  assert.equal(a.overdraftLimit, 0);
  assert.equal(a.dailyWithdrawalLimit, null);
  assert.match(a.createdAt, ISO_MS);
});

test('f2: the name is stored trimmed', async () => {
  const r = await api.post('/accounts', { name: '   Bob  ', currency: 'USD' });
  assert.equal(r.status, 201);
  assert.equal(r.body.name, 'Bob');
});

test('f2: the name must be 1 to 100 characters after trimming', async () => {
  for (const name of ['', '    ', 'x'.repeat(101), 12, null]) {
    const r = await api.post('/accounts', { name, currency: 'USD' });
    assert.equal(r.status, 400, JSON.stringify(name));
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
  assert.equal((await api.post('/accounts', { name: 'x'.repeat(100), currency: 'USD' })).status, 201);
  assert.equal((await api.post('/accounts', { name: `  ${'y'.repeat(100)}  `, currency: 'USD' })).status, 201);
});

test('f2: the currency must be one of the four codes, in upper case', async () => {
  for (const currency of ['usd', 'CAD', '', undefined, 1]) {
    const r = await api.post('/accounts', { name: 'C', currency });
    assert.equal(r.status, 400, String(currency));
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
  for (const currency of ['USD', 'EUR', 'GBP', 'JPY']) assert.equal((await api.post('/accounts', { name: 'C', currency })).status, 201);
});

test('f2: overdraftLimit and dailyWithdrawalLimit are checked', async () => {
  for (const body of [{ overdraftLimit: -1 }, { overdraftLimit: 1.5 }, { overdraftLimit: '10' }, { overdraftLimit: 1e12 + 1 }, { dailyWithdrawalLimit: 0 }, { dailyWithdrawalLimit: -3 }, { dailyWithdrawalLimit: 2.5 }]) {
    const r = await api.post('/accounts', { name: 'L', currency: 'USD', ...body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
  const ok = await api.post('/accounts', { name: 'L', currency: 'USD', overdraftLimit: 0, dailyWithdrawalLimit: null });
  assert.equal(ok.status, 201);
  const set = await api.post('/accounts', { name: 'L', currency: 'USD', overdraftLimit: 500, dailyWithdrawalLimit: 1000 });
  assert.equal(set.body.overdraftLimit, 500);
  assert.equal(set.body.dailyWithdrawalLimit, 1000);
});

test('f2: other fields are ignored (a client cannot set its balance or status)', async () => {
  const r = await api.post('/accounts', { name: 'Mallory', currency: 'USD', balance: 99999, available: 99999, status: 'frozen', id: 'acc_mine' });
  assert.equal(r.status, 201);
  assert.equal(r.body.balance, 0);
  assert.equal(r.body.available, 0);
  assert.equal(r.body.status, 'active');
  assert.notEqual(r.body.id, 'acc_mine');
});

test('f2: GET /accounts/{id} returns the account, or 404 NOT_FOUND', async () => {
  const a = await api.account({ name: 'Get me' });
  const r = await api.get(`/accounts/${a.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.id, a.id);
  assert.equal(r.body.name, 'Get me');
  const m = await api.get('/accounts/acc_nothere');
  assert.equal(m.status, 404);
  assert.equal(code(m), 'NOT_FOUND');
});

test('f2: GET /accounts lists every account in the order they were created', async () => {
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push((await api.account({ name: `Order ${i}` })).id);
  const r = await api.get('/accounts');
  assert.equal(r.status, 200);
  const all = r.body.items.map((a) => a.id);
  const pos = ids.map((id) => all.indexOf(id));
  assert.ok(pos.every((p) => p >= 0), 'every new account is listed');
  assert.ok(pos[0] < pos[1] && pos[1] < pos[2], 'in creation order');
});

test('f3: a deposit returns the transaction with its double entry', async () => {
  const a = await api.account({ currency: 'GBP' });
  const r = await api.post(`/accounts/${a.id}/deposits`, { amount: 1050 });
  assert.equal(r.status, 201);
  const t = r.body;
  assert.match(t.id, /^txn_/);
  assert.equal(t.type, 'deposit');
  assert.equal(t.status, 'posted');
  assert.equal(t.amount, 1050);
  assert.equal(t.currency, 'GBP');
  assert.equal(t.description, null);
  assert.equal(t.reversedBy, null);
  assert.match(t.createdAt, ISO_MS);
  assert.deepEqual(sortEntries(t.entries), sortEntries([{ accountId: 'world:GBP', amount: -1050 }, { accountId: a.id, amount: 1050 }]));
});

test('f3: a deposit raises balance and available', async () => {
  const a = await api.account({});
  await api.post(`/accounts/${a.id}/deposits`, { amount: 700 });
  await api.post(`/accounts/${a.id}/deposits`, { amount: 300 });
  const r = await api.get(`/accounts/${a.id}`);
  assert.equal(r.body.balance, 1000);
  assert.equal(r.body.available, 1000);
  assert.equal(r.body.held, 0);
});

test('f3: an amount must be an integer from 1 to 10^12', async () => {
  const a = await api.account({});
  for (const amount of [0, -1, 1.5, '100', null, 1e12 + 1]) {
    const r = await api.post(`/accounts/${a.id}/deposits`, { amount });
    assert.equal(r.status, 400, JSON.stringify(amount));
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
  assert.equal((await api.post(`/accounts/${a.id}/deposits`, {})).status, 400);
  assert.equal((await api.post(`/accounts/${a.id}/deposits`)).status, 400, 'no body counts as {}: the amount is missing');
  assert.equal(await api.balance(a.id), 0, 'the failed requests changed nothing');
  assert.equal((await api.post(`/accounts/${a.id}/deposits`, { amount: 1e12 })).status, 201);
});

test('f3: a description is kept, and may not exceed 200 characters', async () => {
  const a = await api.account({});
  const ok = await api.post(`/accounts/${a.id}/deposits`, { amount: 5, description: 'd'.repeat(200) });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.description, 'd'.repeat(200));
  const long = await api.post(`/accounts/${a.id}/deposits`, { amount: 5, description: 'd'.repeat(201) });
  assert.equal(long.status, 400);
  assert.equal(code(long), 'VALIDATION_ERROR');
});

test('f3: GET /transactions/{id} returns the transaction, or 404', async () => {
  const a = await api.account({});
  const t = (await api.post(`/accounts/${a.id}/deposits`, { amount: 42, description: 'salary' })).body;
  const r = await api.get(`/transactions/${t.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.id, t.id);
  assert.equal(r.body.amount, 42);
  assert.equal(r.body.description, 'salary');
  const m = await api.get('/transactions/txn_nothere');
  assert.equal(m.status, 404);
  assert.equal(code(m), 'NOT_FOUND');
});

test('f4: a withdrawal takes the money out to the world account', async () => {
  const a = await api.funded(1000, { currency: 'JPY' });
  const r = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 400 });
  assert.equal(r.status, 201);
  assert.equal(r.body.type, 'withdrawal');
  assert.equal(r.body.currency, 'JPY');
  assert.deepEqual(sortEntries(r.body.entries), sortEntries([{ accountId: a.id, amount: -400 }, { accountId: 'world:JPY', amount: 400 }]));
  assert.equal(await api.balance(a.id), 600);
});

test('f4: the funds rule: more than available is 422 INSUFFICIENT_FUNDS and changes nothing', async () => {
  const a = await api.funded(500);
  const r = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 501 });
  assert.equal(r.status, 422);
  assert.equal(code(r), 'INSUFFICIENT_FUNDS');
  assert.equal(await api.balance(a.id), 500);
  assert.equal((await api.post(`/accounts/${a.id}/withdrawals`, { amount: 500 })).status, 201);
  assert.equal(await api.balance(a.id), 0);
});

test('f4: an overdraft lets the balance go down to -overdraftLimit, no further', async () => {
  const a = await api.funded(100, { overdraftLimit: 500 });
  const r = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 600 });
  assert.equal(r.status, 201);
  assert.equal(await api.balance(a.id), -500);
  const more = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 1 });
  assert.equal(more.status, 422);
  assert.equal(code(more), 'INSUFFICIENT_FUNDS');
});

test('f4: a withdrawal from an unknown account is 404', async () => {
  const r = await api.post('/accounts/acc_nothere/withdrawals', { amount: 5 });
  assert.equal(r.status, 404);
  assert.equal(code(r), 'NOT_FOUND');
});

test('f5: a transfer moves money between accounts of one currency', async () => {
  const a = await api.funded(1000);
  const b = await api.account({});
  const r = await api.post('/transfers', { from: a.id, to: b.id, amount: 250, description: 'rent' });
  assert.equal(r.status, 201);
  assert.equal(r.body.type, 'transfer');
  assert.equal(r.body.amount, 250);
  assert.equal(r.body.currency, 'USD');
  assert.equal(r.body.description, 'rent');
  assert.deepEqual(sortEntries(r.body.entries), sortEntries([{ accountId: a.id, amount: -250 }, { accountId: b.id, amount: 250 }]));
  assert.equal(await api.balance(a.id), 750);
  assert.equal(await api.balance(b.id), 250);
});

test('f5: a transfer to the same account is 400; to an unknown one, 404', async () => {
  const a = await api.funded(100);
  const same = await api.post('/transfers', { from: a.id, to: a.id, amount: 10 });
  assert.equal(same.status, 400);
  assert.equal(code(same), 'VALIDATION_ERROR');
  const unknown = await api.post('/transfers', { from: a.id, to: 'acc_nothere', amount: 10 });
  assert.equal(unknown.status, 404);
  assert.equal(code(unknown), 'NOT_FOUND');
  const noFrom = await api.post('/transfers', { from: 'acc_nothere', to: a.id, amount: 10 });
  assert.equal(noFrom.status, 404);
  assert.equal(await api.balance(a.id), 100);
});

test('f5: different currencies without "exchange" are 422 CURRENCY_MISMATCH', async () => {
  const a = await api.funded(1000);
  const e = await api.account({ currency: 'EUR' });
  const r = await api.post('/transfers', { from: a.id, to: e.id, amount: 100 });
  assert.equal(r.status, 422);
  assert.equal(code(r), 'CURRENCY_MISMATCH');
  assert.equal(await api.balance(a.id), 1000);
  assert.equal(await api.balance(e.id), 0);
});

test('f5: the sender follows the funds rule', async () => {
  const a = await api.funded(100);
  const b = await api.account({});
  const r = await api.post('/transfers', { from: a.id, to: b.id, amount: 101 });
  assert.equal(r.status, 422);
  assert.equal(code(r), 'INSUFFICIENT_FUNDS');
  assert.equal(await api.balance(b.id), 0);
});

test('f5: "exchange": true between accounts of one currency is ignored', async () => {
  const a = await api.funded(1000);
  const b = await api.account({});
  const r = await api.post('/transfers', { from: a.id, to: b.id, amount: 300, exchange: true });
  assert.equal(r.status, 201);
  assert.equal(r.body.exchange, null);
  assert.equal(r.body.entries.length, 2);
  assert.equal(await api.balance(a.id), 700, 'no fee');
  assert.equal(await api.balance(b.id), 300);
});

test('f6: history is newest first, with accountAmount and balanceAfter', async () => {
  const a = await api.account({});
  const b = await api.funded(500);
  const d = (await api.post(`/accounts/${a.id}/deposits`, { amount: 1000 })).body;
  const w = (await api.post(`/accounts/${a.id}/withdrawals`, { amount: 300 })).body;
  const t = (await api.post('/transfers', { from: b.id, to: a.id, amount: 200 })).body;
  const r = await api.get(`/accounts/${a.id}/transactions`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.items.map((i) => i.id), [t.id, w.id, d.id]);
  assert.deepEqual(r.body.items.map((i) => i.accountAmount), [200, -300, 1000]);
  assert.deepEqual(r.body.items.map((i) => i.balanceAfter), [900, 700, 1000]);
  assert.equal(r.body.nextCursor, null);
  assert.equal(r.body.items[0].type, 'transfer');
});

test('f6: a transfer is in both accounts\' histories, with opposite accountAmounts', async () => {
  const a = await api.funded(400);
  const b = await api.account({});
  const t = (await api.post('/transfers', { from: a.id, to: b.id, amount: 150 })).body;
  const ha = (await api.get(`/accounts/${a.id}/transactions`)).body.items.find((i) => i.id === t.id);
  const hb = (await api.get(`/accounts/${b.id}/transactions`)).body.items.find((i) => i.id === t.id);
  assert.equal(ha.accountAmount, -150);
  assert.equal(hb.accountAmount, 150);
  assert.equal(ha.balanceAfter, 250);
  assert.equal(hb.balanceAfter, 150);
});

test('f6: pages of 20 by default, then nextCursor null', async () => {
  const a = await api.account({});
  for (let i = 1; i <= 25; i++) await api.post(`/accounts/${a.id}/deposits`, { amount: i });
  const p1 = await api.get(`/accounts/${a.id}/transactions`);
  assert.equal(p1.body.items.length, 20);
  assert.equal(typeof p1.body.nextCursor, 'string');
  assert.deepEqual(p1.body.items.slice(0, 3).map((i) => i.amount), [25, 24, 23]);
  const p2 = await api.get(`/accounts/${a.id}/transactions?cursor=${encodeURIComponent(p1.body.nextCursor)}`);
  assert.equal(p2.status, 200);
  assert.deepEqual(p2.body.items.map((i) => i.amount), [5, 4, 3, 2, 1]);
  assert.equal(p2.body.nextCursor, null);
});

test('f6: limit must be an integer from 1 to 100', async () => {
  const a = await api.funded(10);
  for (const limit of ['0', '101', 'abc', '2.5', '-1']) {
    const r = await api.get(`/accounts/${a.id}/transactions?limit=${limit}`);
    assert.equal(r.status, 400, limit);
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
  assert.equal((await api.get(`/accounts/${a.id}/transactions?limit=100`)).status, 200);
  assert.equal((await api.get(`/accounts/${a.id}/transactions?limit=1`)).body.items.length, 1);
});

test('f6: pages never repeat or skip, even when new transactions arrive between pages', async () => {
  const a = await api.account({});
  for (let i = 1; i <= 7; i++) await api.post(`/accounts/${a.id}/deposits`, { amount: i });
  const p1 = await api.get(`/accounts/${a.id}/transactions?limit=3`);
  assert.deepEqual(p1.body.items.map((i) => i.amount), [7, 6, 5]);
  await api.post(`/accounts/${a.id}/deposits`, { amount: 100 });
  await api.post(`/accounts/${a.id}/deposits`, { amount: 101 });
  const p2 = await api.get(`/accounts/${a.id}/transactions?limit=3&cursor=${encodeURIComponent(p1.body.nextCursor)}`);
  assert.deepEqual(p2.body.items.map((i) => i.amount), [4, 3, 2]);
  const p3 = await api.get(`/accounts/${a.id}/transactions?limit=3&cursor=${encodeURIComponent(p2.body.nextCursor)}`);
  assert.deepEqual(p3.body.items.map((i) => i.amount), [1]);
  assert.equal(p3.body.nextCursor, null);
});

test('f6: an unknown or malformed cursor is 400', async () => {
  const a = await api.funded(10);
  for (const cursor of ['garbage', 'zzz!!', '999999999']) {
    const r = await api.get(`/accounts/${a.id}/transactions?cursor=${encodeURIComponent(cursor)}`);
    assert.equal(r.status, 400, cursor);
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
});

test('f7: PATCH changes the name and limits', async () => {
  const a = await api.account({ name: 'Old' });
  const r = await api.patch(`/accounts/${a.id}`, { name: '  New name ', overdraftLimit: 250, dailyWithdrawalLimit: 900 });
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'New name');
  assert.equal(r.body.overdraftLimit, 250);
  assert.equal(r.body.dailyWithdrawalLimit, 900);
  const back = await api.patch(`/accounts/${a.id}`, { dailyWithdrawalLimit: null });
  assert.equal(back.body.dailyWithdrawalLimit, null);
  assert.equal((await api.get(`/accounts/${a.id}`)).body.name, 'New name');
});

test('f7: PATCH follows the rules of creation and a bad one changes nothing', async () => {
  const a = await api.account({ name: 'Keep' });
  for (const body of [{ name: '  ' }, { overdraftLimit: -1 }, { dailyWithdrawalLimit: 0 }, { name: 'ok', overdraftLimit: 'x' }]) {
    const r = await api.patch(`/accounts/${a.id}`, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
  const now = (await api.get(`/accounts/${a.id}`)).body;
  assert.equal(now.name, 'Keep');
  assert.equal(now.overdraftLimit, 0);
});

test('f7: PATCH with {} returns the account unchanged; an unknown account is 404', async () => {
  const a = await api.account({ name: 'Same', overdraftLimit: 7 });
  const r = await api.patch(`/accounts/${a.id}`, {});
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'Same');
  assert.equal(r.body.overdraftLimit, 7);
  assert.equal((await api.patch('/accounts/acc_nothere', { name: 'x' })).status, 404);
});

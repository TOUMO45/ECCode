'use strict';
// Features 8-16: idempotency, holds, freezing, exchange, system accounts, daily limit, reversals, closing,
// statements; and the test clock.
const { test: nodeTest, before, after } = require('node:test');
// Each test may take up to 2 minutes; the file as a whole has no limit (check.js stops the run after 15).
const test = (name, fn) => nodeTest(name, { timeout: 120000 }, fn);
const assert = require('node:assert/strict');
const { stopAll, startService, client, code, sortEntries, ISO_MS, startOfNextDay, DAY } = require('./helper');

let svc;
let api;
before(async () => {
  svc = await startService();
  api = client(svc.url);
});
after(stopAll);

const key = (k) => ({ 'Idempotency-Key': `${k}-${Math.random().toString(36).slice(2)}` });
const nextDay = () => startOfNextDay(api);

test('clock: POST /_test/clock moves the service clock and checks advanceSeconds', async () => {
  const a = Date.parse(await api.advance(1));
  const b = Date.parse(await api.advance(7200));
  assert.ok(b - a >= 7200 * 1000 && b - a < 7260 * 1000, `${a} -> ${b}`);
  for (const advanceSeconds of [0, -5, 1.5, '60']) {
    const r = await api.post('/_test/clock', { advanceSeconds });
    assert.equal(r.status, 400, String(advanceSeconds));
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
  const acc = await api.account({});
  assert.ok(Date.parse(acc.createdAt) >= b, 'creation times follow the service clock');
});

test('f8: a repeated request with the same key is replayed and done once', async () => {
  const a = await api.account({});
  const h = key('dep');
  const r1 = await api.post(`/accounts/${a.id}/deposits`, { amount: 500 }, h);
  const r2 = await api.post(`/accounts/${a.id}/deposits`, { amount: 500 }, h);
  assert.equal(r1.status, 201);
  assert.equal(r2.status, 201);
  assert.deepEqual(r2.body, r1.body);
  assert.equal(r2.headers.get('idempotent-replayed'), 'true');
  assert.equal(await api.balance(a.id), 500);
});

test('f8: the same JSON value with other key order and spacing counts as the same body', async () => {
  const a = await api.account({});
  const h = key('order');
  const r1 = await api.post(`/accounts/${a.id}/deposits`, '{"amount": 300, "description": "x"}', h);
  const r2 = await api.post(`/accounts/${a.id}/deposits`, '{ "description":"x",\n  "amount":300 }', h);
  assert.equal(r2.status, 201);
  assert.equal(r2.body.id, r1.body.id);
  assert.equal(await api.balance(a.id), 300);
});

test('f8: the same key with another body is 409 IDEMPOTENCY_CONFLICT and does nothing', async () => {
  const a = await api.account({});
  const h = key('conflict');
  await api.post(`/accounts/${a.id}/deposits`, { amount: 100 }, h);
  const r = await api.post(`/accounts/${a.id}/deposits`, { amount: 101 }, h);
  assert.equal(r.status, 409);
  assert.equal(code(r), 'IDEMPOTENCY_CONFLICT');
  assert.equal(await api.balance(a.id), 100);
  const again = await api.post(`/accounts/${a.id}/deposits`, { amount: 100 }, h);
  assert.equal(again.status, 201, 'the stored response is still the first one');
  assert.equal(again.headers.get('idempotent-replayed'), 'true');
});

test('f8: the same key on another path is 409 IDEMPOTENCY_CONFLICT', async () => {
  const a = await api.funded(1000);
  const h = key('path');
  await api.post(`/accounts/${a.id}/deposits`, { amount: 10 }, h);
  const r = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 10 }, h);
  assert.equal(r.status, 409);
  assert.equal(code(r), 'IDEMPOTENCY_CONFLICT');
  assert.equal(await api.balance(a.id), 1010);
});

test('f8: an error response is stored and replayed too', async () => {
  const a = await api.funded(100);
  const h = key('err');
  const r1 = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 150 }, h);
  assert.equal(r1.status, 422);
  await api.post(`/accounts/${a.id}/deposits`, { amount: 1000 });
  const r2 = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 150 }, h);
  assert.equal(r2.status, 422, 'replayed, not run again');
  assert.equal(code(r2), 'INSUFFICIENT_FUNDS');
  assert.equal(r2.headers.get('idempotent-replayed'), 'true');
  assert.equal(await api.balance(a.id), 1100);
});

test('f8: a key on POST /accounts does not make a second account', async () => {
  const h = key('acct');
  const name = `Idem ${Math.random()}`;
  const r1 = await api.post('/accounts', { name, currency: 'GBP' }, h);
  const r2 = await api.post('/accounts', { name, currency: 'GBP' }, h);
  assert.equal(r1.status, 201);
  assert.equal(r2.body.id, r1.body.id);
  const all = (await api.get('/accounts')).body.items.filter((x) => x.name === name);
  assert.equal(all.length, 1);
});

test('f8: a key can be used anew after 24 hours of service-clock time', async () => {
  const a = await api.account({});
  const h = key('ttl');
  const r1 = await api.post(`/accounts/${a.id}/deposits`, { amount: 40 }, h);
  await api.advance(DAY - 60);
  const r2 = await api.post(`/accounts/${a.id}/deposits`, { amount: 40 }, h);
  assert.equal(r2.body.id, r1.body.id, 'still kept just before 24 hours');
  await api.advance(120);
  const r3 = await api.post(`/accounts/${a.id}/deposits`, { amount: 40 }, h);
  assert.equal(r3.status, 201);
  assert.notEqual(r3.body.id, r1.body.id);
  assert.notEqual(r3.headers.get('idempotent-replayed'), 'true');
  assert.equal(await api.balance(a.id), 80);
});

test('f9: a hold reserves money: held and available change, the balance does not', async () => {
  const a = await api.funded(1000);
  const r = await api.post(`/accounts/${a.id}/holds`, { amount: 400 });
  assert.equal(r.status, 201);
  const h = r.body;
  assert.match(h.id, /^hold_/);
  assert.equal(h.accountId, a.id);
  assert.equal(h.amount, 400);
  assert.equal(h.currency, 'USD');
  assert.equal(h.status, 'active');
  assert.equal(h.capturedAmount, 0);
  assert.match(h.expiresAt, ISO_MS);
  assert.equal(Date.parse(h.expiresAt) - Date.parse(h.createdAt), 3600 * 1000, 'default expiry is 3600 s');
  const acc = (await api.get(`/accounts/${a.id}`)).body;
  assert.equal(acc.balance, 1000);
  assert.equal(acc.held, 400);
  assert.equal(acc.available, 600);
  const g = await api.get(`/holds/${h.id}`);
  assert.equal(g.status, 200);
  assert.equal(g.body.status, 'active');
  assert.equal((await api.get('/holds/hold_nothere')).status, 404);
});

test('f9: expiresInSeconds is from 1 to 604800', async () => {
  const a = await api.funded(1000);
  for (const expiresInSeconds of [0, 604801, 1.5, '60']) {
    const r = await api.post(`/accounts/${a.id}/holds`, { amount: 1, expiresInSeconds });
    assert.equal(r.status, 400, String(expiresInSeconds));
  }
  const r = await api.post(`/accounts/${a.id}/holds`, { amount: 1, expiresInSeconds: 604800 });
  assert.equal(r.status, 201);
  assert.equal(Date.parse(r.body.expiresAt) - Date.parse(r.body.createdAt), 604800 * 1000);
});

test('f9: a hold follows the funds rule, counting earlier holds', async () => {
  const a = await api.funded(1000, { overdraftLimit: 100 });
  assert.equal((await api.post(`/accounts/${a.id}/holds`, { amount: 800 })).status, 201);
  const r = await api.post(`/accounts/${a.id}/holds`, { amount: 301 });
  assert.equal(r.status, 422);
  assert.equal(code(r), 'INSUFFICIENT_FUNDS');
  assert.equal((await api.post(`/accounts/${a.id}/holds`, { amount: 300 })).status, 201);
  const w = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 1 });
  assert.equal(w.status, 422, 'held money cannot be withdrawn');
});

test('f9: a full capture moves the held money and needs no free funds', async () => {
  const a = await api.funded(500);
  const m = await api.account({});
  const h = (await api.post(`/accounts/${a.id}/holds`, { amount: 500 })).body;
  const r = await api.post(`/holds/${h.id}/capture`, { to: m.id });
  assert.equal(r.status, 201);
  assert.equal(r.body.type, 'capture');
  assert.equal(r.body.amount, 500);
  assert.deepEqual(sortEntries(r.body.entries), sortEntries([{ accountId: a.id, amount: -500 }, { accountId: m.id, amount: 500 }]));
  const hold = (await api.get(`/holds/${h.id}`)).body;
  assert.equal(hold.status, 'captured');
  assert.equal(hold.capturedAmount, 500);
  const acc = (await api.get(`/accounts/${a.id}`)).body;
  assert.deepEqual([acc.balance, acc.held, acc.available], [0, 0, 0]);
  assert.equal(await api.balance(m.id), 500);
});

test('f9: a partial capture releases the rest', async () => {
  const a = await api.funded(1000);
  const m = await api.account({});
  const h = (await api.post(`/accounts/${a.id}/holds`, { amount: 500 })).body;
  const r = await api.post(`/holds/${h.id}/capture`, { to: m.id, amount: 300 });
  assert.equal(r.status, 201);
  assert.equal(r.body.amount, 300);
  assert.equal((await api.get(`/holds/${h.id}`)).body.capturedAmount, 300);
  const acc = (await api.get(`/accounts/${a.id}`)).body;
  assert.deepEqual([acc.balance, acc.held, acc.available], [700, 0, 700]);
});

test('f9: capturing more than the hold is 400; to another currency, 422 CURRENCY_MISMATCH', async () => {
  const a = await api.funded(1000);
  const m = await api.account({});
  const e = await api.account({ currency: 'EUR' });
  const h = (await api.post(`/accounts/${a.id}/holds`, { amount: 200 })).body;
  const big = await api.post(`/holds/${h.id}/capture`, { to: m.id, amount: 201 });
  assert.equal(big.status, 400);
  assert.equal(code(big), 'VALIDATION_ERROR');
  const cur = await api.post(`/holds/${h.id}/capture`, { to: e.id });
  assert.equal(cur.status, 422);
  assert.equal(code(cur), 'CURRENCY_MISMATCH');
  assert.equal((await api.get(`/holds/${h.id}`)).body.status, 'active', 'still active after failed captures');
});

test('f9: void releases the hold; a hold that is not active cannot be captured or voided', async () => {
  const a = await api.funded(1000);
  const m = await api.account({});
  const h = (await api.post(`/accounts/${a.id}/holds`, { amount: 600 })).body;
  const v = await api.post(`/holds/${h.id}/void`);
  assert.equal(v.status, 200);
  assert.equal(v.body.status, 'voided');
  assert.equal((await api.get(`/accounts/${a.id}`)).body.available, 1000);
  const c = await api.post(`/holds/${h.id}/capture`, { to: m.id });
  assert.equal(c.status, 409);
  assert.equal(code(c), 'INVALID_STATE');
  assert.equal((await api.post(`/holds/${h.id}/void`)).status, 409);
  const h2 = (await api.post(`/accounts/${a.id}/holds`, { amount: 100 })).body;
  await api.post(`/holds/${h2.id}/capture`, { to: m.id });
  const c2 = await api.post(`/holds/${h2.id}/capture`, { to: m.id });
  assert.equal(c2.status, 409);
  assert.equal(code(c2), 'INVALID_STATE');
  assert.equal(await api.balance(m.id), 100);
});

test('f9: from expiresAt on, a hold is expired, no longer held, and cannot be captured', async () => {
  const a = await api.funded(1000);
  const m = await api.account({});
  const h = (await api.post(`/accounts/${a.id}/holds`, { amount: 700, expiresInSeconds: 60 })).body;
  assert.equal((await api.get(`/accounts/${a.id}`)).body.held, 700);
  await api.advance(61);
  assert.equal((await api.get(`/holds/${h.id}`)).body.status, 'expired');
  const acc = (await api.get(`/accounts/${a.id}`)).body;
  assert.equal(acc.held, 0);
  assert.equal(acc.available, 1000);
  const c = await api.post(`/holds/${h.id}/capture`, { to: m.id });
  assert.equal(c.status, 409);
  assert.equal(code(c), 'INVALID_STATE');
  assert.equal((await api.post(`/holds/${h.id}/void`)).status, 409);
});

test('f9: GET /accounts/{id}/holds lists the holds, newest first, in every status', async () => {
  const a = await api.funded(1000);
  const h1 = (await api.post(`/accounts/${a.id}/holds`, { amount: 10 })).body;
  const h2 = (await api.post(`/accounts/${a.id}/holds`, { amount: 20 })).body;
  const h3 = (await api.post(`/accounts/${a.id}/holds`, { amount: 30 })).body;
  await api.post(`/holds/${h2.id}/void`);
  const r = await api.get(`/accounts/${a.id}/holds`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.items.map((h) => h.id), [h3.id, h2.id, h1.id]);
  assert.deepEqual(r.body.items.map((h) => h.status), ['active', 'voided', 'active']);
});

test('f10: freeze and unfreeze, each only from the other state', async () => {
  const a = await api.account({});
  const f = await api.post(`/accounts/${a.id}/freeze`);
  assert.equal(f.status, 200);
  assert.equal(f.body.status, 'frozen');
  const f2 = await api.post(`/accounts/${a.id}/freeze`);
  assert.equal(f2.status, 409);
  assert.equal(code(f2), 'INVALID_STATE');
  const u = await api.post(`/accounts/${a.id}/unfreeze`);
  assert.equal(u.status, 200);
  assert.equal(u.body.status, 'active');
  assert.equal((await api.post(`/accounts/${a.id}/unfreeze`)).status, 409);
});

test('f10: a frozen account sends no money: 423 ACCOUNT_FROZEN', async () => {
  const a = await api.funded(1000);
  const b = await api.account({});
  await api.post(`/accounts/${a.id}/freeze`);
  for (const [p, body] of [[`/accounts/${a.id}/withdrawals`, { amount: 10 }], ['/transfers', { from: a.id, to: b.id, amount: 10 }], [`/accounts/${a.id}/holds`, { amount: 10 }]]) {
    const r = await api.post(p, body);
    assert.equal(r.status, 423, p);
    assert.equal(code(r), 'ACCOUNT_FROZEN');
  }
  assert.equal(await api.balance(a.id), 1000);
});

test('f10: a frozen account still receives deposits and transfers', async () => {
  const a = await api.account({});
  const b = await api.funded(500);
  await api.post(`/accounts/${a.id}/freeze`);
  assert.equal((await api.post(`/accounts/${a.id}/deposits`, { amount: 100 })).status, 201);
  assert.equal((await api.post('/transfers', { from: b.id, to: a.id, amount: 200 })).status, 201);
  assert.equal(await api.balance(a.id), 300);
});

test('f10: a hold made before the freeze can still be captured or voided', async () => {
  const a = await api.funded(1000);
  const m = await api.account({});
  const h1 = (await api.post(`/accounts/${a.id}/holds`, { amount: 300 })).body;
  const h2 = (await api.post(`/accounts/${a.id}/holds`, { amount: 200 })).body;
  await api.post(`/accounts/${a.id}/freeze`);
  assert.equal((await api.post(`/holds/${h1.id}/capture`, { to: m.id })).status, 201);
  assert.equal((await api.post(`/holds/${h2.id}/void`)).status, 200);
  assert.equal(await api.balance(m.id), 300);
});

test('f10: a frozen account is 423 before a currency mismatch or missing funds', async () => {
  const a = await api.funded(100);
  const e = await api.account({ currency: 'EUR' });
  await api.post(`/accounts/${a.id}/freeze`);
  const big = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 5000 });
  assert.equal(big.status, 423);
  const cur = await api.post('/transfers', { from: a.id, to: e.id, amount: 10 });
  assert.equal(cur.status, 423);
  assert.equal(code(cur), 'ACCOUNT_FROZEN');
});

test('f11: an exchange converts, charges 1% and shows the rate (1050 USD cents to EUR)', async () => {
  const u = await api.funded(5000);
  const e = await api.account({ currency: 'EUR' });
  const r = await api.post('/transfers', { from: u.id, to: e.id, amount: 1050, exchange: true });
  assert.equal(r.status, 201);
  assert.equal(r.body.amount, 1050);
  assert.equal(r.body.currency, 'USD');
  assert.deepEqual(r.body.exchange, { rate: '0.9150', convertedAmount: 961, fee: 10, toCurrency: 'EUR' });
  assert.equal(await api.balance(u.id), 5000 - 1060);
  assert.equal(await api.balance(e.id), 961);
});

test('f11: the five entries of an exchange', async () => {
  const g = await api.funded(10000, { currency: 'GBP' });
  const j = await api.account({ currency: 'JPY' });
  const r = await api.post('/transfers', { from: g.id, to: j.id, amount: 2000, exchange: true });
  assert.equal(r.status, 201);
  // 2000 pence x 192.60 x 10^-2 = 3852 yen; fee 20 pence.
  assert.deepEqual(sortEntries(r.body.entries), sortEntries([
    { accountId: g.id, amount: -2020 }, { accountId: 'fees:GBP', amount: 20 }, { accountId: 'exchange:GBP', amount: 2000 },
    { accountId: 'exchange:JPY', amount: -3852 }, { accountId: j.id, amount: 3852 },
  ]));
});

test('f11: 1000 JPY to USD is exactly 660.5, which is 660 (half to even)', async () => {
  const j = await api.funded(100000, { currency: 'JPY' });
  const u = await api.account({});
  const r = await api.post('/transfers', { from: j.id, to: u.id, amount: 1000, exchange: true });
  assert.equal(r.status, 201);
  assert.equal(r.body.exchange.convertedAmount, 660);
  assert.equal(r.body.exchange.rate, '0.006605');
  assert.equal(r.body.exchange.fee, 10);
});

test('f11: ties round to even both ways (300 USD to EUR is 274; 3000 JPY to USD is 1982)', async () => {
  const u = await api.funded(100000);
  const e = await api.account({ currency: 'EUR' });
  const r1 = await api.post('/transfers', { from: u.id, to: e.id, amount: 300, exchange: true });
  assert.equal(r1.body.exchange.convertedAmount, 274, '274.5 -> 274');
  const j = await api.funded(100000, { currency: 'JPY' });
  const r2 = await api.post('/transfers', { from: j.id, to: u.id, amount: 3000, exchange: true });
  assert.equal(r2.body.exchange.convertedAmount, 1982, '1981.5 -> 1982');
});

test('f11: the conversion is exact, with no floating-point error (1625 GBP pence to EUR is 1892)', async () => {
  const g = await api.funded(100000, { currency: 'GBP' });
  const e = await api.account({ currency: 'EUR' });
  const r = await api.post('/transfers', { from: g.id, to: e.id, amount: 1625, exchange: true });
  assert.equal(r.body.exchange.convertedAmount, 1892, 'exactly 1891.5 -> 1892');
  const j = await api.funded(100000, { currency: 'JPY' });
  const r2 = await api.post('/transfers', { from: j.id, to: g.id, amount: 11875, exchange: true });
  assert.equal(r2.body.exchange.convertedAmount, 6166, 'exactly 6165.5 -> 6166');
});

test('f11: the fee is 1% rounded half to even, and at least 1', async () => {
  const u = await api.funded(100000);
  const e = await api.account({ currency: 'EUR' });
  const fee = async (amount) => (await api.post('/transfers', { from: u.id, to: e.id, amount, exchange: true })).body.exchange.fee;
  assert.equal(await fee(250), 2, '2.5 -> 2');
  assert.equal(await fee(350), 4, '3.5 -> 4');
  assert.equal(await fee(50), 1, '0.5 -> 0 -> at least 1');
  assert.equal(await fee(1), 1);
  assert.equal(await fee(12345), 123);
});

test('f11: the funds rule counts amount + fee', async () => {
  const u = await api.funded(1000);
  const e = await api.account({ currency: 'EUR' });
  const r = await api.post('/transfers', { from: u.id, to: e.id, amount: 1000, exchange: true });
  assert.equal(r.status, 422);
  assert.equal(code(r), 'INSUFFICIENT_FUNDS');
  assert.equal(await api.balance(u.id), 1000);
  const ok = await api.post('/transfers', { from: u.id, to: e.id, amount: 990, exchange: true });
  assert.equal(ok.status, 201, '990 + fee 10 (9.9 -> 10) = 1000');
  assert.equal(await api.balance(u.id), 0);
});

test('f11: other transactions have "exchange": null and "reverses": null', async () => {
  const a = await api.funded(100);
  const t = (await api.get(`/accounts/${a.id}/transactions`)).body.items[0];
  assert.equal(t.exchange, null);
  assert.equal(t.reverses, null);
});

test('f12: GET /system/balances gives world, fees and exchange for every currency', async () => {
  const before = (await api.get('/system/balances')).body;
  const u = await api.funded(2000);
  const e = await api.account({ currency: 'EUR' });
  await api.post('/transfers', { from: u.id, to: e.id, amount: 1000, exchange: true });
  const r = await api.get('/system/balances');
  assert.equal(r.status, 200);
  for (const c of ['USD', 'EUR', 'GBP', 'JPY']) for (const k of ['world', 'fees', 'exchange']) assert.equal(typeof r.body[c][k], 'number', `${c}.${k}`);
  assert.equal(r.body.USD.world - before.USD.world, -2000);
  assert.equal(r.body.USD.fees - before.USD.fees, 10);
  assert.equal(r.body.USD.exchange - before.USD.exchange, 1000);
  assert.equal(r.body.EUR.exchange - before.EUR.exchange, -915);
});

test('f12: system accounts are not in GET /accounts', async () => {
  const items = (await api.get('/accounts')).body.items;
  assert.ok(items.length > 0);
  assert.ok(items.every((a) => /^acc_/.test(a.id)), 'only customer accounts');
});

test('f12: the books balance: in each currency, all balances add up to 0', async () => {
  const u = await api.funded(10000, { overdraftLimit: 1000 });
  const g = await api.funded(5000, { currency: 'GBP' });
  const j = await api.account({ currency: 'JPY' });
  await api.post('/transfers', { from: u.id, to: g.id, amount: 3333, exchange: true });
  await api.post('/transfers', { from: g.id, to: j.id, amount: 777, exchange: true });
  await api.post(`/accounts/${u.id}/withdrawals`, { amount: 7000 });
  const h = (await api.post(`/accounts/${g.id}/holds`, { amount: 100 })).body;
  await api.post(`/holds/${h.id}/capture`, { to: (await api.account({ currency: 'GBP' })).id, amount: 55 });
  const sys = (await api.get('/system/balances')).body;
  const accounts = (await api.get('/accounts')).body.items;
  for (const c of ['USD', 'EUR', 'GBP', 'JPY']) {
    const customers = accounts.filter((a) => a.currency === c).reduce((s, a) => s + a.balance, 0);
    assert.equal(customers + sys[c].world + sys[c].fees + sys[c].exchange, 0, c);
  }
});

test('f13: withdrawals past the daily limit are 422 LIMIT_EXCEEDED', async () => {
  await nextDay();
  const a = await api.funded(10000, { dailyWithdrawalLimit: 1000 });
  assert.equal((await api.post(`/accounts/${a.id}/withdrawals`, { amount: 600 })).status, 201);
  const r = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 500 });
  assert.equal(r.status, 422);
  assert.equal(code(r), 'LIMIT_EXCEEDED');
  assert.equal((await api.post(`/accounts/${a.id}/withdrawals`, { amount: 400 })).status, 201, 'exactly the limit is allowed');
  assert.equal(await api.balance(a.id), 9000);
});

test('f13: transfers and captures do not count toward the limit', async () => {
  await nextDay();
  const a = await api.funded(10000, { dailyWithdrawalLimit: 500 });
  const b = await api.account({});
  assert.equal((await api.post('/transfers', { from: a.id, to: b.id, amount: 3000 })).status, 201);
  const h = (await api.post(`/accounts/${a.id}/holds`, { amount: 2000 })).body;
  assert.equal((await api.post(`/holds/${h.id}/capture`, { to: b.id })).status, 201);
  assert.equal((await api.post(`/accounts/${a.id}/withdrawals`, { amount: 500 })).status, 201);
});

test('f13: the limit starts again on the next UTC day', async () => {
  await nextDay();
  const a = await api.funded(10000, { dailyWithdrawalLimit: 1000 });
  assert.equal((await api.post(`/accounts/${a.id}/withdrawals`, { amount: 1000 })).status, 201);
  assert.equal((await api.post(`/accounts/${a.id}/withdrawals`, { amount: 1 })).status, 422);
  await api.advance(22 * 3600);
  assert.equal((await api.post(`/accounts/${a.id}/withdrawals`, { amount: 1 })).status, 422, '23:00 the same day');
  await api.advance(2 * 3600);
  assert.equal((await api.post(`/accounts/${a.id}/withdrawals`, { amount: 1000 })).status, 201, '01:00 the next day');
});

test('f13: a reversed withdrawal no longer counts', async () => {
  await nextDay();
  const a = await api.funded(10000, { dailyWithdrawalLimit: 1000 });
  const w = (await api.post(`/accounts/${a.id}/withdrawals`, { amount: 800 })).body;
  assert.equal((await api.post(`/accounts/${a.id}/withdrawals`, { amount: 300 })).status, 422);
  assert.equal((await api.post(`/transactions/${w.id}/reverse`)).status, 201);
  assert.equal((await api.post(`/accounts/${a.id}/withdrawals`, { amount: 1000 })).status, 201);
});

test('f13: LIMIT_EXCEEDED comes before INSUFFICIENT_FUNDS', async () => {
  await nextDay();
  const a = await api.funded(50, { dailyWithdrawalLimit: 100 });
  const r = await api.post(`/accounts/${a.id}/withdrawals`, { amount: 200 });
  assert.equal(r.status, 422);
  assert.equal(code(r), 'LIMIT_EXCEEDED');
});

test('f14: reversing a deposit flips its entries and marks the original', async () => {
  const a = await api.account({});
  const d = (await api.post(`/accounts/${a.id}/deposits`, { amount: 900 })).body;
  const r = await api.post(`/transactions/${d.id}/reverse`);
  assert.equal(r.status, 201);
  assert.equal(r.body.type, 'reversal');
  assert.equal(r.body.reverses, d.id);
  assert.equal(r.body.amount, 900);
  assert.equal(r.body.currency, 'USD');
  assert.deepEqual(sortEntries(r.body.entries), sortEntries(d.entries.map((e) => ({ accountId: e.accountId, amount: -e.amount }))));
  const orig = (await api.get(`/transactions/${d.id}`)).body;
  assert.equal(orig.status, 'reversed');
  assert.equal(orig.reversedBy, r.body.id);
  assert.equal(await api.balance(a.id), 0);
});

test('f14: a transaction can be reversed once; captures and reversals cannot be', async () => {
  const a = await api.funded(1000);
  const m = await api.account({});
  const w = (await api.post(`/accounts/${a.id}/withdrawals`, { amount: 100 })).body;
  const rev = (await api.post(`/transactions/${w.id}/reverse`)).body;
  const again = await api.post(`/transactions/${w.id}/reverse`);
  assert.equal(again.status, 409);
  assert.equal(code(again), 'INVALID_STATE');
  const revrev = await api.post(`/transactions/${rev.id}/reverse`);
  assert.equal(revrev.status, 409);
  const h = (await api.post(`/accounts/${a.id}/holds`, { amount: 50 })).body;
  const cap = (await api.post(`/holds/${h.id}/capture`, { to: m.id })).body;
  const rc = await api.post(`/transactions/${cap.id}/reverse`);
  assert.equal(rc.status, 409);
  assert.equal(code(rc), 'INVALID_STATE');
  assert.equal((await api.post('/transactions/txn_nothere/reverse')).status, 404);
  assert.equal(await api.balance(a.id), 950);
});

test('f14: the account that gives money back follows the funds rule', async () => {
  const a = await api.funded(1000);
  const b = await api.account({});
  const t = (await api.post('/transfers', { from: a.id, to: b.id, amount: 600 })).body;
  await api.post(`/accounts/${b.id}/withdrawals`, { amount: 500 });
  const r = await api.post(`/transactions/${t.id}/reverse`);
  assert.equal(r.status, 422);
  assert.equal(code(r), 'INSUFFICIENT_FUNDS');
  assert.equal((await api.get(`/transactions/${t.id}`)).body.status, 'posted');
  await api.post(`/accounts/${b.id}/deposits`, { amount: 500 });
  assert.equal((await api.post(`/transactions/${t.id}/reverse`)).status, 201);
  assert.equal(await api.balance(a.id), 1000);
  assert.equal(await api.balance(b.id), 0);
});

test('f14: reversing an exchange returns everything, the fee included', async () => {
  const u = await api.funded(5000);
  const e = await api.account({ currency: 'EUR' });
  const before = (await api.get('/system/balances')).body;
  const t = (await api.post('/transfers', { from: u.id, to: e.id, amount: 2000, exchange: true })).body;
  const r = await api.post(`/transactions/${t.id}/reverse`);
  assert.equal(r.status, 201);
  assert.equal(await api.balance(u.id), 5000);
  assert.equal(await api.balance(e.id), 0);
  const after = (await api.get('/system/balances')).body;
  assert.equal(after.USD.fees, before.USD.fees);
  assert.equal(after.USD.exchange, before.USD.exchange);
  assert.equal(after.EUR.exchange, before.EUR.exchange);
});

test('f14: a reversal takes money from a frozen account too', async () => {
  const a = await api.account({});
  const d = (await api.post(`/accounts/${a.id}/deposits`, { amount: 400 })).body;
  await api.post(`/accounts/${a.id}/freeze`);
  const r = await api.post(`/transactions/${d.id}/reverse`);
  assert.equal(r.status, 201);
  assert.equal(await api.balance(a.id), 0);
});

test('f14: a transaction with a closed account cannot be reversed', async () => {
  const a = await api.funded(1000);
  const b = await api.account({});
  const t1 = (await api.post('/transfers', { from: a.id, to: b.id, amount: 100 })).body;
  await api.post('/transfers', { from: b.id, to: a.id, amount: 100 });
  assert.equal((await api.del(`/accounts/${b.id}`)).status, 200);
  const r = await api.post(`/transactions/${t1.id}/reverse`);
  assert.equal(r.status, 409);
  assert.equal(code(r), 'INVALID_STATE');
});

test('f15: an account closes only at a zero balance with no active hold', async () => {
  const a = await api.funded(100);
  const r = await api.del(`/accounts/${a.id}`);
  assert.equal(r.status, 409);
  assert.equal(code(r), 'INVALID_STATE');
  const b = await api.account({ overdraftLimit: 100 });
  await api.post(`/accounts/${b.id}/holds`, { amount: 50 });
  assert.equal((await api.del(`/accounts/${b.id}`)).status, 409, 'an active hold');
  const c = await api.funded(100);
  await api.post(`/accounts/${c.id}/withdrawals`, { amount: 100 });
  const ok = await api.del(`/accounts/${c.id}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'closed');
  assert.equal((await api.get(`/accounts/${c.id}`)).body.status, 'closed');
  assert.ok((await api.get('/accounts')).body.items.some((x) => x.id === c.id && x.status === 'closed'));
  assert.equal((await api.del('/accounts/acc_nothere')).status, 404);
});

test('f15: a closed account takes part in nothing (409 INVALID_STATE)', async () => {
  const c = await api.account({});
  const other = await api.funded(1000);
  const h = (await api.post(`/accounts/${other.id}/holds`, { amount: 10 })).body;
  await api.del(`/accounts/${c.id}`);
  const tries = [
    ['POST', `/accounts/${c.id}/deposits`, { amount: 1 }], ['POST', `/accounts/${c.id}/withdrawals`, { amount: 1 }],
    ['POST', `/accounts/${c.id}/holds`, { amount: 1 }], ['POST', '/transfers', { from: other.id, to: c.id, amount: 1 }],
    ['POST', '/transfers', { from: c.id, to: other.id, amount: 1 }], ['POST', `/holds/${h.id}/capture`, { to: c.id }],
    ['POST', `/accounts/${c.id}/freeze`, undefined], ['POST', `/accounts/${c.id}/unfreeze`, undefined],
    ['PATCH', `/accounts/${c.id}`, { name: 'again' }], ['DELETE', `/accounts/${c.id}`, undefined],
  ];
  for (const [m, p, body] of tries) {
    const r = await api(m, p, body);
    assert.equal(r.status, 409, `${m} ${p} ${JSON.stringify(body)}`);
    assert.equal(code(r), 'INVALID_STATE');
  }
  assert.equal(await api.balance(other.id), 1000);
  assert.equal((await api.get(`/holds/${h.id}`)).body.status, 'active');
});

test('f15: a closed account\'s history and statement can still be read', async () => {
  const c = await api.funded(300);
  await api.post(`/accounts/${c.id}/withdrawals`, { amount: 300 });
  await api.del(`/accounts/${c.id}`);
  const h = await api.get(`/accounts/${c.id}/transactions`);
  assert.equal(h.status, 200);
  assert.equal(h.body.items.length, 2);
  const s = await api.get(`/accounts/${c.id}/statement?from=2000-01-01T00:00:00.000Z&to=2100-01-01T00:00:00.000Z`);
  assert.equal(s.status, 200);
  assert.equal(s.body.count, 2);
});

test('f15: a closed account is 400 before 409 for a bad amount', async () => {
  const c = await api.account({});
  await api.del(`/accounts/${c.id}`);
  const r = await api.post(`/accounts/${c.id}/deposits`, { amount: 0 });
  assert.equal(r.status, 400);
});

test('f16: a statement sums a window of time', async () => {
  const a = await api.account({});
  const t0 = Date.parse((await api.post(`/accounts/${a.id}/deposits`, { amount: 1000 })).body.createdAt);
  await api.advance(3600);
  await api.post(`/accounts/${a.id}/withdrawals`, { amount: 200 });
  await api.post(`/accounts/${a.id}/deposits`, { amount: 50 });
  await api.advance(3600);
  await api.post(`/accounts/${a.id}/deposits`, { amount: 500 });
  const from = new Date(t0 + 1800 * 1000).toISOString();
  const to = new Date(t0 + 5400 * 1000).toISOString();
  const r = await api.get(`/accounts/${a.id}/statement?from=${from}&to=${to}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.accountId, a.id);
  assert.equal(r.body.openingBalance, 1000);
  assert.equal(r.body.credits, 50);
  assert.equal(r.body.debits, 200);
  assert.equal(r.body.closingBalance, 850);
  assert.equal(r.body.count, 2);
  assert.equal(r.body.from, from);
  assert.equal(r.body.to, to);
});

test('f16: from is included and to is excluded', async () => {
  const a = await api.account({});
  const d1 = (await api.post(`/accounts/${a.id}/deposits`, { amount: 10 })).body;
  await api.advance(60);
  const d2 = (await api.post(`/accounts/${a.id}/deposits`, { amount: 20 })).body;
  const r = await api.get(`/accounts/${a.id}/statement?from=${d1.createdAt}&to=${d2.createdAt}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.count, 1);
  assert.equal(r.body.credits, 10);
  assert.equal(r.body.openingBalance, 0);
  assert.equal(r.body.closingBalance, 10);
});

test('f16: from and to are required times, from before to; both come back with milliseconds', async () => {
  const a = await api.funded(10);
  for (const q of ['', '?from=2026-01-01T00:00:00Z', '?to=2026-01-01T00:00:00Z', '?from=yesterday&to=2026-01-01T00:00:00Z', '?from=2026-02-01T00:00:00Z&to=2026-01-01T00:00:00Z', '?from=2026-01-01T00:00:00Z&to=2026-01-01T00:00:00Z']) {
    const r = await api.get(`/accounts/${a.id}/statement${q}`);
    assert.equal(r.status, 400, q);
    assert.equal(code(r), 'VALIDATION_ERROR');
  }
  const ok = await api.get(`/accounts/${a.id}/statement?from=2026-01-01T00:00:00Z&to=2099-01-01T00:00:00Z`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.from, '2026-01-01T00:00:00.000Z');
  assert.equal(ok.body.to, '2099-01-01T00:00:00.000Z');
});

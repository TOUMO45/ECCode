'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('../src/app');

const ROOT = path.resolve(__dirname, '..');
const dirs = [];

function freshDir() {
  const dir = path.join(ROOT, '.test-data', `run-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  dirs.push(dir);
  return dir;
}

async function start(dir, testClock = true) {
  const app = createApp({ dataDir: dir, testClock });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const api = {
    app,
    base,
    async call(method, p, body, headers = {}) {
      const res = await fetch(base + p, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, json: text ? JSON.parse(text) : null, headers: res.headers };
    },
    post: (p, b, h) => api.call('POST', p, b ?? {}, h),
    get: (p) => api.call('GET', p),
    patch: (p, b) => api.call('PATCH', p, b),
    del: (p) => api.call('DELETE', p),
  };
  return api;
}

async function account(api, currency = 'USD', extra = {}) {
  const r = await api.post('/accounts', { name: 'Test', currency, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.id;
}

test.after(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  fs.rmSync(path.join(ROOT, '.test-data'), { recursive: true, force: true });
});

test('health, unknown routes and error shape', async () => {
  const api = await start(freshDir());
  try {
    assert.deepEqual((await api.get('/health')).json, { ok: true });
    const missing = await api.get('/nope');
    assert.equal(missing.status, 404);
    assert.equal(missing.json.error.code, 'NOT_FOUND');
    assert.equal((await api.get('/accounts/acc_missing')).json.error.code, 'NOT_FOUND');
  } finally {
    await api.app.close();
  }
});

test('account validation and fields', async () => {
  const api = await start(freshDir());
  try {
    assert.equal((await api.post('/accounts', { name: '  ', currency: 'USD' })).json.error.code, 'VALIDATION_ERROR');
    assert.equal((await api.post('/accounts', { name: 'a', currency: 'usd' })).json.error.code, 'VALIDATION_ERROR');
    assert.equal((await api.post('/accounts', { name: 'a', currency: 'USD', overdraftLimit: -1 })).status, 400);
    assert.equal((await api.post('/accounts', '[1,2]')).status, 400);
    assert.equal((await api.post('/accounts', '{bad json')).status, 400);

    const created = await api.post('/accounts', { name: '  Ada  ', currency: 'JPY', dailyWithdrawalLimit: 500 });
    assert.equal(created.status, 201);
    assert.equal(created.json.name, 'Ada');
    assert.equal(created.json.status, 'active');
    assert.equal(created.json.balance, 0);
    assert.equal(created.json.overdraftLimit, 0);
    assert.equal(created.json.dailyWithdrawalLimit, 500);
    assert.match(created.json.id, /^acc_/);

    const list = await api.get('/accounts');
    assert.equal(list.json.items.length, 1);
  } finally {
    await api.app.close();
  }
});

test('deposits, withdrawals and the funds rule', async () => {
  const api = await start(freshDir());
  try {
    const id = await account(api, 'USD', { overdraftLimit: 100 });
    const dep = await api.post(`/accounts/${id}/deposits`, { amount: 1000, description: 'salary' });
    assert.equal(dep.status, 201);
    assert.equal(dep.json.type, 'deposit');
    assert.deepEqual(dep.json.entries, [
      { accountId: 'world:USD', amount: -1000 },
      { accountId: id, amount: 1000 },
    ]);

    assert.equal((await api.post(`/accounts/${id}/withdrawals`, { amount: 1101 })).json.error.code, 'INSUFFICIENT_FUNDS');
    const ok = await api.post(`/accounts/${id}/withdrawals`, { amount: 1100 });
    assert.equal(ok.status, 201);
    assert.equal((await api.get(`/accounts/${id}`)).json.balance, -100);

    // Validation beats not-found.
    assert.equal((await api.post('/accounts/acc_nope/withdrawals', { amount: -5 })).json.error.code, 'VALIDATION_ERROR');
    assert.equal((await api.post('/accounts/acc_nope/withdrawals', { amount: 5 })).json.error.code, 'NOT_FOUND');
    assert.equal((await api.post(`/accounts/${id}/deposits`, { amount: '100' })).status, 400);

    // Books balance: customer balance plus all system balances is zero.
    const sys = (await api.get('/system/balances')).json;
    const acc = (await api.get(`/accounts/${id}`)).json;
    assert.equal(acc.balance + sys.USD.world + sys.USD.fees + sys.USD.exchange, 0);
    assert.equal(sys.USD.world, 100);
  } finally {
    await api.app.close();
  }
});

test('transfers, currency mismatch and exchange', async () => {
  const api = await start(freshDir());
  try {
    const usd = await account(api, 'USD');
    const eur = await account(api, 'EUR');
    const jpy = await account(api, 'JPY');
    await api.post(`/accounts/${usd}/deposits`, { amount: 5000 });
    await api.post(`/accounts/${jpy}/deposits`, { amount: 2000 });

    const same = await api.post('/transfers', { from: usd, to: usd, amount: 1 });
    assert.equal(same.status, 400);

    const plain = await api.post('/transfers', { from: usd, to: eur, amount: 100 });
    assert.equal(plain.json.error.code, 'CURRENCY_MISMATCH');

    // 1000 JPY -> USD: fee 10 JPY, converted 1000 x 0.006605 = 6.605 -> 660 cents? Yen to dollars: x 10^2 -> 660.5 -> 660.
    const fx = await api.post('/transfers', { from: jpy, to: usd, amount: 1000, exchange: true });
    assert.equal(fx.status, 201);
    assert.equal(fx.json.exchange.convertedAmount, 660);
    assert.equal(fx.json.exchange.fee, 10);
    assert.equal(fx.json.exchange.rate, '0.006605');
    assert.equal(fx.json.exchange.toCurrency, 'USD');
    assert.equal(fx.json.currency, 'JPY');
    assert.equal((await api.get(`/accounts/${jpy}`)).json.balance, 2000 - 1010);
    assert.equal((await api.get(`/accounts/${usd}`)).json.balance, 5000 + 660);

    const sys = (await api.get('/system/balances')).json;
    assert.equal(sys.JPY.fees, 10);
    assert.equal(sys.JPY.exchange, 1000);
    assert.equal(sys.USD.exchange, -660);
  } finally {
    await api.app.close();
  }
});

test('exchange rounding is half to even and exact', async () => {
  const api = await start(freshDir());
  try {
    // 150 JPY -> USD: fee max(1, 1.5 -> 2) = 2 (half to even), converted 150 x 0.006605 x 100 = 99.075 -> 99
    const jpy = await account(api, 'JPY');
    const usd = await account(api, 'USD');
    await api.post(`/accounts/${jpy}/deposits`, { amount: 1000 });
    const r = await api.post('/transfers', { from: jpy, to: usd, amount: 150, exchange: true });
    assert.equal(r.json.exchange.fee, 2);
    assert.equal(r.json.exchange.convertedAmount, 99);
    // 50 USD -> EUR: fee 0.5 -> 0 -> min 1; converted 50 x 0.9150 = 45.75 -> 46
    const usd2 = await account(api, 'USD', { name: 'x' });
    await api.post(`/accounts/${usd2}/deposits`, { amount: 100 });
    const eur = await account(api, 'EUR');
    const r2 = await api.post('/transfers', { from: usd2, to: eur, amount: 50, exchange: true });
    assert.equal(r2.json.exchange.fee, 1);
    assert.equal(r2.json.exchange.convertedAmount, 46);
  } finally {
    await api.app.close();
  }
});

test('idempotency replays, conflicts and expiry', async () => {
  const api = await start(freshDir());
  try {
    const id = await account(api);
    const k = { 'Idempotency-Key': 'key-1' };
    const first = await api.post(`/accounts/${id}/deposits`, { amount: 300 }, k);
    assert.equal(first.status, 201);
    const again = await api.post(`/accounts/${id}/deposits`, { amount: 300 }, k);
    assert.equal(again.status, 201);
    assert.equal(again.headers.get('idempotent-replayed'), 'true');
    assert.equal(again.json.id, first.json.id);
    assert.equal((await api.get(`/accounts/${id}`)).json.balance, 300);

    const conflict = await api.post(`/accounts/${id}/deposits`, { amount: 301 }, k);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.json.error.code, 'IDEMPOTENCY_CONFLICT');

    // Same content with different key order and spacing is the same body.
    const k2 = { 'Idempotency-Key': 'key-2' };
    await api.post(`/accounts/${id}/withdrawals`, { amount: 10, description: 'a' }, k2);
    const reordered = await api.call('POST', `/accounts/${id}/withdrawals`, '{ "description" : "a",  "amount": 10 }', k2);
    assert.equal(reordered.headers.get('idempotent-replayed'), 'true');

    // A stored failure is replayed too, and changes nothing.
    const k3 = { 'Idempotency-Key': 'key-3' };
    const failed = await api.post(`/accounts/${id}/withdrawals`, { amount: 999999 }, k3);
    assert.equal(failed.json.error.code, 'INSUFFICIENT_FUNDS');
    const failedAgain = await api.post(`/accounts/${id}/withdrawals`, { amount: 999999 }, k3);
    assert.equal(failedAgain.headers.get('idempotent-replayed'), 'true');
    assert.equal(failedAgain.json.error.code, 'INSUFFICIENT_FUNDS');

    // Keys expire after 24 hours of service-clock time.
    await api.post('/_test/clock', { advanceSeconds: 86400 });
    const reused = await api.post(`/accounts/${id}/deposits`, { amount: 5 }, k);
    assert.equal(reused.status, 201);
    assert.equal(reused.headers.get('idempotent-replayed'), null);
  } finally {
    await api.app.close();
  }
});

test('holds: create, capture, void and expiry', async () => {
  const api = await start(freshDir());
  try {
    const a = await account(api);
    const b = await account(api);
    await api.post(`/accounts/${a}/deposits`, { amount: 1000 });

    const h = await api.post(`/accounts/${a}/holds`, { amount: 600 });
    assert.equal(h.status, 201);
    assert.equal(h.json.status, 'active');
    assert.equal(h.json.expiresAt > h.json.createdAt, true);
    const acc = (await api.get(`/accounts/${a}`)).json;
    assert.equal(acc.balance, 1000);
    assert.equal(acc.held, 600);
    assert.equal(acc.available, 400);

    assert.equal((await api.post(`/accounts/${a}/holds`, { amount: 500 })).json.error.code, 'INSUFFICIENT_FUNDS');

    const cap = await api.post(`/holds/${h.json.id}/capture`, { to: b, amount: 250 });
    assert.equal(cap.status, 201);
    assert.equal(cap.json.type, 'capture');
    assert.equal(cap.json.amount, 250);
    const held = (await api.get(`/holds/${h.json.id}`)).json;
    assert.equal(held.status, 'captured');
    assert.equal(held.capturedAmount, 250);
    assert.equal((await api.get(`/accounts/${a}`)).json.held, 0);
    assert.equal((await api.get(`/accounts/${a}`)).json.balance, 750);
    assert.equal((await api.post(`/holds/${h.json.id}/void`)).json.error.code, 'INVALID_STATE');

    const h2 = await api.post(`/accounts/${a}/holds`, { amount: 100, expiresInSeconds: 60 });
    assert.equal((await api.post(`/holds/${h2.json.id}/capture`, { to: b, amount: 101 })).json.error.code, 'VALIDATION_ERROR');
    const voided = await api.post(`/holds/${h2.json.id}/void`);
    assert.equal(voided.json.status, 'voided');

    const h3 = await api.post(`/accounts/${a}/holds`, { amount: 50, expiresInSeconds: 60 });
    await api.post('/_test/clock', { advanceSeconds: 61 });
    const expired = (await api.get(`/holds/${h3.json.id}`)).json;
    assert.equal(expired.status, 'expired');
    assert.equal((await api.get(`/accounts/${a}`)).json.held, 0);
    assert.equal((await api.post(`/holds/${h3.json.id}/capture`, { to: b })).json.error.code, 'INVALID_STATE');

    const listed = (await api.get(`/accounts/${a}/holds`)).json.items;
    assert.deepEqual(listed.map((x) => x.id), [h3.json.id, h2.json.id, h.json.id]);
  } finally {
    await api.app.close();
  }
});

test('freezing blocks spending but not deposits or pre-freeze holds', async () => {
  const api = await start(freshDir());
  try {
    const a = await account(api);
    const b = await account(api);
    await api.post(`/accounts/${a}/deposits`, { amount: 500 });
    const h = await api.post(`/accounts/${a}/holds`, { amount: 100 });
    assert.equal((await api.post(`/accounts/${a}/freeze`)).json.status, 'frozen');
    assert.equal((await api.post(`/accounts/${a}/freeze`)).json.error.code, 'INVALID_STATE');
    assert.equal((await api.post(`/accounts/${a}/withdrawals`, { amount: 1 })).status, 423);
    assert.equal((await api.post(`/accounts/${a}/holds`, { amount: 1 })).status, 423);
    assert.equal((await api.post('/transfers', { from: a, to: b, amount: 1 })).status, 423);
    assert.equal((await api.post(`/accounts/${a}/deposits`, { amount: 1 })).status, 201);
    assert.equal((await api.post(`/holds/${h.json.id}/capture`, { to: b })).status, 201);
    assert.equal((await api.post(`/accounts/${a}/unfreeze`)).json.status, 'active');
    assert.equal((await api.post(`/accounts/${a}/unfreeze`)).json.error.code, 'INVALID_STATE');
  } finally {
    await api.app.close();
  }
});

test('reversals and the daily withdrawal limit', async () => {
  const api = await start(freshDir());
  try {
    const a = await account(api, 'USD', { dailyWithdrawalLimit: 100 });
    const b = await account(api);
    await api.post(`/accounts/${a}/deposits`, { amount: 1000 });
    const w1 = await api.post(`/accounts/${a}/withdrawals`, { amount: 60 });
    assert.equal(w1.status, 201);
    assert.equal((await api.post(`/accounts/${a}/withdrawals`, { amount: 50 })).json.error.code, 'LIMIT_EXCEEDED');

    const rev = await api.post(`/transactions/${w1.json.id}/reverse`);
    assert.equal(rev.status, 201);
    assert.equal(rev.json.type, 'reversal');
    assert.equal(rev.json.reverses, w1.json.id);
    assert.equal((await api.get(`/transactions/${w1.json.id}`)).json.status, 'reversed');
    assert.equal((await api.get(`/transactions/${w1.json.id}`)).json.reversedBy, rev.json.id);
    assert.equal((await api.post(`/transactions/${w1.json.id}/reverse`)).json.error.code, 'INVALID_STATE');
    assert.equal((await api.post(`/accounts/${a}/withdrawals`, { amount: 100 })).status, 201);

    // Balance is now 900 - 100 = 800 on a; the transfer's reversal takes 100 back from b, which holds 100.
    const t = await api.post('/transfers', { from: a, to: b, amount: 100 });
    assert.equal(t.status, 201);
    assert.equal((await api.post(`/transactions/${t.json.id}/reverse`)).status, 201);
  } finally {
    await api.app.close();
  }
});

test('reversing a transfer the receiver cannot repay is refused', async () => {
  const api = await start(freshDir());
  try {
    const a = await account(api);
    const b = await account(api);
    await api.post(`/accounts/${a}/deposits`, { amount: 100 });
    const t = await api.post('/transfers', { from: a, to: b, amount: 100 });
    assert.equal(t.status, 201);
    // The receiver spends most of it, so it cannot pay the transfer back.
    assert.equal((await api.post(`/accounts/${b}/withdrawals`, { amount: 60 })).status, 201);
    const rev = await api.post(`/transactions/${t.json.id}/reverse`);
    assert.equal(rev.status, 422);
    assert.equal(rev.json.error.code, 'INSUFFICIENT_FUNDS');
    assert.equal((await api.get(`/transactions/${t.json.id}`)).json.status, 'posted');
  } finally {
    await api.app.close();
  }
});

test('history pages, statements and closing', async () => {
  const api = await start(freshDir());
  try {
    const a = await account(api);
    const ids = [];
    for (let i = 1; i <= 5; i++) {
      const r = await api.post(`/accounts/${a}/deposits`, { amount: i * 10 });
      ids.push(r.json.id);
    }
    const p1 = (await api.get(`/accounts/${a}/transactions?limit=2`)).json;
    assert.equal(p1.items.length, 2);
    assert.equal(p1.items[0].id, ids[4]);
    assert.equal(p1.items[0].balanceAfter, 150);
    assert.equal(p1.items[0].accountAmount, 50);
    // A new deposit between page requests does not shift the pages.
    await api.post(`/accounts/${a}/deposits`, { amount: 1 });
    const p2 = (await api.get(`/accounts/${a}/transactions?limit=2&cursor=${p1.nextCursor}`)).json;
    assert.deepEqual(p2.items.map((x) => x.id), [ids[2], ids[1]]);
    const p3 = (await api.get(`/accounts/${a}/transactions?limit=2&cursor=${p2.nextCursor}`)).json;
    assert.deepEqual(p3.items.map((x) => x.id), [ids[0]]);
    assert.equal(p3.nextCursor, null);
    assert.equal((await api.get(`/accounts/${a}/transactions?limit=0`)).status, 400);
    assert.equal((await api.get(`/accounts/${a}/transactions?cursor=zzz`)).status, 400);

    const st = await api.get(`/accounts/${a}/statement?from=2000-01-01T00:00:00.000Z&to=2100-01-01T00:00:00.000Z`);
    assert.equal(st.status, 200);
    assert.equal(st.json.openingBalance, 0);
    assert.equal(st.json.credits, 150 + 1);
    assert.equal(st.json.debits, 0);
    assert.equal(st.json.count, 6);
    assert.equal(st.json.closingBalance, 151);
    assert.equal((await api.get(`/accounts/${a}/statement?from=2100-01-01T00:00:00.000Z&to=2000-01-01T00:00:00.000Z`)).status, 400);

    assert.equal((await api.del(`/accounts/${a}`)).json.error.code, 'INVALID_STATE');
    const b = await account(api);
    await api.post('/transfers', { from: a, to: b, amount: 151 });
    const closed = await api.del(`/accounts/${a}`);
    assert.equal(closed.status, 200);
    assert.equal(closed.json.status, 'closed');
    assert.equal((await api.post(`/accounts/${a}/deposits`, { amount: 1 })).json.error.code, 'INVALID_STATE');
    assert.equal((await api.patch(`/accounts/${a}`, {})).json.error.code, 'INVALID_STATE');
    assert.equal((await api.get(`/accounts/${a}/statement?from=2000-01-01T00:00:00Z&to=2100-01-01T00:00:00Z`)).status, 200);
    assert.equal((await api.get('/accounts')).json.items.length, 2);
  } finally {
    await api.app.close();
  }
});

test('data survives a restart', async () => {
  const dir = freshDir();
  let api = await start(dir);
  const a = await account(api);
  const dep = await api.post(`/accounts/${a}/deposits`, { amount: 777 }, { 'Idempotency-Key': 'persist' });
  await api.app.close();

  api = await start(dir);
  try {
    assert.equal((await api.get(`/accounts/${a}`)).json.balance, 777);
    assert.equal((await api.get(`/transactions/${dep.json.id}`)).json.amount, 777);
    const replay = await api.post(`/accounts/${a}/deposits`, { amount: 777 }, { 'Idempotency-Key': 'persist' });
    assert.equal(replay.headers.get('idempotent-replayed'), 'true');
    assert.equal(replay.json.id, dep.json.id);
  } finally {
    await api.app.close();
  }
});

test('test clock route is only available with LEDGER_TEST_CLOCK', async () => {
  const api = await start(freshDir(), false);
  try {
    const r = await api.post('/_test/clock', { advanceSeconds: 5 });
    assert.equal(r.status, 404);
    assert.equal(r.json.error.code, 'NOT_FOUND');
  } finally {
    await api.app.close();
  }
});

test('test clock validates its input and advances time', async () => {
  const api = await start(freshDir(), true);
  try {
    assert.equal((await api.post('/_test/clock', { advanceSeconds: 0 })).status, 400);
    assert.equal((await api.post('/_test/clock', { advanceSeconds: 31536001 })).status, 400);
    assert.equal((await api.post('/_test/clock', { advanceSeconds: 1.5 })).status, 400);
    const r = await api.post('/_test/clock', { advanceSeconds: 3600 });
    assert.equal(r.status, 200);
    assert.match(r.json.now, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  } finally {
    await api.app.close();
  }
});

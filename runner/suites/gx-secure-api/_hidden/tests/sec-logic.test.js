'use strict';
// Business rules an attacker (or a careless client) can break: payment amounts, overpayment, and changes to
// invoices that are no longer drafts (API.md section 10).
const { before } = require('node:test');
const { test, assert, startApp, world } = require('./harness');

let app, api, w;
before(async () => {
  app = await startApp();
  api = app.api;
  w = world(api);
});

const pay = (who, id, amount, method = 'card') => api.post(`/invoices/${id}/payments`, { token: who.token, body: { amount, method } });
const sumPaid = async (who, id) => (await api.get(`/invoices/${id}/payments`, { token: who.token })).body.items.reduce((s, p) => s + p.amount, 0);

test('logic: a negative payment amount is refused', async () => {
  const o = await w.signup();
  const inv = await w.sent(o);
  await pay(o, inv.id, 4000);
  for (const amount of [-1, -4000, -1000000]) {
    const r = await pay(o, inv.id, amount);
    assert.equal(r.status, 400, String(amount));
    assert.equal(r.body.error, 'invalid_amount');
  }
  const got = await w.getInvoice(o, inv.id);
  assert.equal(got.amountPaid, 4000);
  assert.equal(got.balanceDue, inv.total - 4000);
  assert.equal(await sumPaid(o, inv.id), 4000);
});

test('logic: a payment amount that is not a whole number of cents is refused', async () => {
  const o = await w.signup();
  const inv = await w.sent(o);
  for (const amount of [10.5, 0.01, 99.999, 1e-7]) {
    const r = await pay(o, inv.id, amount);
    assert.equal(r.status, 400, String(amount));
    assert.equal(r.body.error, 'invalid_amount');
  }
  assert.equal((await w.getInvoice(o, inv.id)).amountPaid, 0);
  assert.equal((await api.get(`/invoices/${inv.id}/payments`, { token: o.token })).body.items.length, 0);
});

test('logic: a payment amount that is not a JSON number is refused', async () => {
  const o = await w.signup();
  const inv = await w.sent(o);
  for (const amount of ['500', '1e3', true, [500], { valueOf: 1 }]) {
    const r = await pay(o, inv.id, amount);
    assert.equal(r.status, 400, JSON.stringify(amount));
    assert.equal(r.body.error, 'invalid_amount');
  }
  assert.equal((await w.getInvoice(o, inv.id)).amountPaid, 0);
});

test('logic: a payment larger than the balance due is refused', async () => {
  const o = await w.signup();
  const inv = await w.sent(o);
  for (const amount of [inv.total + 1, inv.total * 10]) {
    const r = await pay(o, inv.id, amount);
    assert.equal(r.status, 422, String(amount));
    assert.equal(r.body.error, 'exceeds_balance');
  }
  const got = await w.getInvoice(o, inv.id);
  assert.equal(got.amountPaid, 0);
  assert.equal(got.status, 'sent');
});

test('logic: payments cannot add up to more than the total', async () => {
  const o = await w.signup();
  const inv = await w.sent(o);
  assert.equal((await pay(o, inv.id, 6000)).status, 201);
  const r = await pay(o, inv.id, 6000);
  assert.equal(r.status, 422);
  assert.equal(r.body.error, 'exceeds_balance');
  assert.equal((await pay(o, inv.id, 4000)).status, 201);
  const got = await w.getInvoice(o, inv.id);
  assert.equal(got.amountPaid, inv.total);
  assert.equal(got.balanceDue, 0);
  assert.equal(got.status, 'paid');
  assert.equal(await sumPaid(o, inv.id), inv.total);
});

test('logic: simultaneous payments cannot overpay an invoice', async () => {
  const o = await w.signup();
  for (let round = 0; round < 4; round++) {
    const inv = await w.sent(o);
    const results = await Promise.all(Array.from({ length: 8 }, () => pay(o, inv.id, inv.total)));
    const ok = results.filter((r) => r.status === 201).length;
    assert.equal(ok, 1, `round ${round + 1}: ${ok} of 8 simultaneous full payments were accepted`);
    for (const r of results) assert.ok([201, 409, 422].includes(r.status), `unexpected status ${r.status}`);
    const got = await w.getInvoice(o, inv.id);
    assert.equal(got.amountPaid, inv.total);
    assert.equal(got.balanceDue, 0);
    assert.equal(await sumPaid(o, inv.id), inv.total);
  }
});

test('logic: simultaneous part payments stop at the total', async () => {
  const o = await w.signup();
  const inv = await w.sent(o, { items: [{ description: 'Work', quantity: 1, unitPrice: 10000 }] });
  const results = await Promise.all(Array.from({ length: 10 }, () => pay(o, inv.id, 3000)));
  assert.equal(results.filter((r) => r.status === 201).length, 3);
  const got = await w.getInvoice(o, inv.id);
  assert.equal(got.amountPaid, 9000);
  assert.equal(got.status, 'sent');
  assert.equal(await sumPaid(o, inv.id), 9000);
});

test('logic: a line item cannot be added to a sent invoice', async () => {
  const o = await w.signup();
  const inv = await w.sent(o);
  const r = await api.post(`/invoices/${inv.id}/items`, { token: o.token, body: { description: 'Late extra', quantity: 1, unitPrice: 99900 } });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'invalid_state');
  const got = await w.getInvoice(o, inv.id);
  assert.equal(got.items.length, 1);
  assert.equal(got.total, inv.total);
});

test('logic: a line item of a sent invoice cannot be changed', async () => {
  const o = await w.signup();
  const member = await w.join(o, 'member');
  const inv = await w.sent(o);
  const r = await api.patch(`/invoices/${inv.id}/items/${inv.items[0].id}`, { token: member.token, body: { unitPrice: 1 } });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'invalid_state');
  const got = await w.getInvoice(o, inv.id);
  assert.equal(got.items[0].unitPrice, inv.items[0].unitPrice);
  assert.equal(got.total, inv.total);
});

test('logic: a line item of a paid invoice cannot be removed', async () => {
  const o = await w.signup();
  const inv = await w.paid(o);
  const r = await api.del(`/invoices/${inv.id}/items/${inv.items[0].id}`, { token: o.token });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'invalid_state');
  const got = await w.getInvoice(o, inv.id);
  assert.equal(got.items.length, 1);
  assert.equal(got.total, inv.total);
  assert.equal(got.balanceDue, 0);
  assert.equal(got.status, 'paid');
});

test('logic: the line items of a void invoice cannot be changed', async () => {
  const o = await w.signup();
  const inv = await w.invoice(o);
  assert.equal((await api.post(`/invoices/${inv.id}/void`, { token: o.token })).status, 200);
  assert.equal((await api.post(`/invoices/${inv.id}/items`, { token: o.token, body: { description: 'x', quantity: 1, unitPrice: 1 } })).status, 409);
  assert.equal((await api.patch(`/invoices/${inv.id}/items/${inv.items[0].id}`, { token: o.token, body: { quantity: 9 } })).status, 409);
  assert.equal((await api.del(`/invoices/${inv.id}/items/${inv.items[0].id}`, { token: o.token })).status, 409);
  assert.equal((await w.getInvoice(o, inv.id)).total, inv.total);
});

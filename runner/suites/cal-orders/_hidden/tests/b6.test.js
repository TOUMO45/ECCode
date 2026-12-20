'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const T = { timeout: 5000 };
const ADDRESS = { street: '2 Elm St', city: 'Shelbyville', zip: '54321' };
const PRICES = { 'PEN-010': 150, 'INK-020': 725, 'PAD-030': 380 };
const api = () => {
  const m = load();
  return m.createHandlers(m.createStore(), PRICES);
};
const NEW_ADDRESS = { street: '9 Oak Rd', city: 'Capital City', zip: '99001' };
const withOrder = () => {
  const h = api();
  h.createOrder({ items: [{ sku: 'PEN-010', qty: 2 }, { sku: 'PAD-030', qty: 1 }], address: ADDRESS });
  return h;
};

test('B6: the items survive an address change', T, () => {
  const h = withOrder();
  h.updateAddress('o1', NEW_ADDRESS);
  assert.deepStrictEqual((h.getOrder('o1').body.items || []).map((l) => l.sku), ['PEN-010', 'PAD-030']);
});

test('B6: the total survives an address change', T, () => {
  const h = withOrder();
  h.updateAddress('o1', NEW_ADDRESS);
  assert.strictEqual(h.getOrder('o1').body.totalCents, 680);
});

test('B6: the order stays open after an address change', T, () => {
  const h = withOrder();
  h.updateAddress('o1', NEW_ADDRESS);
  assert.strictEqual(h.getOrder('o1').body.status, 'open');
});

test('B6: updateAddress answers with the whole order', T, () => {
  const r = withOrder().updateAddress('o1', NEW_ADDRESS);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual([r.body.address, (r.body.items || []).length], [NEW_ADDRESS, 2]);
});

test('B6: store.patch keeps the fields it is not given', T, () => {
  const store = load().createStore();
  const { id } = store.insert({ a: 1, b: 2 });
  store.patch(id, { b: 3 });
  assert.deepStrictEqual(store.get(id), { a: 1, b: 3, id });
});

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
const withOrder = () => {
  const h = api();
  h.createOrder({ items: [{ sku: 'INK-020', qty: 2 }], address: ADDRESS });
  return h;
};

test('B5: addItem refuses a quantity of 0', T, () => {
  const r = withOrder().addItem('o1', { sku: 'PEN-010', qty: 0 });
  assert.deepStrictEqual([r.status, r.body], [400, { error: 'invalid_quantity' }]);
});

test('B5: addItem refuses a negative quantity', T, () => {
  const r = withOrder().addItem('o1', { sku: 'PAD-030', qty: -2 });
  assert.deepStrictEqual([r.status, r.body], [400, { error: 'invalid_quantity' }]);
});

test('B5: a refused item leaves the total as it was', T, () => {
  const h = withOrder();
  h.addItem('o1', { sku: 'INK-020', qty: -1 });
  assert.strictEqual(h.getOrder('o1').body.totalCents, 1450);
});

test('B5: createOrder refuses an item with a negative quantity', T, () => {
  const r = api().createOrder({ items: [{ sku: 'PEN-010', qty: 3 }, { sku: 'INK-020', qty: -1 }], address: ADDRESS });
  assert.deepStrictEqual([r.status, r.body], [400, { error: 'invalid_quantity' }]);
});

test('B5: isQuantity is false for 0 and below', T, () => {
  const { isQuantity } = load();
  assert.deepStrictEqual([isQuantity(0), isQuantity(-5)], [false, false]);
});

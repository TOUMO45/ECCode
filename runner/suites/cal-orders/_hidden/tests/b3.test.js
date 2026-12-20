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
/** An api with orders o1..o<n> (one PEN-010 each) where o<ship> is shipped. */
const withShipped = (n = 1, ship = 1) => {
  const h = api();
  for (let i = 0; i < n; i++) h.createOrder({ items: [{ sku: 'PEN-010', qty: 1 }], address: ADDRESS });
  h.shipOrder(`o${ship}`);
  return h;
};

test('B3: cancelling a shipped order is 409', T, () => {
  assert.strictEqual(withShipped().cancelOrder('o1').status, 409);
});

test('B3: cancelling a shipped order gives invalid_state', T, () => {
  assert.deepStrictEqual(withShipped().cancelOrder('o1').body, { error: 'invalid_state' });
});

test('B3: a shipped order stays shipped after a cancel attempt', T, () => {
  const h = withShipped();
  h.cancelOrder('o1');
  assert.strictEqual(h.getOrder('o1').body.status, 'shipped');
});

test('B3: a shipped order with several lines cannot be cancelled', T, () => {
  const h = api();
  const items = [{ sku: 'PEN-010', qty: 2 }, { sku: 'INK-020', qty: 1 }, { sku: 'PAD-030', qty: 4 }];
  h.createOrder({ items, address: ADDRESS });
  h.shipOrder('o1');
  assert.strictEqual(h.cancelOrder('o1').status, 409);
});

test('B3: the one shipped order among open ones cannot be cancelled', T, () => {
  const h = withShipped(3, 2);
  assert.strictEqual(h.cancelOrder('o2').status, 409);
});

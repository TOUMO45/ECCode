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
const withOrders = (n) => {
  const h = api();
  for (let i = 0; i < n; i++) h.createOrder({ address: ADDRESS });
  return h;
};
const ids = (r) => r.body.orders.map((o) => o.id);

test('B1: the default page holds 20 orders', T, () => {
  assert.strictEqual(withOrders(25).listOrders().body.orders.length, 20);
});

test('B1: a page of 5 holds the first 5 orders', T, () => {
  assert.deepStrictEqual(ids(withOrders(12).listOrders({ limit: 5 })), ['o1', 'o2', 'o3', 'o4', 'o5']);
});

test('B1: a page with an offset stops at its limit', T, () => {
  assert.deepStrictEqual(ids(withOrders(30).listOrders({ limit: 3, offset: 10 })), ['o11', 'o12', 'o13']);
});

test('B1: a page of 100 holds 100 orders', T, () => {
  assert.strictEqual(withOrders(120).listOrders({ limit: 100 }).body.orders.length, 100);
});

test('B1: a page of 1 holds the first order only', T, () => {
  assert.deepStrictEqual(ids(withOrders(3).listOrders({ limit: 1 })), ['o1']);
});

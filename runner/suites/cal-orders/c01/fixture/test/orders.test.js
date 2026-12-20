'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { createStore, createHandlers, formatCents, isSku } = require('../index.js');

const PRICES = { 'TEA-001': 450, 'MUG-002': 1299 };
const ADDRESS = { street: '1 Main St', city: 'Springfield', zip: '12345' };
const setup = () => createHandlers(createStore(), PRICES);

test('createOrder makes an open order', () => {
  const r = setup().createOrder({ items: [{ sku: 'TEA-001', qty: 2 }], address: ADDRESS });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.body.id, 'o1');
  assert.strictEqual(r.body.status, 'open');
  assert.strictEqual(r.body.totalCents, 900);
});

test('getOrder finds an order by its id', () => {
  const api = setup();
  api.createOrder({ address: ADDRESS });
  const r = api.getOrder('o1');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.id, 'o1');
});

test('addItem adds a line and updates the total', () => {
  const api = setup();
  api.createOrder({ items: [{ sku: 'TEA-001', qty: 1 }], address: ADDRESS });
  const r = api.addItem('o1', { sku: 'MUG-002', qty: 1 });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.items.length, 2);
  assert.strictEqual(r.body.totalCents, 1749);
});

test('shipOrder ships an open order', () => {
  const api = setup();
  api.createOrder({ items: [{ sku: 'MUG-002', qty: 1 }], address: ADDRESS });
  const r = api.shipOrder('o1');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.status, 'shipped');
});

test('listOrders returns at most limit orders', () => {
  const api = setup();
  for (let i = 0; i < 5; i++) api.createOrder({ address: ADDRESS });
  const r = api.listOrders({ limit: 2 });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.orders.map((o) => o.id), ['o1', 'o2']);
  assert.strictEqual(r.body.total, 5);
});

test('formatCents writes two digits after the point', () => {
  assert.strictEqual(formatCents(1205), '12.05');
  assert.strictEqual(formatCents(5), '0.05');
});

test('isSku accepts three capitals, a hyphen and three digits', () => {
  assert.strictEqual(isSku('TEA-001'), true);
  assert.strictEqual(isSku('tea-001'), false);
  assert.strictEqual(isSku('TEA-01'), false);
});

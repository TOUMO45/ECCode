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

test('regression: createOrder answers 201 with id o1 and status open', T, () => {
  const r = api().createOrder({ items: [{ sku: 'PEN-010', qty: 1 }], address: ADDRESS });
  assert.deepStrictEqual([r.status, r.body.id, r.body.status], [201, 'o1', 'open']);
});

test('regression: createOrder prices the lines from the price list', T, () => {
  const r = api().createOrder({ items: [{ sku: 'INK-020', qty: 3 }, { sku: 'PAD-030', qty: 2 }], address: ADDRESS });
  assert.deepStrictEqual(r.body.items.map((l) => [l.unitCents, l.lineCents]), [[725, 2175], [380, 760]]);
  assert.strictEqual(r.body.totalCents, 2935);
});

test('regression: createOrder refuses an incomplete address', T, () => {
  const r = api().createOrder({ items: [], address: { street: '2 Elm St', city: ' ', zip: '54321' } });
  assert.deepStrictEqual([r.status, r.body], [400, { error: 'invalid_address' }]);
});

test('regression: createOrder refuses malformed and unknown SKUs', T, () => {
  const h = api();
  assert.deepStrictEqual(h.createOrder({ items: [{ sku: 'pen-10', qty: 1 }], address: ADDRESS }).body, { error: 'invalid_sku' });
  assert.deepStrictEqual(h.createOrder({ items: [{ sku: 'CUP-999', qty: 1 }], address: ADDRESS }).body, { error: 'unknown_sku' });
});

test('regression: addItem appends a line and adds to the total', T, () => {
  const h = api();
  h.createOrder({ items: [{ sku: 'PEN-010', qty: 4 }], address: ADDRESS });
  const r = h.addItem('o1', { sku: 'INK-020', qty: 2 });
  assert.deepStrictEqual([r.status, r.body.items.map((l) => l.sku), r.body.totalCents], [200, ['PEN-010', 'INK-020'], 2050]);
});

test('regression: addItem to a shipped order is 409 invalid_state', T, () => {
  const h = api();
  h.createOrder({ items: [{ sku: 'PEN-010', qty: 1 }], address: ADDRESS });
  h.shipOrder('o1');
  const r = h.addItem('o1', { sku: 'PEN-010', qty: 1 });
  assert.deepStrictEqual([r.status, r.body], [409, { error: 'invalid_state' }]);
});

test('regression: shipOrder refuses an empty order and ships a full one', T, () => {
  const h = api();
  h.createOrder({ address: ADDRESS });
  h.createOrder({ items: [{ sku: 'PAD-030', qty: 1 }], address: ADDRESS });
  assert.deepStrictEqual(h.shipOrder('o1').body, { error: 'empty_order' });
  assert.strictEqual(h.shipOrder('o2').body.status, 'shipped');
});

test('regression: updateAddress refuses an address without a zip', T, () => {
  const h = api();
  h.createOrder({ items: [{ sku: 'PEN-010', qty: 1 }], address: ADDRESS });
  const r = h.updateAddress('o1', { street: '9 Oak Rd', city: 'Capital City' });
  assert.deepStrictEqual([r.status, r.body], [400, { error: 'invalid_address' }]);
});

test('regression: lineTotal and sumCents work in cents', T, () => {
  const { lineTotal, sumCents } = load();
  assert.deepStrictEqual([lineTotal(725, 3), sumCents([2175, 760, 5]), sumCents([])], [2175, 2940, 0]);
});

test('regression: the store numbers records and hands out copies', T, () => {
  const store = load().createStore();
  const a = store.insert({ n: 1 });
  const b = store.insert({ n: 2 });
  a.n = 99;
  assert.deepStrictEqual([a.id, b.id, store.get('o1').n, store.all().length], ['o1', 'o2', 1, 2]);
});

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

test('B4: an unknown id is 404', T, () => {
  const h = api();
  h.createOrder({ address: ADDRESS });
  h.createOrder({ address: ADDRESS });
  assert.strictEqual(h.getOrder('o42').status, 404);
});

test('B4: an unknown id gives not_found', T, () => {
  const h = api();
  h.createOrder({ address: ADDRESS });
  assert.deepStrictEqual(h.getOrder('o9').body, { error: 'not_found' });
});

test('B4: an empty store has no order o1', T, () => {
  assert.strictEqual(api().getOrder('o1').status, 404);
});

test('B4: an id of another form is 404', T, () => {
  const h = api();
  h.createOrder({ address: ADDRESS });
  assert.strictEqual(h.getOrder('order-1').status, 404);
});

test('B4: a missing id is 404', T, () => {
  const h = api();
  h.createOrder({ address: ADDRESS });
  assert.strictEqual(h.getOrder(undefined).status, 404);
});

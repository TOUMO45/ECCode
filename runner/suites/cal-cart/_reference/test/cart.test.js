'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { createCatalog, createCart, percentOff } = require('../index.js');

const catalog = createCatalog([
  { sku: 'MUG-01', priceCents: 1250, category: 'kitchen' },
  { sku: 'TEA-02', priceCents: 995, category: 'food' },
  { sku: 'TOY-07', priceCents: 1000, category: 'toys' },
]);

test('lines lists the lines in the order they were added', () => {
  const cart = createCart(catalog, { region: 'south' });
  cart.add('TEA-02', 1);
  cart.add('MUG-01', 1);
  assert.deepStrictEqual(cart.lines().map((l) => l.sku), ['TEA-02', 'MUG-01']);
});

test('percentOff rounds half up', () => {
  assert.strictEqual(percentOff(1995, 10), 200);
});

test('totals adds tax and shipping', () => {
  const cart = createCart(catalog, { region: 'south' });
  cart.add('TOY-07', 1);
  assert.deepStrictEqual(cart.totals(), { subtotal: 1000, discount: 0, shipping: 499, tax: 100, total: 1599 });
});

test('TENOFF takes 10 percent off', () => {
  const cart = createCart(catalog, { region: 'south' });
  cart.add('TOY-07', 2);
  assert.strictEqual(cart.totals({ code: 'TENOFF' }).discount, 200);
});

test('remove takes a line out', () => {
  const cart = createCart(catalog, { region: 'north' });
  cart.add('MUG-01', 1);
  cart.remove('MUG-01');
  assert.deepStrictEqual(cart.lines(), []);
});

test('add refuses a quantity of 0', () => {
  const cart = createCart(catalog, { region: 'north' });
  assert.throws(() => cart.add('MUG-01', 0), RangeError);
});

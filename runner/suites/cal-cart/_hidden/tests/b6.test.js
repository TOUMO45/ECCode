'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const T = { timeout: 5000 };
const PRODUCTS = [
  { sku: 'MUG-01', priceCents: 1250, category: 'kitchen' },
  { sku: 'TEA-02', priceCents: 995, category: 'food' },
  { sku: 'BOOK-03', priceCents: 2000, category: 'books' },
  { sku: 'LAMP-04', priceCents: 5000, category: 'home' },
  { sku: 'PEN-05', priceCents: 1995, category: 'office' },
  { sku: 'NOVEL-06', priceCents: 999, category: 'books' },
  { sku: 'TOY-07', priceCents: 1000, category: 'toys' },
  { sku: 'CHAIR-08', priceCents: 2500, category: 'home' },
];
/** A cart in a region holding the given [sku, qty] adds, made in order. */
const cart = (adds, region = 'south') => {
  const m = load();
  const c = m.createCart(m.createCatalog(PRODUCTS), { region });
  for (const [sku, qty] of adds) c.add(sku, qty);
  return c;
};
const skus = (c) => c.lines().map((l) => l.sku);

test('B6: 2 items under buy 2, get 1 give none free', T, () => {
  assert.strictEqual(load().freeItems(2, 2, 1), 0);
});

test('B6: 5 items under buy 2, get 1 give one free', T, () => {
  assert.strictEqual(load().freeItems(5, 2, 1), 1);
});

test('B6: 6 items under buy 2, get 1 give two free', T, () => {
  assert.strictEqual(load().freeItems(6, 2, 1), 2);
});

test('B6: B2G1 on 2 of a product takes nothing off', T, () => {
  assert.strictEqual(cart([['TEA-02', 2]]).totals({ code: 'B2G1' }).discount, 0);
});

test('B6: B2G1 on 4 of a product takes one off', T, () => {
  assert.strictEqual(cart([['MUG-01', 4]]).totals({ code: 'B2G1' }).discount, 1250);
});

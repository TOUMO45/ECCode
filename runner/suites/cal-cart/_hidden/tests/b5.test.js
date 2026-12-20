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

test('B5: books are taxed at 5 percent in the north', T, () => {
  assert.strictEqual(load().rateFor('north', 'books'), 5);
});

test('B5: books are not taxed in the south', T, () => {
  assert.strictEqual(load().rateFor('south', 'books'), 0);
});

test('B5: a book in the north carries 5 percent tax', T, () => {
  assert.strictEqual(cart([['BOOK-03', 1]], 'north').totals().tax, 100);
});

test('B5: in the south only the book is tax free', T, () => {
  assert.strictEqual(cart([['NOVEL-06', 1], ['TOY-07', 1]], 'south').totals().tax, 100);
});

test('B5: the tax on a 9.99 book in the north is 0.50', T, () => {
  assert.strictEqual(cart([['NOVEL-06', 1]], 'north').totals().tax, 50);
});

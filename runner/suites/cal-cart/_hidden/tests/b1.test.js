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

test('B1: three lines keep the order they were added in', T, () => {
  assert.deepStrictEqual(skus(cart([['TOY-07', 1], ['MUG-01', 1], ['BOOK-03', 1]])), ['TOY-07', 'MUG-01', 'BOOK-03']);
});

test('B1: two lines keep the order they were added in', T, () => {
  assert.deepStrictEqual(skus(cart([['TEA-02', 1], ['BOOK-03', 2]])), ['TEA-02', 'BOOK-03']);
});

test('B1: the order holds after a line is removed', T, () => {
  const c = cart([['TOY-07', 1], ['BOOK-03', 1], ['MUG-01', 1]]);
  c.remove('BOOK-03');
  assert.deepStrictEqual(skus(c), ['TOY-07', 'MUG-01']);
});

test('B1: the amounts come in the order the lines were added', T, () => {
  assert.deepStrictEqual(cart([['MUG-01', 2], ['BOOK-03', 1]]).lines().map((l) => l.amountCents), [2500, 2000]);
});

test('B1: a later sku that sorts first stays last', T, () => {
  assert.deepStrictEqual(skus(cart([['PEN-05', 1], ['LAMP-04', 1]])), ['PEN-05', 'LAMP-04']);
});

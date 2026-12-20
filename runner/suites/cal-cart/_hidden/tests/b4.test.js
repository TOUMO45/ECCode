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

test('B4: adding a sku twice makes one line', T, () => {
  assert.deepStrictEqual(cart([['TEA-02', 1], ['TEA-02', 2]]).lines(), [{ sku: 'TEA-02', qty: 3, unitCents: 995, amountCents: 2985 }]);
});

test('B4: a sku added again after another sku keeps one line', T, () => {
  const lines = cart([['MUG-01', 1], ['TOY-07', 1], ['MUG-01', 1]]).lines();
  assert.deepStrictEqual(lines.filter((l) => l.sku === 'MUG-01').map((l) => l.qty), [2]);
});

test('B4: two skus added twice each make two lines', T, () => {
  assert.strictEqual(cart([['CHAIR-08', 2], ['TEA-02', 1], ['CHAIR-08', 1], ['TEA-02', 3]]).lines().length, 2);
});

test('B4: remove takes out a sku that was added twice', T, () => {
  const c = cart([['BOOK-03', 1], ['BOOK-03', 1]]);
  c.remove('BOOK-03');
  assert.deepStrictEqual(c.lines(), []);
});

test('B4: three adds of one sku make one line of 3', T, () => {
  const c = cart([['NOVEL-06', 1], ['NOVEL-06', 1], ['NOVEL-06', 1]]);
  assert.deepStrictEqual(c.lines().map((l) => [l.qty, l.amountCents]), [[3, 2997]]);
});

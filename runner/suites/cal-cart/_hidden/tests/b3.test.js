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

test('B3: one product of exactly 50.00 ships free', T, () => {
  assert.strictEqual(cart([['LAMP-04', 1]]).totals().shipping, 0);
});

test('B3: two products making exactly 50.00 ship free', T, () => {
  assert.strictEqual(cart([['CHAIR-08', 2]]).totals().shipping, 0);
});

test('B3: four products making exactly 50.00 ship free', T, () => {
  assert.strictEqual(cart([['MUG-01', 4]]).totals().shipping, 0);
});

test('B3: exactly 50.00 after a B2G1 discount ships free', T, () => {
  assert.strictEqual(cart([['CHAIR-08', 3]]).totals({ code: 'B2G1' }).shipping, 0);
});

test('B3: the total of a 50.00 cart has no shipping in it', T, () => {
  assert.strictEqual(cart([['LAMP-04', 1]]).totals().total, 5500);
});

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

test('regression: a line shows its unit price and amount', T, () => {
  assert.deepStrictEqual(cart([['MUG-01', 2]]).lines(), [{ sku: 'MUG-01', qty: 2, unitCents: 1250, amountCents: 2500 }]);
});

test('regression: the subtotal adds up the lines', T, () => {
  assert.strictEqual(cart([['TEA-02', 2], ['TOY-07', 1]]).totals().subtotal, 2990);
});

test('regression: shipping is 4.99 below 50.00', T, () => {
  assert.strictEqual(cart([['TOY-07', 4]]).totals().shipping, 499);
});

test('regression: shipping is free above 50.00', T, () => {
  assert.strictEqual(cart([['LAMP-04', 1], ['TOY-07', 1]]).totals().shipping, 0);
});

test('regression: the north taxes other goods at 20 percent', T, () => {
  assert.strictEqual(cart([['TOY-07', 1]], 'north').totals().tax, 200);
});

test('regression: taxCents rounds half up', T, () => {
  const { taxCents } = load();
  assert.deepStrictEqual([taxCents(1234, 10), taxCents(1225, 10), taxCents(0, 20)], [123, 123, 0]);
});

test('regression: remove takes out only that line', T, () => {
  const c = cart([['MUG-01', 1], ['TOY-07', 1]]);
  c.remove('MUG-01');
  c.remove('NONE-99');
  assert.deepStrictEqual(skus(c), ['TOY-07']);
});

test('regression: add refuses unknown skus and bad quantities', T, () => {
  const c = cart([]);
  assert.throws(() => c.add('NONE-99', 1));
  assert.throws(() => c.add('MUG-01', 0), RangeError);
  assert.throws(() => c.add('MUG-01', 1.5), RangeError);
});

test('regression: totals refuses an unknown code', T, () => {
  assert.throws(() => cart([['TOY-07', 1]]).totals({ code: 'SAVE50' }));
});

test('regression: the total is subtotal minus discount plus shipping and tax', T, () => {
  assert.deepStrictEqual(cart([['TOY-07', 2]]).totals(), { subtotal: 2000, discount: 0, shipping: 499, tax: 200, total: 2699 });
});

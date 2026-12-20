'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const T = { timeout: 5000 };

test('B2: one cent is 0.01', T, () => {
  assert.strictEqual(load().formatCents(1), '0.01');
});

test('B2: a whole unit keeps two zeros', T, () => {
  assert.strictEqual(load().formatCents(100), '1.00');
});

test('B2: 1203 cents is 12.03', T, () => {
  assert.strictEqual(load().formatCents(1203), '12.03');
});

test('B2: a negative amount below ten cents keeps two digits', T, () => {
  assert.strictEqual(load().formatCents(-7), '-0.07');
});

test('B2: a large whole amount keeps two zeros', T, () => {
  assert.strictEqual(load().formatCents(250000), '2500.00');
});

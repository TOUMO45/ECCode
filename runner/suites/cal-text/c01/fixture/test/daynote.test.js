'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { slugify, daysBetween, addDays, parseDay, wrapText, weekReport } = require('../index.js');

test('slugify leaves no hyphen at the end', () => {
  assert.strictEqual(slugify('Hello world!'), 'hello-world');
});

test('daysBetween counts one day from a day to the next', () => {
  assert.strictEqual(daysBetween('2026-01-01', '2026-01-02'), 1);
});

test('addDays moves across the end of a month', () => {
  assert.strictEqual(addDays('2026-01-31', 1), '2026-02-01');
});

test('parseDay refuses a day the month does not have', () => {
  assert.throws(() => parseDay('2026-02-30'), RangeError);
});

test('wrapText splits a word longer than the width', () => {
  assert.deepStrictEqual(wrapText('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
});

test('weekReport has a heading for each of the 7 days', () => {
  const report = weekReport([], '2026-12-21');
  assert.strictEqual(report.split('\n').filter((l) => l.startsWith('## ')).length, 7);
});

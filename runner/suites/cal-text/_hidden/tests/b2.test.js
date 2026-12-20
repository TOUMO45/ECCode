'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const T = { timeout: 5000 };
const report = (entries, start) => load().weekReport(entries, start);
/** The non-empty lines of a day's section, found by the day's date, up to the next heading. */
const section = (text, day) => {
  const lines = text.split('\n');
  const rest = lines.slice(lines.findIndex((l) => l.startsWith('## ') && l.includes(` ${day} `)) + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).filter((l) => l !== '');
};
const times = (lines) => lines.map((l) => /^- (\d\d:\d\d) /.exec(l)).filter(Boolean).map((m) => m[1]);
const at = (day, list) => list.map((time) => ({ day, time, text: `Item at ${time}` }));

test('B2: March 1 to March 31 is 30 days', T, () => {
  assert.strictEqual(load().daysBetween('2026-03-01', '2026-03-31'), 30);
});

test('B2: the last day of a year to the next day is 1 day', T, () => {
  assert.strictEqual(load().daysBetween('2026-12-31', '2027-01-01'), 1);
});

test('B2: a day to itself is 0 days', T, () => {
  assert.strictEqual(load().daysBetween('2026-05-05', '2026-05-05'), 0);
});

test('B2: a week back is -7 days', T, () => {
  assert.strictEqual(load().daysBetween('2026-01-10', '2026-01-03'), -7);
});

test('B2: February of a leap year spans 29 days', T, () => {
  assert.strictEqual(load().daysBetween('2028-02-01', '2028-03-01'), 29);
});

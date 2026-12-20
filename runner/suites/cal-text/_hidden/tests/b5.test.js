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

test('B5: February 2028 has 29 days', T, () => {
  assert.strictEqual(load().daysInMonth(2028, 2), 29);
});

test('B5: February 2000 has 29 days', T, () => {
  assert.strictEqual(load().daysInMonth(2000, 2), 29);
});

test('B5: the day after 2024-02-28 is 2024-02-29', T, () => {
  assert.strictEqual(load().addDays('2024-02-28', 1), '2024-02-29');
});

test('B5: 2028-02-29 is a real day', T, () => {
  assert.deepStrictEqual(load().parseDay('2028-02-29'), { y: 2028, m: 2, d: 29 });
});

test('B5: the week of 2028-02-26 holds 29 February', T, () => {
  const days = report([], '2028-02-26').split('\n').map((l) => /^## \S+ (\d{4}-\d{2}-\d{2}) /.exec(l)).filter(Boolean).map((m) => m[1]);
  assert.deepStrictEqual(days, ['2028-02-26', '2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02', '2028-03-03']);
});

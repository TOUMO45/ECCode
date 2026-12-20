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
const names = (text) => text.split('\n').map((l) => /^## (\S+) /.exec(l)).filter(Boolean).map((m) => m[1]);

test('B6: 2026-12-21 is a Monday', T, () => {
  assert.strictEqual(load().weekday('2026-12-21'), 'Monday');
});

test('B6: 2027-01-03 is a Sunday', T, () => {
  assert.strictEqual(load().weekday('2027-01-03'), 'Sunday');
});

test('B6: 2026-07-04 is a Saturday', T, () => {
  assert.strictEqual(load().weekday('2026-07-04'), 'Saturday');
});

test('B6: the week of 2026-12-21 runs Monday to Sunday', T, () => {
  assert.deepStrictEqual(names(report([], '2026-12-21')), ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
});

test('B6: a week starting on 2027-01-07 starts on a Thursday', T, () => {
  assert.deepStrictEqual(names(report([], '2027-01-07')).slice(0, 2), ['Thursday', 'Friday']);
});

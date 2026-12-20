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

test('regression: slugify writes words with hyphens', T, () => {
  assert.strictEqual(load().slugify('Plan for Q3'), 'plan-for-q3');
});

test('regression: slugify drops accents', T, () => {
  assert.strictEqual(load().slugify('Café crème'), 'cafe-creme');
});

test('regression: addDays moves across a year and back across a month', T, () => {
  const { addDays } = load();
  assert.deepStrictEqual([addDays('2026-12-31', 1), addDays('2027-03-01', -1), addDays('2026-12-21', 6)], ['2027-01-01', '2027-02-28', '2026-12-27']);
});

test('regression: parseDay reads a day and refuses another form', T, () => {
  const { parseDay } = load();
  assert.deepStrictEqual(parseDay('2026-07-04'), { y: 2026, m: 7, d: 4 });
  assert.throws(() => parseDay('2026-7-4'), RangeError);
});

test('regression: daysInMonth knows months of 30 and 31 days and common Februaries', T, () => {
  const { daysInMonth } = load();
  assert.deepStrictEqual([daysInMonth(2026, 4), daysInMonth(2026, 1), daysInMonth(2027, 2), daysInMonth(2100, 2)], [30, 31, 28, 28]);
});

test('regression: wrapText moves a word that does not fit to the next line', T, () => {
  assert.deepStrictEqual(load().wrapText('one two three four', 9), ['one two', 'three', 'four']);
});

test('regression: wrapText splits a long word into pieces', T, () => {
  assert.deepStrictEqual(load().wrapText('supercalifragilistic', 8), ['supercal', 'ifragili', 'stic']);
});

test('regression: an empty week has its title and seven empty days', T, () => {
  const r = report([], '2026-12-21');
  const lines = r.split('\n');
  assert.deepStrictEqual([lines[0], lines.filter((l) => l === '(nothing)').length, r.endsWith('\n')], ['Week of 2026-12-21', 7, true]);
});

test('regression: an entry is written under its own day', T, () => {
  const r = report([{ day: '2026-12-22', time: '09:15', text: 'Standup' }], '2026-12-21');
  assert.deepStrictEqual([section(r, '2026-12-22'), section(r, '2026-12-23')], [['- 09:15 Standup'], ['(nothing)']]);
});

test('regression: entries outside the week are left out', T, () => {
  const r = report([{ day: '2026-12-28', time: '09:00', text: 'Next week' }, { day: '2026-12-20', time: '09:00', text: 'Last week' }], '2026-12-21');
  assert.strictEqual(r.split('\n').filter((l) => l.startsWith('- ')).length, 0);
});

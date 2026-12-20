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

test('B3: three entries of a day come earliest first', T, () => {
  const r = report(at('2026-12-22', ['17:00', '09:30', '12:15']), '2026-12-21');
  assert.deepStrictEqual(times(section(r, '2026-12-22')), ['09:30', '12:15', '17:00']);
});

test('B3: entries given latest first come earliest first', T, () => {
  const r = report(at('2026-12-23', ['18:00', '13:00', '08:45', '07:00']), '2026-12-21');
  assert.deepStrictEqual(times(section(r, '2026-12-23')), ['07:00', '08:45', '13:00', '18:00']);
});

test('B3: two entries of a day come earliest first', T, () => {
  const r = report(at('2026-12-24', ['11:00', '10:00']), '2026-12-21');
  assert.deepStrictEqual(times(section(r, '2026-12-24')), ['10:00', '11:00']);
});

test('B3: each day sorts its own entries', T, () => {
  const r = report([...at('2026-12-25', ['15:00', '09:00']), ...at('2026-12-26', ['20:00', '06:30'])], '2026-12-21');
  assert.deepStrictEqual([times(section(r, '2026-12-25')), times(section(r, '2026-12-26'))], [['09:00', '15:00'], ['06:30', '20:00']]);
});

test('B3: five mixed entries come earliest first', T, () => {
  const r = report(at('2026-12-27', ['09:00', '14:00', '08:00', '16:30', '10:00']), '2026-12-21');
  assert.deepStrictEqual(times(section(r, '2026-12-27')), ['08:00', '09:00', '10:00', '14:00', '16:30']);
});

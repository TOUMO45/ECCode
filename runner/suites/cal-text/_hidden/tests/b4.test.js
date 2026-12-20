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

test('B4: two words making exactly the width stay on one line', T, () => {
  assert.deepStrictEqual(load().wrapText('aaaa bbbb', 9), ['aaaa bbbb']);
});

test('B4: three words making exactly the width stay on one line', T, () => {
  assert.deepStrictEqual(load().wrapText('one two three', 13), ['one two three']);
});

test('B4: lines of exactly the width are filled', T, () => {
  assert.deepStrictEqual(load().wrapText('ab cd ef gh', 5), ['ab cd', 'ef gh']);
});

test('B4: a report entry of exactly 40 characters is one line', T, () => {
  const r = report([{ day: '2026-12-22', time: '10:00', text: 'Write the notes for the new sprint' }], '2026-12-21');
  assert.deepStrictEqual(section(r, '2026-12-22'), ['- 10:00 Write the notes for the new sprint']);
});

test('B4: a long report entry fills its first line to 40 characters', T, () => {
  const r = report([{ day: '2026-12-23', time: '14:00', text: 'Write the notes for the new sprint and send them' }], '2026-12-21');
  assert.deepStrictEqual(section(r, '2026-12-23'), ['- 14:00 Write the notes for the new sprint', '  and send them']);
});

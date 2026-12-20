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

test('B1: a slug drops a trailing question mark', T, () => {
  assert.strictEqual(load().slugify('Release 2.0?'), 'release-2-0');
});

test('B1: a slug drops trailing dots', T, () => {
  assert.strictEqual(load().slugify('Q&A: done...'), 'q-a-done');
});

test('B1: a slug drops accents and a trailing sign', T, () => {
  assert.strictEqual(load().slugify('Café au lait!'), 'cafe-au-lait');
});

test('B1: a slug drops spaces at both ends', T, () => {
  assert.strictEqual(load().slugify('  Plan B  '), 'plan-b');
});

test('B1: a slug drops two trailing signs', T, () => {
  assert.strictEqual(load().slugify('Why?!'), 'why');
});

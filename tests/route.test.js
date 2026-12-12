'use strict';
// eccode route (PROTOCOL A103): light by default; ref when the brief names a reference; full for a very large brief.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { route } = require('../lib/route');

const SUITES = path.join(__dirname, '..', 'runner', 'suites');
const read = (rel) => fs.readFileSync(path.join(SUITES, rel), 'utf8');
const prompt = (s) => JSON.parse(read(`${s}/c01/task.json`)).prompt;

test('a brief that names a reference goes to ref-build', () => {
  assert.strictEqual(route(read('minisql-xl/brief.md')).path, 'ref');
  assert.strictEqual(route('Build a calculator. Where this brief is silent, Python 3.12 decides.').path, 'ref');
  assert.strictEqual(route('Outputs are graded against jq 1.7 on many inputs.').path, 'ref');
});

test('the tasks Haiku alone passed take the light path, whatever their size up to the limit', () => {
  for (const s of ['wk-spec', 'ledger-brief', 'knex-issues']) assert.strictEqual(route(prompt(s)).path, 'light', s);
  assert.strictEqual(route(read('wk-spec/c01/fixture/SPEC.md')).path, 'light', 'wk-spec SPEC.md, 23K characters');
  const r = route('Add a dark mode toggle to the settings page.');
  assert.deepStrictEqual([r.path, r.command], ['light', '/eccode:light']);
});

test('a very large brief goes to the full path, with the reason', () => {
  const big = Array.from({ length: 600 }, (_, i) => `Rule ${i}: the total is rounded to cents.`).join('\n');
  const r = route(big);
  assert.strictEqual(r.path, 'full');
  assert.match(r.reasons[0], /^a very large brief: \d+ characters, \d+ sentences/);
});

test('eccode route <file> prints the path and the reasons', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'eccode.js'), 'route', path.join(SUITES, 'minisql-xl', 'brief.md')], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /^ref: \/eccode:ref-build\n {2}the brief names a reference/);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawnSync } = require('child_process');

const BIN = path.join(__dirname, '..', 'bin', 'tidelane.js');
const EX = path.join(__dirname, '..', 'examples');
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

test('quote --format json prints the API result', () => {
  const r = run('quote', path.join(EX, 'quote.json'), '--format', 'json');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(JSON.parse(r.stdout).total, 88243);
});

test('invoice --format csv', () => {
  const r = run('invoice', path.join(EX, 'records.json'), '--customer', 'RIBEIRA', '--month', '2026-09', '--format', 'csv');
  assert.strictEqual(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.strictEqual(lines.length, 7);
  assert.match(lines[6], /,credit,.*,-18\.88$/);
});

test('calendar lists working days', () => {
  const r = run('calendar', 'LIS', '2026-05', '--format', 'json');
  assert.strictEqual(r.status, 0, r.stderr);
  const days = JSON.parse(r.stdout);
  assert.strictEqual(days.length, 20);
  assert.strictEqual(days[0], '2026-05-04');
  assert.ok(!days.includes('2026-05-01'));
});

test('usage errors exit 2, library errors exit 1', () => {
  assert.strictEqual(run('teleport').status, 2);
  assert.strictEqual(run('quote').status, 2);
  assert.strictEqual(run('quote', path.join(EX, 'quote.json'), '--colour', 'red').status, 2);
  const r = run('invoice', path.join(EX, 'records.json'), '--customer', 'NOBODY', '--month', '2026-09');
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /^error UNKNOWN_CUSTOMER: /);
});

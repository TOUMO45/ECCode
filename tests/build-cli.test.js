'use strict';
// eccode build check|gate: the code checks behind /eccode:build.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const CLI = path.join(__dirname, '..', 'bin', 'eccode.js');
const run = (cwd, ...args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: '' } });

function project() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'build-cli-')));
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.mkdirSync(path.join(root, '.eccode', 'plan'), { recursive: true });
  fs.writeFileSync(path.join(root, '.eccode', 'plan', 'spec.md'), '# Spec\n## Goal\nA calculator.\n## Acceptance criteria\n- AC1: add returns the sum\n- AC2: sub returns the difference\n## Non-goals\n- a UI\n## Assumptions\n- finite numbers\n');
  return root;
}

test('build check: passes a good file, names what a bad one lacks, exit code 2 when it fails', () => {
  const root = project();
  assert.strictEqual(run(root, 'build', 'check', 'spec').status, 0);
  fs.writeFileSync(path.join(root, '.eccode', 'plan', 'design.md'), '# Design\n## Stack\nNode\n## How it runs\nnode\n## Data model\nnone\n## Routes and pages\n- add (AC1)\n## Files\n- calc.js\n');
  const d = run(root, 'build', 'check', 'design');
  assert.strictEqual(d.status, 2);
  assert.match(d.stdout, /not served .*AC2/);
  fs.writeFileSync(path.join(root, '.eccode', 'plan', 'plan.json'), JSON.stringify({ slices: [{ id: 'S1', title: 'calc', criteria: ['AC1', 'AC2'] }] }));
  assert.strictEqual(run(root, 'build', 'check', 'plan').status, 0);
});

test('build gate: takes in the tester\'s tests for the slice, runs every slice\'s kept tests, exit 2 on a failure', () => {
  const root = project();
  fs.writeFileSync(path.join(root, 'calc.js'), 'exports.add = (a, b) => a - b;\n');
  fs.mkdirSync(path.join(root, '.eccode-qa'));
  fs.writeFileSync(path.join(root, '.eccode-qa', 'add.test.js'), "const test = require('node:test'); const assert = require('node:assert'); test('AC1 add returns the sum', () => assert.strictEqual(require('../calc').add(2, 3), 5));\n");
  const g = run(root, 'build', 'gate', '--slice', 'S1');
  assert.strictEqual(g.status, 2, g.stdout + g.stderr);
  assert.match(g.stdout, /Took in 1 test file/);
  assert.match(g.stdout, /S1: AC1 add returns the sum/);
  assert.ok(!fs.existsSync(path.join(root, '.eccode-qa')));
  fs.writeFileSync(path.join(root, 'calc.js'), 'exports.add = (a, b) => a + b;\n');
  const again = run(root, 'build', 'gate', '--slice', 'S1');
  assert.strictEqual(again.status, 0, again.stdout);
  assert.match(again.stdout, /All kept acceptance tests pass/);
});

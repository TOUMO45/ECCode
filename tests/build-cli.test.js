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

// The weak-model path (/eccode:weak-build): senior defaults, acceptance checks written from the plan, their final run.
function weakProject() {
  const root = project();
  const plan = path.join(root, '.eccode', 'plan');
  fs.writeFileSync(path.join(plan, 'design.md'), '# Design\n## Stack\nNode, no framework\n## How it runs\nPORT=3000 node server.js\n## Data model\nnone\n## Routes and pages\n- / : inputs #a and #b, a button #go and the result #sum (AC1, AC2)\n## Files\n- server.js\n');
  fs.writeFileSync(path.join(plan, 'plan.json'), JSON.stringify({ slices: [{ id: 'S1', title: 'calc page', criteria: ['AC1', 'AC2'] }] }));
  fs.mkdirSync(path.join(root, '.eccode', 'planned'));
  return root;
}
const goodCheck = {
  start: 'node server.js',
  flows: [{ name: 'adds two numbers', criteria: ['AC1'], steps: [{ goto: '/' }, { fill: '#a', value: '2' }, { fill: '#b', value: '3' }, { click: '#go' }, { expectText: '#sum', equals: '5' }] }],
  skip: { AC2: 'the page has no subtract button yet' },
};
const writeCheck = (root, body) => fs.writeFileSync(path.join(root, '.eccode', 'planned', 'S1.json'), typeof body === 'string' ? body : JSON.stringify(body));

test('build defaults: prints the senior defaults, with the state-following rule', () => {
  const r = run(os.tmpdir(), 'build', 'defaults');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /senior engineer's defaults/);
  assert.match(r.stdout, /follows the data's current state/);
  assert.match(run(os.tmpdir(), 'build', 'check-format').stdout, /"expectText"/);
});

test('build check checks: refuses a missing, broken, uncovering or inventing check; passes a good one', () => {
  const root = weakProject();
  let r = run(root, 'build', 'check', 'checks');
  assert.strictEqual(r.status, 2);
  assert.match(r.stdout, /S1: there is no \.eccode\/planned\/S1\.json/);
  writeCheck(root, '{ not json');
  assert.match(run(root, 'build', 'check', 'checks').stdout, /S1: not valid JSON/);
  writeCheck(root, { ...goodCheck, skip: {} });
  r = run(root, 'build', 'check', 'checks');
  assert.strictEqual(r.status, 2);
  assert.match(r.stdout, /AC2 in no flow's "criteria"/);
  const invent = JSON.parse(JSON.stringify(goodCheck));
  invent.flows[0].steps[4] = { expectText: '#result-total', equals: '5' };
  writeCheck(root, invent);
  assert.match(run(root, 'build', 'check', 'checks').stdout, /neither in the code nor in spec\.md or design\.md: .*result-total/);
  writeCheck(root, goodCheck);
  r = run(root, 'build', 'check', 'checks');
  assert.strictEqual(r.status, 0, r.stdout);
  assert.match(r.stdout, /checks passes its checks/);
});

let browser = true;
try { require('playwright'); } catch { browser = false; }
test('build final-check: starts the app for each planned check, exit 2 on a failing flow, 0 once the app is fixed', { skip: !browser && 'playwright is not installed' }, (t) => {
  const root = weakProject();
  writeCheck(root, goodCheck);
  const server = (op) => `require('http').createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end('<input id=a><input id=b><button id=go onclick="sum.textContent = Number(a.value) ${op} Number(b.value)">go</button><span id=sum></span>'); }).listen(process.env.PORT);\n`;
  fs.writeFileSync(path.join(root, 'server.js'), server('-'));
  let r = run(root, 'build', 'final-check');
  if (r.status === 3) { t.skip('no browser can start here'); return; }
  assert.strictEqual(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /S1: 0\/1 flows/);
  assert.match(r.stdout, /FAIL "adds two numbers"/);
  fs.writeFileSync(path.join(root, 'server.js'), server('+'));
  r = run(root, 'build', 'final-check');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /1 of 1 flows pass/);
  const saved = JSON.parse(fs.readFileSync(path.join(root, '.eccode', 'plan', 'final-check.json'), 'utf8'));
  assert.strictEqual(saved.passed, 1);
});

test('build final-check: with no planned checks it says how to write them, exit 2', () => {
  const r = run(project(), 'build', 'final-check');
  assert.strictEqual(r.status, 2);
  assert.match(r.stdout, /No acceptance checks/);
});

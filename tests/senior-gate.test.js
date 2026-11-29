'use strict';
// The senior done check as a Claude Code Stop hook (lib/senior-gate.js), with
// the tester's and the referee's files written by the test in their place.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const gate = require('../lib/senior-gate');

const HOOK = path.join(__dirname, '..', 'scripts', 'hooks', 'senior-gate.js');

function project({ enabled = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'senior-gate-')));
  const g = (...a) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: root });
  g('init', '-q');
  fs.writeFileSync(path.join(root, 'calc.js'), 'exports.add = (a, b) => a - b;\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'start');
  if (enabled) {
    fs.mkdirSync(path.join(root, '.eccode', 'senior'), { recursive: true });
    fs.writeFileSync(path.join(root, '.eccode', 'senior', 'enabled'), '');
  }
  const transcript = path.join(root, '..', `${path.basename(root)}-transcript.jsonl`);
  fs.writeFileSync(transcript, [
    { type: 'user', message: { role: 'user', content: 'Make add return the sum of its two arguments.' } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'On it.' }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] } },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n');
  return { root, transcript };
}

const TESTER_TESTS = "const test = require('node:test'); const assert = require('node:assert'); const calc = require('../calc');\n" +
  "test('add returns the sum', () => assert.strictEqual(calc.add(2, 3), 5));\n" +
  "test('calc has a version', () => assert.strictEqual(typeof calc.version, 'string'));\n";

function testerWrites(root) {
  fs.mkdirSync(path.join(root, '.eccode-qa'), { recursive: true });
  fs.writeFileSync(path.join(root, '.eccode-qa', 'calc.test.js'), TESTER_TESTS);
}

test('silent unless the project turned it on', () => {
  const { root, transcript } = project({ enabled: false });
  fs.writeFileSync(path.join(root, 'calc.js'), 'exports.add = (a, b) => a + b;\n');
  assert.strictEqual(gate.decide({ root, transcriptPath: transcript, env: {} }).block, false);
});

test('the request is the last thing the user typed, not a tool result', () => {
  const { transcript } = project();
  assert.strictEqual(gate.lastUserRequest(transcript), 'Make add return the sum of its two arguments.');
});

test('a stop with no change made is allowed (nothing was built)', () => {
  const { root, transcript } = project();
  assert.deepStrictEqual(gate.decide({ root, transcriptPath: transcript, env: {} }), { block: false, skipped: 'no changes' });
});

test('the whole loop: tester first, then triage, a test problem skipped, a defect fixed, then the stop is allowed', () => {
  const { root, transcript } = project();
  const id = gate.taskId('Make add return the sum of its two arguments.');
  // The builder claims to be done without fixing anything.
  fs.writeFileSync(path.join(root, 'README.md'), 'calc\n');
  let d = gate.decide({ root, transcriptPath: transcript, env: {} });
  assert.strictEqual(d.block, true);
  assert.match(d.reason, /senior-tester/);
  assert.match(fs.readFileSync(path.join(root, '.eccode', 'senior', 'spec.md'), 'utf8'), new RegExp(`## ${id}\\n\\nMake add return the sum`));

  // The tester writes its tests; the next stop takes them in and runs them: two fail, untriaged.
  testerWrites(root);
  d = gate.decide({ root, transcriptPath: transcript, env: {} });
  assert.strictEqual(d.block, true);
  assert.match(d.reason, /senior-referee/);
  assert.match(d.reason, new RegExp(`${id}: add returns the sum`));
  assert.match(d.reason, new RegExp(`${id}: calc has a version`));
  assert.ok(!fs.existsSync(path.join(root, '.eccode-qa')), 'the tests left the working tree');
  assert.ok(fs.existsSync(path.join(root, '.eccode', 'senior', 'qa', id, 'calc.test.js')));

  // The referee: one defect, one test problem.
  fs.mkdirSync(path.join(root, '.eccode-qa'));
  fs.writeFileSync(path.join(root, '.eccode-qa', 'verdicts.json'), JSON.stringify([
    { test: `${id}: add returns the sum`, verdict: 'DEFECT', reason: 'add subtracts' },
    { test: `${id}: calc has a version`, verdict: 'TEST', reason: 'the task says nothing about a version' },
  ]));
  d = gate.decide({ root, transcriptPath: transcript, env: {} });
  assert.strictEqual(d.block, true);
  assert.match(d.reason, /product defects/);
  assert.match(d.reason, /add returns the sum \(add subtracts\)/);
  assert.doesNotMatch(d.reason, /calc has a version/, 'the test problem is skipped from now on');

  // The builder fixes the defect: the stop is allowed.
  fs.writeFileSync(path.join(root, 'calc.js'), 'exports.add = (a, b) => a + b;\n');
  d = gate.decide({ root, transcriptPath: transcript, env: {} });
  assert.deepStrictEqual({ block: d.block, passed: d.passed }, { block: false, passed: true });
});

test('after the allowed refusals the stop is allowed and reported unresolved; a later task re-runs the earlier task\'s tests', () => {
  const { root, transcript } = project();
  fs.writeFileSync(path.join(root, 'README.md'), 'calc\n');
  for (let i = 0; i < gate.MAX_BLOCKS; i++) {
    if (i === 1) testerWrites(root);
    assert.strictEqual(gate.decide({ root, transcriptPath: transcript, env: {} }).block, true, `round ${i + 1}`);
  }
  assert.deepStrictEqual(gate.decide({ root, transcriptPath: transcript, env: {} }), { block: false, unresolved: true });

  // A new request: the earlier task's kept tests run again (regression), and still fail.
  fs.appendFileSync(transcript, JSON.stringify({ type: 'user', message: { role: 'user', content: 'Add a multiply function.' } }) + '\n');
  fs.mkdirSync(path.join(root, '.eccode-qa'));
  fs.writeFileSync(path.join(root, '.eccode-qa', 'mul.test.js'), "const test = require('node:test'); test('multiply exists', () => {});\n");
  const d = gate.decide({ root, transcriptPath: transcript, env: {} });
  assert.strictEqual(d.block, true);
  assert.match(d.reason, /add returns the sum/, 'the first task\'s test runs at the second task\'s stop');
});

test('the hook script: a blocking decision on stdout as Claude Code reads it; a broken input never traps the session', () => {
  const { root, transcript } = project();
  fs.writeFileSync(path.join(root, 'README.md'), 'calc\n');
  const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ cwd: root, transcript_path: transcript, hook_event_name: 'Stop' }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  assert.strictEqual(r.status, 0);
  const out = JSON.parse(r.stdout);
  assert.strictEqual(out.decision, 'block');
  assert.match(out.reason, /senior-tester/);
  const bad = spawnSync(process.execPath, [HOOK], { input: 'not json', encoding: 'utf8' });
  assert.strictEqual(bad.status, 0);
  assert.strictEqual(bad.stdout, '');
});

test('A53: kept tests run without a shell: a backtick in a test file name or a skipped name runs nothing', () => {
  const { root } = project();
  const qa = path.join(root, '.eccode', 'senior', 'qa', 'T1');
  fs.mkdirSync(qa, { recursive: true });
  const name = 'bad `touch PWNED` $(touch PWNED2).test.js';
  fs.writeFileSync(path.join(qa, name), "const test = require('node:test'); test('a `touch PWNED3` name', () => {}); test('ok', () => {});\n");
  fs.writeFileSync(path.join(qa, 'skip.json'), JSON.stringify(['a `touch PWNED3` name']));
  const r = gate.runChecks(root, 'T2');
  for (const f of ['PWNED', 'PWNED2', 'PWNED3']) assert.ok(!fs.existsSync(path.join(root, f)), f);
  assert.deepStrictEqual(r.failing, []);
  assert.deepStrictEqual(r.quarantined, []);
});

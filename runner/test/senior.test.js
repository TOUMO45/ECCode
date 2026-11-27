'use strict';
// SENIOR's done gate with a scripted model: no network, no cost.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { runTask } = require('../lib/loop');
const tools = require('../lib/tools');
const senior = require('../lib/senior');
const fake = require('../lib/adapters/fake');
const sandbox = require('../lib/sandbox');

const HARNESS = path.resolve(__dirname, '..', 'bin', 'harness.js');

function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'senior-')));
  spawnSync('git', ['init', '-q'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'calc.js'), 'exports.add = (a, b) => a - b;\n');
  return dir;
}

// The tester's test: written from the task ("add returns the sum"), not from the code.
const QA_TEST = "const test = require('node:test'); const assert = require('node:assert'); const { add } = require('../calc'); test('add returns the sum', () => assert.strictEqual(add(2, 3), 5));\n";

function gateFor(dir, adapter, log = () => {}) {
  const shell = new tools.Shell({ root: dir, isolate: false });
  const qaShell = new tools.Shell({ root: dir, isolate: false });
  return senior.makeGate({
    root: dir,
    itemId: 'demo-c1',
    spec: senior.recordSpec(dir, 'demo-c1', 'Make add return the sum of its two arguments.'),
    shell,
    log,
    runQa: ({ system, task }) => runTask({ adapter, system, task, execute: tools.executor({ root: dir, shell: qaShell }), fuse: { maxCalls: 20, maxMs: 60000 }, maxAutoReplies: 1 }),
  });
}

test('a DONE the independent tester refutes goes back to the builder, and the fixed work is accepted', async () => {
  const dir = repo();
  const adapter = fake.create({
    script: [
      // Builder: claims DONE without fixing anything.
      fake.say('DONE: add works.'),
      // Tester (fresh conversation): writes a test from the task, runs it, reports.
      fake.bash(`mkdir -p .eccode-qa && cat > .eccode-qa/add.test.js <<'EOF'\n${QA_TEST}EOF`),
      fake.say('DONE. Failing: add returns the sum.'),
      // Builder, told about the failure: fixes and says DONE again.
      fake.edit({ command: 'str_replace', path: 'calc.js', old_str: 'a - b', new_str: 'a + b' }),
      fake.say('DONE: add returns a + b.'),
    ],
  });
  const events = [];
  const r = await runTask({ adapter, system: senior.SYSTEM(dir), task: 'Make add return the sum of its two arguments.', execute: tools.executor({ root: dir, shell: new tools.Shell({ root: dir, isolate: false }) }), fuse: { maxCalls: 20, maxMs: 60000 }, onDone: gateFor(dir, adapter, (e) => events.push(e)), log: (e) => events.push(e) });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.gate.resolved, true);
  assert.strictEqual(r.gate.rounds, 1, 'one refusal, then accepted');
  assert.strictEqual(r.gate.qaTests, 1);
  // The builder was told what failed, in its own conversation.
  const told = adapter.requests[3].messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
  assert.match(told, /Not done yet/);
  assert.match(told, /add returns the sum/);
  // The tester saw the task, not the builder's conversation.
  assert.strictEqual(adapter.requests[1].messages.length, 1);
  assert.match(adapter.requests[1].messages[0].content, /Make add return the sum/);
  assert.match(adapter.requests[1].system, /independent QA engineer/);
  // The tests left the working tree and are kept for later items.
  assert.ok(!fs.existsSync(path.join(dir, '.eccode-qa')));
  assert.deepStrictEqual(senior.qaFiles(dir), ['.git/eccode/qa/demo-c1/add.test.js']);
  // The tester's usage counts in the run's tokens.
  assert.ok(r.tokens >= 5 * 15);
  assert.deepStrictEqual(events.filter((e) => e.type === 'gate').map((e) => e.failures.length), [1, 0]);
});

test('after the allowed refusals DONE is accepted and the gate is reported unresolved', async () => {
  const dir = repo();
  const adapter = fake.create({
    script: [
      fake.say('DONE'),
      fake.bash(`mkdir -p .eccode-qa && cat > .eccode-qa/add.test.js <<'EOF'\n${QA_TEST}EOF`),
      fake.say('DONE'),
      fake.say('DONE'),
      fake.say('DONE'),
    ],
  });
  const r = await runTask({ adapter, system: senior.SYSTEM(dir), task: 't', execute: tools.executor({ root: dir, shell: new tools.Shell({ root: dir, isolate: false }) }), fuse: { maxCalls: 20, maxMs: 60000 }, onDone: gateFor(dir, adapter) });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.gate.resolved, false);
  assert.strictEqual(r.gate.rounds, 2);
  assert.deepStrictEqual(r.gate.qaFailed, ['demo-c1: add returns the sum']);
});

test('an earlier item\'s acceptance tests run again at a later item\'s gate (regression)', async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'calc.js'), 'exports.add = (a, b) => a + b;\n');
  fs.mkdirSync(path.join(dir, '.git', 'eccode', 'qa', 'demo-c0'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.git', 'eccode', 'qa', 'demo-c0', 'add.test.js'), QA_TEST);
  const adapter = fake.create({
    script: [
      // The new item breaks add while doing something else.
      fake.edit({ command: 'str_replace', path: 'calc.js', old_str: 'a + b', new_str: 'a * b' }),
      fake.say('DONE'),
      fake.say('DONE. I wrote no tests.'),
      fake.say('DONE. Still none.'), // asked once more
      fake.edit({ command: 'str_replace', path: 'calc.js', old_str: 'a * b', new_str: 'a + b' }),
      fake.say('DONE'),
    ],
  });
  const r = await runTask({ adapter, system: senior.SYSTEM(dir), task: 't', execute: tools.executor({ root: dir, shell: new tools.Shell({ root: dir, isolate: false }) }), fuse: { maxCalls: 20, maxMs: 60000 }, onDone: gateFor(dir, adapter) });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.gate.resolved, true);
  assert.strictEqual(r.gate.rounds, 1);
  assert.match(fs.readFileSync(path.join(dir, 'calc.js'), 'utf8'), /a \+ b/);
});

test('the specification grows by one section per item, never twice for the same item', () => {
  const dir = repo();
  senior.recordSpec(dir, 'x-c1', 'first');
  senior.recordSpec(dir, 'x-c1', 'first');
  const spec = senior.recordSpec(dir, 'x-c2', 'second');
  assert.strictEqual((spec.match(/## Task x-c1/g) || []).length, 1);
  assert.match(spec, /## Task x-c1\n\nfirst\n\n## Task x-c2\n\nsecond/);
});

test('the harness runs SENIOR end to end: gate in the result line, tester in the transcript', { skip: !sandbox.bwrapWorks() }, () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'PROMPT.md'), 'Make add return the sum of its two arguments.');
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'item: demo-c1'], { cwd: dir });
  const script = path.join(dir, '..', `${path.basename(dir)}-script.json`);
  fs.writeFileSync(script, JSON.stringify([
    fake.say('DONE'),
    fake.bash(`mkdir -p .eccode-qa && cat > .eccode-qa/add.test.js <<'EOF'\n${QA_TEST}EOF`),
    fake.say('DONE'),
    fake.say('END'), // the referee: every test is valid
    fake.say('DEFECT: demo-c1: add returns the sum -- add subtracts\nEND'), // the triage of the failing test
    fake.edit({ command: 'str_replace', path: 'calc.js', old_str: 'a - b', new_str: 'a + b' }),
    fake.say('DONE'),
  ]));
  const tx = fs.mkdtempSync(path.join(os.tmpdir(), 'senior-tx-'));
  const r = spawnSync(process.execPath, [HARNESS, '--fake', script, '--config', 'senior', '--transcript-dir', tx], { cwd: dir, encoding: 'utf8', timeout: 120000 });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const line = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.strictEqual(line.harness.config, 'senior');
  assert.strictEqual(line.harness.gate.resolved, true);
  assert.strictEqual(line.harness.gate.rounds, 1);
  const types = new Set(fs.readFileSync(line.harness.transcript, 'utf8').trim().split('\n').map((l) => JSON.parse(l).type));
  for (const t of ['qa_start', 'qa_tool', 'qa_end', 'referee_response', 'triage', 'gate', 'gate_reply']) assert.ok(types.has(t), t);
});

test('the referee skips a tester test that asserts what the task does not state; a valid failing test still blocks DONE', async () => {
  const dir = repo();
  // Two tests: one from the task (add sums), one pinning a detail the task never states.
  const tests = "const test = require('node:test'); const assert = require('node:assert'); const calc = require('../calc');\n" +
    "test('add returns the sum', () => assert.strictEqual(calc.add(2, 3), 5));\n" +
    "test('calc exports a version string', () => assert.strictEqual(typeof calc.version, 'string'));\n";
  const adapter = fake.create({
    script: [
      fake.say('DONE'),
      fake.bash(`mkdir -p .eccode-qa && cat > .eccode-qa/calc.test.js <<'EOF'\n${tests}EOF`),
      fake.say('DONE'),
      // The builder fixes the real defect only.
      fake.edit({ command: 'str_replace', path: 'calc.js', old_str: 'a - b', new_str: 'a + b' }),
      fake.say('DONE'),
    ],
  });
  const judged = [];
  const shell = new tools.Shell({ root: dir, isolate: false });
  const qaShell = new tools.Shell({ root: dir, isolate: false });
  const gate = senior.makeGate({
    root: dir, itemId: 'demo-c1', spec: senior.recordSpec(dir, 'demo-c1', 'Make add return the sum of its two arguments.'), shell,
    runQa: ({ system, task }) => runTask({ adapter, system, task, execute: tools.executor({ root: dir, shell: qaShell }), fuse: { maxCalls: 20, maxMs: 60000 }, maxAutoReplies: 1 }),
    judge: async ({ system, prompt }) => {
      if (system === senior.TRIAGE_SYSTEM) return { text: 'DEFECT: demo-c1: add returns the sum -- add subtracts\nEND' };
      judged.push({ system, prompt });
      return { text: 'INVALID: calc exports a version string -- the task says nothing about a version\nEND', usage: { input_tokens: 100, output_tokens: 20 } };
    },
  });
  const r = await runTask({ adapter, system: senior.SYSTEM(dir), task: 'Make add return the sum of its two arguments.', execute: tools.executor({ root: dir, shell: new tools.Shell({ root: dir, isolate: false }) }), fuse: { maxCalls: 20, maxMs: 60000 }, onDone: gate });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.gate.resolved, true, 'the skipped test does not block');
  assert.strictEqual(r.gate.rounds, 1, 'the valid failing test did block once');
  assert.deepStrictEqual(r.gate.refereeSkipped, ['calc exports a version string']);
  assert.strictEqual(judged.length, 1);
  assert.match(judged[0].prompt, /Make add return the sum/);
  assert.match(judged[0].prompt, /calc exports a version string/);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, '.git', 'eccode', 'qa', 'demo-c1', 'skip.json'), 'utf8')), ['calc exports a version string']);
  assert.ok(r.tokens >= 120, 'the referee\'s tokens count');
});

test('referee names are read as the tests name them, whether quoted or given as the test() call', () => {
  assert.deepStrictEqual(senior.invalidTests([
    'INVALID: test(\'Successful registration redirects to home page with "Hello {username}!"\') -- not stated',
    'INVALID: it("a b") -- y',
    'INVALID: "quoted name" -- z',
    'INVALID: plain name -- w',
    'END',
  ].join('\n')), ['Successful registration redirects to home page with "Hello {username}!"', 'a b', 'quoted name', 'plain name']);
});

test('an earlier item\'s test file where nothing passes is set aside, reported and not blocking; the shared launcher is today\'s', async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'calc.js'), 'exports.add = (a, b) => a + b;\n');
  const kept = path.join(dir, '.git', 'eccode', 'qa');
  // An earlier item whose own test setup is broken beyond the launcher: three tests, none can pass.
  fs.mkdirSync(path.join(kept, 'demo-c0'), { recursive: true });
  fs.writeFileSync(path.join(kept, 'demo-c0', 'old.test.js'), "const test = require('node:test'); const fixture = () => require('./fixtures-that-no-longer-exist'); for (const n of [1, 2, 3]) test('old ' + n, () => fixture());\n");
  // Another earlier item, healthy, that uses the shared launcher: today's launcher replaces its copy.
  fs.mkdirSync(path.join(kept, 'demo-c1'), { recursive: true });
  fs.writeFileSync(path.join(kept, 'demo-c1', 'add.test.js'), "const test = require('node:test'); const assert = require('node:assert'); const { start } = require('./app'); test('add sums', () => { start(); assert.strictEqual(require('../calc').add(2, 3), 5); });\n");
  fs.writeFileSync(path.join(kept, 'demo-c1', 'app.js'), "exports.start = () => { throw new Error('stale launcher'); };\n");
  fs.mkdirSync(path.join(kept, '_shared'), { recursive: true });
  fs.writeFileSync(path.join(kept, '_shared', 'app.js'), 'exports.start = () => {};\n');
  const adapter = fake.create({ script: [fake.say('DONE'), fake.say('DONE. I wrote no tests.')] });
  const shell = new tools.Shell({ root: dir, isolate: false });
  const gate = senior.makeGate({
    root: dir, itemId: 'demo-c2', spec: senior.recordSpec(dir, 'demo-c2', 't'), shell,
    runQa: ({ system, task }) => runTask({ adapter, system, task, execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 5, maxMs: 60000 }, maxAutoReplies: 1 }),
  });
  const r = await runTask({ adapter, system: senior.SYSTEM(dir), task: 't', execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 5, maxMs: 60000 }, onDone: gate });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.gate.resolved, true, 'the broken file did not block');
  assert.strictEqual(r.gate.rounds, 0);
  assert.deepStrictEqual(r.gate.quarantined, ['demo-c0'], 'demo-c0 is set aside; demo-c1 (with today\'s launcher) passed');
  assert.deepStrictEqual(senior.qaFiles(dir), ['.git/eccode/qa/demo-c0/old.test.js', '.git/eccode/qa/demo-c1/add.test.js'], 'the launcher directory holds no tests');
});

test('the first tester on existing code also characterizes it; the referee leaves those tests alone', async () => {
  const dir = repo();
  for (const f of ['a.js', 'b.js', 'c.js', 'd.js', 'e.js']) fs.writeFileSync(path.join(dir, f), '// existing\n');
  spawnSync('git', ['add', '-A'], { cwd: dir });
  assert.ok(senior.hasExistingCode(dir));
  assert.match(senior.QA_TASK('spec', true), /existing\.test\.js/);
  assert.doesNotMatch(senior.QA_TASK('spec', false), /existing\.test\.js/);
  const adapter = fake.create({
    script: [
      fake.say('DONE'),
      fake.bash("mkdir -p .eccode-qa && printf \"const test=require('node:test');test('home shows Welcome',()=>{});\\n\" > .eccode-qa/existing.test.js && printf \"const test=require('node:test');test('new thing',()=>{});\\n\" > .eccode-qa/new.test.js"),
      fake.say('DONE'),
    ],
  });
  const tasks = [];
  const judged = [];
  const shell = new tools.Shell({ root: dir, isolate: false });
  const gate = senior.makeGate({
    root: dir, itemId: 'demo-c6', spec: senior.recordSpec(dir, 'demo-c6', 'Add a thing.'), shell,
    runQa: ({ system, task }) => { tasks.push(task); return runTask({ adapter, system, task, execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 5, maxMs: 60000 }, maxAutoReplies: 1 }); },
    judge: async ({ prompt }) => { judged.push(prompt); return { text: 'END' }; },
  });
  const r = await runTask({ adapter, system: senior.SYSTEM(dir), task: 'Add a thing.', execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 5, maxMs: 60000 }, onDone: gate });
  assert.strictEqual(r.stop, 'done');
  assert.match(tasks[0], /existed before the first task/);
  assert.match(judged[0], /new\.test\.js/);
  assert.doesNotMatch(judged[0], /existing\.test\.js/, 'characterization tests are not judged against the task');
  assert.deepStrictEqual(senior.qaFiles(dir), ['.git/eccode/qa/demo-c6/existing.test.js', '.git/eccode/qa/demo-c6/new.test.js']);
});

test('triage: a failing tester test that is a test problem is skipped and does not block; a real defect still does', async () => {
  const dir = repo();
  // One test from the task (add sums: the product is wrong), one broken in its own setup.
  const tests = "const test = require('node:test'); const assert = require('node:assert'); const calc = require('../calc');\n" +
    "test('add returns the sum', () => assert.strictEqual(calc.add(2, 3), 5));\n" +
    "test('add is exported', () => { require('../no-such-helper'); });\n";
  const adapter = fake.create({
    script: [
      fake.say('DONE'),
      fake.bash(`mkdir -p .eccode-qa && cat > .eccode-qa/calc.test.js <<'EOF'\n${tests}EOF`),
      fake.say('DONE'),
      fake.edit({ command: 'str_replace', path: 'calc.js', old_str: 'a - b', new_str: 'a + b' }),
      fake.say('DONE'),
    ],
  });
  const calls = [];
  const shell = new tools.Shell({ root: dir, isolate: false });
  const gate = senior.makeGate({
    root: dir, itemId: 'demo-c1', spec: senior.recordSpec(dir, 'demo-c1', 'Make add return the sum of its two arguments.'), shell,
    runQa: ({ system, task }) => runTask({ adapter, system, task, execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 20, maxMs: 60000 }, maxAutoReplies: 1 }),
    judge: async ({ system, prompt }) => {
      calls.push(system === senior.TRIAGE_SYSTEM ? 'triage' : 'referee');
      if (system !== senior.TRIAGE_SYSTEM) return { text: 'END' };
      assert.match(prompt, /calc\.test\.js/);
      return { text: 'DEFECT: demo-c1: add returns the sum -- add subtracts\nTEST: demo-c1: add is exported -- requires a file that does not exist\nEND', usage: { input_tokens: 50, output_tokens: 10 } };
    },
  });
  const r = await runTask({ adapter, system: senior.SYSTEM(dir), task: 'Make add return the sum of its two arguments.', execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 20, maxMs: 60000 }, onDone: gate });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.gate.resolved, true);
  assert.strictEqual(r.gate.rounds, 1, 'the real defect blocked once');
  assert.deepStrictEqual(r.gate.triagedAsTestProblems, ['demo-c1: add is exported']);
  assert.deepStrictEqual(calls, ['referee', 'triage'], 'no triage once nothing fails');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, '.git', 'eccode', 'qa', 'demo-c1', 'skip.json'), 'utf8')), ['add is exported']);
  // The builder was told about the defect only.
  const told = adapter.requests[3].messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
  assert.match(told, /add returns the sum/);
  assert.doesNotMatch(told, /Failing:[^#]*add is exported/);
});

test('a tester that wrote no test is asked once more, plainly; its second attempt is kept', async () => {
  const dir = repo();
  const adapter = fake.create({
    script: [
      fake.say('DONE'),
      fake.bash('ls'), // the tester explores and writes nothing
      fake.say('DONE'),
      fake.bash(`mkdir -p .eccode-qa && cat > .eccode-qa/new.test.js <<'EOF'\n${QA_TEST}EOF`), // asked again: writes
      fake.say('DONE'),
      fake.edit({ command: 'str_replace', path: 'calc.js', old_str: 'a - b', new_str: 'a + b' }),
      fake.say('DONE'),
    ],
  });
  const tasks = [];
  const shell = new tools.Shell({ root: dir, isolate: false });
  const gate = senior.makeGate({
    root: dir, itemId: 'demo-c1', spec: senior.recordSpec(dir, 'demo-c1', 'Make add return the sum of its two arguments.'), shell,
    runQa: ({ system, task }) => { tasks.push(task); return runTask({ adapter, system, task, execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 20, maxMs: 60000 }, maxAutoReplies: 1 }); },
  });
  const r = await runTask({ adapter, system: senior.SYSTEM(dir), task: 'Make add return the sum of its two arguments.', execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 20, maxMs: 60000 }, onDone: gate });
  assert.strictEqual(tasks.length, 2);
  assert.match(tasks[1], /wrote no test file/);
  assert.strictEqual(r.gate.qaRetried, true);
  assert.strictEqual(r.gate.rounds, 1, 'the second attempt\'s test caught the defect');
  assert.strictEqual(r.gate.resolved, true);
});

test('a tester test file that does not parse is not run, is reported and does not block; the builder is not sent after it (A38)', async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'calc.js'), 'exports.add = (a, b) => a + b;\n');
  const kept = path.join(dir, '.git', 'eccode', 'qa');
  // The tester was cut off in the middle of an edit: an orphaned "} finally {".
  fs.mkdirSync(path.join(kept, 'demo-c0'), { recursive: true });
  fs.writeFileSync(path.join(kept, 'demo-c0', 'new.test.js'), "const test = require('node:test');\ntest('a', async () => {\n  const x = 1;\n  } finally { x; }\n});\n");
  // A healthy file of another item still runs and passes.
  fs.mkdirSync(path.join(kept, 'demo-c1'), { recursive: true });
  fs.writeFileSync(path.join(kept, 'demo-c1', 'add.test.js'), "const test = require('node:test'); const assert = require('node:assert'); test('add sums', () => { assert.strictEqual(require('../calc').add(2, 3), 5); });\n");
  const adapter = fake.create({ script: [fake.say('DONE'), fake.say('DONE. I wrote no tests.')] });
  const shell = new tools.Shell({ root: dir, isolate: false });
  let judged = 0;
  const gate = senior.makeGate({
    root: dir, itemId: 'demo-c2', spec: senior.recordSpec(dir, 'demo-c2', 't'), shell,
    judge: async () => { judged += 1; return { text: 'END.' }; },
    runQa: ({ system, task }) => runTask({ adapter, system, task, execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 5, maxMs: 60000 }, maxAutoReplies: 1 }),
  });
  const r = await runTask({ adapter, system: senior.SYSTEM(dir), task: 't', execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 5, maxMs: 60000 }, onDone: gate });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.gate.resolved, true, 'the unparsable file did not block');
  assert.strictEqual(r.gate.rounds, 0, 'no fix round was spent on it');
  assert.deepStrictEqual(r.gate.unparsable, ['demo-c0/new.test.js']);
  assert.deepStrictEqual(r.gate.quarantined, ['demo-c0']);
  assert.strictEqual(judged, 0, 'no triage call was needed');
});

test('a later tester is told what is already known: the launcher\'s text, the earlier test files, that playwright works (A39)', async () => {
  const k = senior.qaKnown({ launcher: 'exports.startApp = async () => ({ url, stop });\n', earlier: ['S1/home.test.js'], playwright: true });
  assert.match(k, /^What is already known/);
  assert.match(k, /Do not read it again[\s\S]*exports\.startApp = async/);
  assert.match(k, /S1\/home\.test\.js\. Do not write or run them again/);
  assert.match(k, /playwright and its browser are installed and were checked just now/);
  assert.strictEqual(senior.qaKnown({}), '');
  assert.match(senior.QA_TASK('spec', false, k), /spec\n\nWhat is already known/);
  // In a gate: the second item's tester gets the first one's launcher and test file names in its task.
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'calc.js'), 'exports.add = (a, b) => a + b;\n');
  const kept = path.join(dir, '.git', 'eccode', 'qa');
  fs.mkdirSync(path.join(kept, 'demo-c1'), { recursive: true });
  fs.writeFileSync(path.join(kept, 'demo-c1', 'add.test.js'), "const test = require('node:test'); const assert = require('node:assert'); test('add sums', () => { assert.strictEqual(require('../calc').add(2, 3), 5); });\n");
  fs.mkdirSync(path.join(kept, '_shared'), { recursive: true });
  fs.writeFileSync(path.join(kept, '_shared', 'app.js'), 'exports.startApp = async () => ({ url: "LAUNCHER-TEXT", stop() {} });\n');
  const adapter = fake.create({ script: [fake.say('DONE'), fake.say('DONE. I wrote no tests.')] });
  const shell = new tools.Shell({ root: dir, isolate: false });
  shell.playwrightWorks = false; // not looked for in this test
  const seen = [];
  const gate = senior.makeGate({
    root: dir, itemId: 'demo-c2', spec: senior.recordSpec(dir, 'demo-c2', 't'), shell,
    runQa: ({ system, task }) => { seen.push(task); return runTask({ adapter, system, task, execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 5, maxMs: 60000 }, maxAutoReplies: 1 }); },
  });
  await runTask({ adapter, system: senior.SYSTEM(dir), task: 't', execute: tools.executor({ root: dir, shell }), fuse: { maxCalls: 5, maxMs: 60000 }, onDone: gate });
  assert.match(seen[0], /LAUNCHER-TEXT/);
  assert.match(seen[0], /demo-c1\/add\.test\.js/);
  assert.doesNotMatch(seen[0], /playwright and its browser are installed/);
});

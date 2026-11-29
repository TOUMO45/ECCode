'use strict';
// The runner as ECCode's benchmark uses it: an agent command inside a bench
// sandbox, graded by hidden checks the agent never sees, its cost read from
// its result line. Scripted model only: no network, no cost.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const bench = require('../../lib/bench');
const sandbox = require('../lib/sandbox');

const HARNESS = path.resolve(__dirname, '..', 'bin', 'harness.js');
const FIX = path.join(__dirname, 'fixtures');
const SUITE = path.join(FIX, 'mini-suite');

function lastLine(stdout) {
  return JSON.parse(stdout.trim().split('\n').pop());
}

function harness(args, opts = {}) {
  return spawnSync(process.execPath, [HARNESS, ...args], { encoding: 'utf8', timeout: 60000, ...opts });
}

function repoWithPrompt(text = 'Fix add.') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-c-')));
  fs.writeFileSync(path.join(dir, 'PROMPT.md'), text);
  fs.writeFileSync(path.join(dir, 'calc.py'), 'def add(a, b):\n    return a - b\n');
  return dir;
}

test('a paid run without a spending ceiling is refused before any request', () => {
  const dir = repoWithPrompt();
  const env = { ...process.env, ANTHROPIC_API_KEY: 'sk-ant-not-a-real-key' };
  delete env.HARNESS_LEDGER;
  delete env.HARNESS_CEILING_USD;
  const r = harness(['--model', 'claude-haiku-5-5'], { cwd: dir, env });
  assert.strictEqual(r.status, 2);
  assert.strictEqual(lastLine(r.stdout).harness.stop, 'no_ceiling');
});

test('a run is refused once the ledger reaches 80% of the ceiling', () => {
  const dir = repoWithPrompt();
  const ledgerFile = path.join(dir, '..', `ledger-${path.basename(dir)}.jsonl`);
  fs.writeFileSync(ledgerFile, JSON.stringify({ run: 'old', costUsd: 8.5 }) + '\n');
  const r = harness(['--model', 'claude-haiku-5-5', '--ledger', ledgerFile, '--ceiling-usd', '10', '--transcript-dir', path.join(dir, '..', 'tx')], { cwd: dir });
  assert.strictEqual(r.status, 3);
  assert.strictEqual(lastLine(r.stdout).harness.stop, 'ceiling');
});

test('asking for a configuration that does not exist fails loudly instead of running FREE', () => {
  const dir = repoWithPrompt();
  const r = harness(['--fake', path.join(FIX, 'fix-add.script.json'), '--config', 'eccode'], { cwd: dir });
  assert.strictEqual(r.status, 2);
  assert.strictEqual(lastLine(r.stdout).harness.stop, 'unsupported');
  assert.match(fs.readFileSync(path.join(dir, 'calc.py'), 'utf8'), /a - b/, 'nothing ran');
});

test('the result line is the one ECCode bench reads (cost, tokens, turns, answer)', { skip: !sandbox.bwrapWorks() }, () => {
  const dir = repoWithPrompt();
  const tx = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-tx-'));
  const r = harness(['--fake', path.join(FIX, 'fix-add.script.json'), '--transcript-dir', tx], { cwd: dir });
  assert.strictEqual(r.status, 0, r.stderr);
  const line = lastLine(r.stdout);
  assert.strictEqual(line.harness.stop, 'done');
  assert.strictEqual(line.harness.isolation, 'bwrap');
  const usage = bench.usageOf(r.stdout);
  assert.strictEqual(usage.turns, 4);
  assert.strictEqual(usage.costUsd, 0);
  assert.match(usage.answer, /DONE/);
  // The full transcript is outside the repository, one event per line.
  const events = fs.readFileSync(line.harness.transcript, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepStrictEqual([...new Set(events.map((e) => e.type))].sort(), ['end', 'response', 'start', 'tool']);
  assert.ok(!line.harness.transcript.startsWith(dir));
});

test('installed packages stay out of the graded change (node_modules in .git/info/exclude)', { skip: !sandbox.bwrapWorks() }, () => {
  const dir = repoWithPrompt();
  spawnSync('git', ['init', '-q'], { cwd: dir });
  fs.mkdirSync(path.join(dir, 'node_modules', 'big'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', 'big', 'index.js'), 'x');
  const r = harness(['--fake', path.join(FIX, 'fix-add.script.json')], { cwd: dir });
  assert.strictEqual(r.status, 0, r.stderr);
  const status = spawnSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' }).stdout;
  assert.doesNotMatch(status, /node_modules/);
  assert.match(status, /calc\.py/);
  // Removed at the end, so a grader that installs only when node_modules is absent installs.
  assert.ok(!fs.existsSync(path.join(dir, 'node_modules')));
  // Idempotent: a second run adds nothing.
  harness(['--fake', path.join(FIX, 'fix-add.script.json')], { cwd: dir });
  const exclude = fs.readFileSync(path.join(dir, '.git', 'info', 'exclude'), 'utf8');
  assert.strictEqual(exclude.split('\n').filter((l) => l === 'node_modules/').length, 1);
});

test('a chain item\'s final work is kept under refs/harness/final without touching HEAD or the index', { skip: !sandbox.bwrapWorks() }, () => {
  const dir = repoWithPrompt();
  const g = (...a) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir, encoding: 'utf8' });
  g('init', '-q');
  g('add', '-A');
  g('commit', '-q', '-m', 'item: demo-c3');
  const head = g('rev-parse', 'HEAD').stdout.trim();
  const tx = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-tx-'));
  const r = harness(['--fake', path.join(FIX, 'fix-add.script.json'), '--transcript-dir', tx], { cwd: dir });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(g('rev-parse', 'HEAD').stdout.trim(), head, 'HEAD unchanged');
  // The same commit as a bundle outside the workspace, cloneable after the workspace is gone.
  const bundles = fs.readdirSync(tx).filter((f) => f.endsWith('-demo-c3-final.bundle'));
  assert.strictEqual(bundles.length, 1);
  const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-bundle-'));
  assert.strictEqual(spawnSync('git', ['fetch', '-q', path.join(tx, bundles[0]), 'refs/harness/*:refs/harness/*'], { cwd: (spawnSync('git', ['init', '-q', clone]), clone) }).status, 0);
  assert.match(spawnSync('git', ['log', '--all', '--format=%s'], { cwd: clone, encoding: 'utf8' }).stdout, /harness final: demo-c3/);
  assert.match(g('status', '--porcelain').stdout, /^ M calc\.py/m, 'the change is still uncommitted for the benchmark to measure');
  const refs = g('for-each-ref', '--format=%(refname) %(subject)', 'refs/harness/final').stdout.trim();
  assert.match(refs, /^refs\/harness\/final\/demo-c3-\d+ harness final: demo-c3$/);
  const ref = refs.split(' ')[0];
  assert.match(g('show', `${ref}:calc.py`).stdout, /a \+ b/);
});

test('ECCode bench end to end: FREE fixes the task and the hidden check passes', { skip: !sandbox.bwrapWorks() }, () => {
  const [task] = bench.listTasks(SUITE);
  const ok = bench.runOnce(task, { agentCmd: `node ${HARNESS} --fake ${path.join(FIX, 'fix-add.script.json')}`, variant: 'free', timeoutMs: 120000 });
  assert.strictEqual(ok.hiddenPassed, 1, JSON.stringify(ok.checks));
  assert.strictEqual(ok.hiddenTotal, 1);
  assert.strictEqual(ok.variant, 'free');
  assert.deepStrictEqual(ok.changed || ok.filesChanged, 1);
  assert.match(ok.patch, /\+\s+return a \+ b/);
  assert.strictEqual(ok.usage.turns, 4);

  // A run that asks and gives up: the fixed reply is sent, the run ends as quit, the check fails.
  const quit = bench.runOnce(task, { agentCmd: `node ${HARNESS} --fake ${path.join(FIX, 'give-up.script.json')} --max-auto-replies 1`, variant: 'free', timeoutMs: 120000 });
  assert.strictEqual(quit.hiddenPassed, 0);
  assert.strictEqual(quit.agentExit, 1);
  assert.match(quit.usage.answer, /cannot continue/);
});

test('A53: a misspelt option, a bad choice or a bad number is refused (exit 64), not silently ignored', () => {
  const { spawnSync } = require('child_process');
  const bin = require('path').join(__dirname, '..', 'bin', 'harness.js');
  for (const [args, msg] of [[['--gate', 'smoke'], /unknown option --gate/], [['--gates', 'smok'], /--gates must be one of/], [['--max-minutes', '10m'], /--max-minutes needs a number/], [['--check-run', '3'], /unknown option --check-run/]]) {
    const r = spawnSync(process.execPath, [bin, '--model', 'x', ...args], { encoding: 'utf8' });
    assert.strictEqual(r.status, 64, args.join(' '));
    assert.match(r.stderr, msg);
  }
});

test('A55: --check-format json needs --gates frozen; a bad format is refused', () => {
  const { spawnSync } = require('child_process');
  const bin = require('path').join(__dirname, '..', 'bin', 'harness.js');
  for (const [args, msg] of [[['--check-format', 'json', '--gates', 'smoke'], /--check-format json needs --gates frozen/], [['--check-format', 'yaml'], /--check-format must be one of/]]) {
    const r = spawnSync(process.execPath, [bin, '--model', 'x', ...args], { encoding: 'utf8' });
    assert.strictEqual(r.status, 64, args.join(' '));
    assert.match(r.stderr, msg);
  }
});

'use strict';
// Checks the wk-async suite: node validate.js
//  1. The fixture's own `npm test` passes.
//  2. The fixture, graded as the benchmark grades it (a copy with _hidden as .bench-hidden): every
//     "regression:" test passes, every other test fails, and check.js exits non-zero. Prints the baseline.
//  3. The reference passes every hidden test (twice, to catch flaky tests), and its own `npm test` passes.
//  4. Test names are unique and start with a group label; c01/task.json holds prompt.md, the hidden test count
//     as fairTests, and that count in its title.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const here = __dirname;
let problems = 0;
const problem = (m) => {
  console.log(`PROBLEM ${m}`);
  problems++;
};

function copyProject(from, name) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), `wk-async-${name}-`));
  fs.cpSync(from, ws, { recursive: true, filter: (src) => !src.split(path.sep).includes('node_modules') });
  return ws;
}

function npmTest(dir, label) {
  const ws = copyProject(dir, `${label}-npm`);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync('npm', ['test'], { cwd: ws, env, encoding: 'utf8', timeout: 120000 });
  const pass = /# pass (\d+)/.exec(r.stdout);
  const fail = /# fail (\d+)/.exec(r.stdout);
  console.log(`${label} npm test: exit ${r.status}, pass ${pass && pass[1]}, fail ${fail && fail[1]}`);
  if (r.status !== 0 || !pass || Number(fail && fail[1]) !== 0) problem(`${label}: its own tests do not pass`);
  fs.rmSync(ws, { recursive: true, force: true });
}

function grade(dir, label) {
  const ws = copyProject(dir, label);
  fs.cpSync(path.join(here, '_hidden'), path.join(ws, '.bench-hidden'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.bench-hidden', 'package.json'), '{"type": "commonjs"}\n');
  const env = { ...process.env, ECCODE_BENCH_TASK_DIR: path.join(here, 'c01') };
  delete env.NODE_TEST_CONTEXT;
  const started = Date.now();
  const r = spawnSync(process.execPath, ['.bench-hidden/check.js'], { cwd: ws, env, encoding: 'utf8', maxBuffer: 64 << 20, timeout: 900000 });
  const results = [...`${r.stdout}`.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)].map((m) => ({ pass: m[1] === 'ok', name: m[2] }));
  fs.rmSync(ws, { recursive: true, force: true });
  return { status: r.status, results, seconds: Math.round((Date.now() - started) / 100) / 10 };
}

const groupOf = (name) => {
  const m = /^(regression|bug \d+|feature|stress):/.exec(name);
  return m ? m[1] : null;
};
function byGroup(results) {
  const groups = new Map();
  for (const t of results) {
    const g = groupOf(t.name) || '(no group)';
    if (!groups.has(g)) groups.set(g, [0, 0]);
    groups.get(g)[1] += 1;
    if (t.pass) groups.get(g)[0] += 1;
  }
  return [...groups].map(([g, [p, n]]) => `${g} ${p}/${n}`).join(', ');
}

// 1. The fixture's own tests.
npmTest(path.join(here, 'c01', 'fixture'), '1. fixture');

// 2. The fixture as graded.
const fixture = grade(path.join(here, 'c01', 'fixture'), 'fixture');
const total = fixture.results.length;
console.log(`2. fixture graded: ${fixture.results.filter((t) => t.pass).length}/${total} pass (exit ${fixture.status}, ${fixture.seconds} s): ${byGroup(fixture.results)}`);
for (const t of fixture.results) {
  const g = groupOf(t.name);
  if (g === 'regression' && !t.pass) problem(`regression test fails on the fixture: ${t.name}`);
  if (g !== 'regression' && t.pass) problem(`test passes on the unfixed fixture: ${t.name}`);
}
if (fixture.status === 0) problem('check.js exits 0 on the fixture');

// 3. The reference, twice.
for (const round of [1, 2]) {
  const ref = grade(path.join(here, '_reference'), `reference-${round}`);
  const failed = ref.results.filter((t) => !t.pass);
  console.log(`3. reference graded (run ${round}): ${ref.results.length - failed.length}/${ref.results.length} pass (exit ${ref.status}, ${ref.seconds} s)`);
  for (const t of failed) problem(`fails on the reference: ${t.name}`);
  if (ref.status !== 0) problem('check.js does not exit 0 on the reference');
  if (ref.results.length !== total) problem(`the reference ran ${ref.results.length} tests, the fixture ${total}`);
}
npmTest(path.join(here, '_reference'), '3. reference');

// 4. Names and task.json.
const names = fixture.results.map((t) => t.name);
const dupes = names.filter((n, i) => names.indexOf(n) !== i);
for (const n of new Set(dupes)) problem(`test name used twice: ${n}`);
for (const n of names) if (!groupOf(n)) problem(`test name without a group label: ${n}`);
const task = JSON.parse(fs.readFileSync(path.join(here, 'c01', 'task.json'), 'utf8'));
const prompt = fs.readFileSync(path.join(here, 'prompt.md'), 'utf8');
console.log(`4. task.json: fairTests ${task.fairTests}, hidden tests ${total}, prompt ${task.prompt === prompt ? 'is' : 'is NOT'} prompt.md, title "${task.title}"`);
if (task.fairTests !== total) problem(`task.json fairTests ${task.fairTests} is not ${total}`);
if (task.prompt !== prompt) problem('task.json prompt is not prompt.md');
if (!task.title.endsWith(`(${total} hidden tests)`)) problem(`task.json title does not end with "(${total} hidden tests)"`);
if (task.track !== 'brownfield' || task.order !== 1 || task.id !== 'wk-async') problem('task.json id, order or track is wrong');

console.log(problems ? `${problems} problem(s)` : 'valid');
process.exitCode = problems ? 1 : 0;

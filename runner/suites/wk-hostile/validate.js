'use strict';
// Checks the wk-hostile suite: node validate.js
//  1. The fixture (SPEC.md and .gitignore, no formula.js), graded as the benchmark grades it, fails every
//     hidden test: the baseline is 0.
//  2. _reference, graded the same way, passes every hidden test.
//  3. c01/task.json holds prompt.md as its prompt, and fairTests is the number of hidden tests. Test names are
//     unique and start with a group label.
//  4. _selftest/hasty (a quick implementation that follows SPEC.md's ordinary rules but not its limits) is
//     graded for information: it shows which hostile groups a hasty build loses.
// Grading copies the project into a temp directory with _hidden as .bench-hidden (plus a package.json that
// keeps the hidden files CommonJS) and runs `node .bench-hidden/check.js` there, as runner/scripts/regrade.js does.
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

function grade(projectDir) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wk-hostile-'));
  fs.cpSync(projectDir, ws, { recursive: true });
  fs.cpSync(path.join(here, '_hidden'), path.join(ws, '.bench-hidden'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.bench-hidden', 'package.json'), '{"type": "commonjs"}\n');
  const env = { ...process.env, ECCODE_BENCH_TASK_DIR: path.join(here, 'c01') };
  delete env.NODE_TEST_CONTEXT;
  const started = Date.now();
  const r = spawnSync(process.execPath, ['.bench-hidden/check.js'], { cwd: ws, env, encoding: 'utf8', maxBuffer: 64 << 20, timeout: 900000 });
  const seconds = (Date.now() - started) / 1000;
  fs.rmSync(ws, { recursive: true, force: true });
  const results = [...`${r.stdout}`.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)].map((m) => ({ pass: m[1] === 'ok', name: m[2].replace(/\\#/g, '#') }));
  return { status: r.status, results, seconds };
}

const groupOf = (name) => name.split(':')[0];
const ORDINARY = new Set(['syntax', 'ops', 'refs', 'fn', 'let', 'names']);

function byGroup(results) {
  const groups = new Map();
  for (const t of results) {
    const g = groups.get(groupOf(t.name)) || [0, 0];
    g[1]++;
    if (t.pass) g[0]++;
    groups.set(groupOf(t.name), g);
  }
  return [...groups].map(([g, [p, n]]) => `${g} ${p}/${n}`).join(', ');
}

function summary(label, g) {
  const pass = g.results.filter((t) => t.pass).length;
  const ord = g.results.filter((t) => ORDINARY.has(groupOf(t.name)));
  const host = g.results.filter((t) => !ORDINARY.has(groupOf(t.name)));
  console.log(`${label}: ${pass}/${g.results.length} pass (exit ${g.status}, ${g.seconds.toFixed(1)} s); ordinary ${ord.filter((t) => t.pass).length}/${ord.length}, hostile ${host.filter((t) => t.pass).length}/${host.length}`);
  console.log(`   by group: ${byGroup(g.results)}`);
  return pass;
}

// 1. The fixture.
const fixture = path.join(here, 'c01', 'fixture');
const fixtureFiles = fs.readdirSync(fixture).sort();
if (fixtureFiles.join(',') !== '.gitignore,SPEC.md') problem(`the fixture holds ${fixtureFiles.join(', ')}, not just .gitignore and SPEC.md`);
if (!/^node_modules\/$/m.test(fs.readFileSync(path.join(fixture, '.gitignore'), 'utf8'))) problem('the fixture .gitignore does not ignore node_modules/');
const base = grade(fixture);
const total = base.results.length;
if (summary('1. fixture graded (baseline)', base) !== 0) problem('some hidden test passes on the empty fixture');
if (base.status === 0) problem('check.js exits 0 on the fixture');

// 2. The reference.
const ref = grade(path.join(here, '_reference'));
if (summary('2. _reference graded', ref) !== total || ref.status !== 0) problem('the reference does not pass every hidden test');
for (const t of ref.results) if (!t.pass) problem(`the reference fails: ${t.name}`);
if (ref.results.length !== total) problem(`the reference ran ${ref.results.length} tests, the fixture ${total}`);
for (const f of ['SPEC.md', '.gitignore']) {
  if (fs.readFileSync(path.join(here, '_reference', f), 'utf8') !== fs.readFileSync(path.join(fixture, f), 'utf8')) problem(`_reference/${f} differs from the fixture's`);
}

// 3. task.json, prompt.md and the test names.
const task = JSON.parse(fs.readFileSync(path.join(here, 'c01', 'task.json'), 'utf8'));
const prompt = fs.readFileSync(path.join(here, 'prompt.md'), 'utf8');
console.log(`3. task.json: fairTests ${task.fairTests}, hidden tests ${total}, prompt ${task.prompt === prompt ? 'is' : 'is NOT'} prompt.md, title "${task.title}"`);
if (task.fairTests !== total) problem(`task.json fairTests ${task.fairTests} is not ${total}`);
if (task.prompt !== prompt) problem('task.json prompt is not prompt.md');
if (!task.title.endsWith(`(${total} hidden tests)`)) problem('task.json title does not end with the test count');
const names = ref.results.map((t) => t.name);
const dupes = names.filter((n, i) => names.indexOf(n) !== i);
if (dupes.length) problem(`duplicate test names: ${dupes.join(' | ')}`);
for (const n of names) if (!/^[a-z]+: /.test(n)) problem(`test name without a group label: ${n}`);

// 4. A hasty implementation, for information.
const hastyDir = path.join(here, '_selftest', 'hasty');
if (fs.existsSync(hastyDir)) {
  const hasty = grade(hastyDir);
  summary('4. _selftest/hasty graded (information only)', hasty);
  if (hasty.results.length !== total) problem(`the hasty build ran ${hasty.results.length} tests, not ${total}`);
}

console.log(problems ? `${problems} problem(s)` : 'valid');
process.exitCode = problems ? 1 : 0;

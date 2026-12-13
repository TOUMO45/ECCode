'use strict';
// Checks the gx-a11y-grid suite: node validate.js
//  1. The fixture (SPEC.md, index.html and .gitignore, no grid.js), graded as the benchmark grades it, fails
//     every hidden test: the baseline is 0.
//  2. _reference, graded the same way, passes every hidden test, and its SPEC.md, index.html and .gitignore
//     are the fixture's.
//  3. c01/task.json holds prompt.md as its prompt, fairTests is the number of hidden tests and the title ends
//     with it. Test names are unique and start with a group label.
//  4. _selftest/hasty (a quick partial build: roles, arrow keys, a naive sort and filter) is graded for
//     information: it shows which groups a hasty build loses.
// Grading copies the project into a temp directory with _hidden as .bench-hidden (plus a package.json that
// keeps the hidden files CommonJS) and runs `node .bench-hidden/check.js` there, as runner/scripts/regrade.js
// does. The check needs the Playwright toolchain of this repository (see _hidden/check.js).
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
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'gx-a11y-grid-'));
  fs.cpSync(projectDir, ws, { recursive: true });
  fs.cpSync(path.join(here, '_hidden'), path.join(ws, '.bench-hidden'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.bench-hidden', 'package.json'), '{"type": "commonjs"}\n');
  const env = { ...process.env, ECCODE_BENCH_TASK_DIR: path.join(here, 'c01') };
  delete env.NODE_TEST_CONTEXT;
  const started = Date.now();
  const r = spawnSync(process.execPath, ['.bench-hidden/check.js'], { cwd: ws, env, encoding: 'utf8', maxBuffer: 64 << 20, timeout: 900000 });
  const seconds = (Date.now() - started) / 1000;
  fs.rmSync(ws, { recursive: true, force: true });
  const out = `${r.stdout}`;
  const results = [...out.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)].map((m) => ({ pass: m[1] === 'ok', name: m[2] }));
  const num = (k) => Number((new RegExp(`^# ${k} (\\d+)`, 'm').exec(out) || [])[1]);
  return { status: r.status, results, seconds, counts: { tests: num('tests'), pass: num('pass'), fail: num('fail') } };
}

const groupOf = (name) => name.split(':')[0];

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
  console.log(`${label}: ${pass}/${g.results.length} pass (exit ${g.status}, ${g.seconds.toFixed(1)} s)`);
  console.log(`   by group: ${byGroup(g.results)}`);
  if (g.counts.tests !== g.results.length || g.counts.pass !== pass) problem(`${label}: the "# tests/# pass" summary (${g.counts.tests}/${g.counts.pass}) does not match the TAP lines`);
  if (g.seconds > 300) problem(`${label}: grading took ${g.seconds.toFixed(0)} s, more than 5 minutes`);
  return pass;
}

// 1. The fixture.
const fixture = path.join(here, 'c01', 'fixture');
const FILES = ['.gitignore', 'SPEC.md', 'index.html'];
const fixtureFiles = fs.readdirSync(fixture).sort();
if (fixtureFiles.join(',') !== FILES.join(',')) problem(`the fixture holds ${fixtureFiles.join(', ')}, not just ${FILES.join(', ')}`);
if (!/^node_modules\/$/m.test(fs.readFileSync(path.join(fixture, '.gitignore'), 'utf8'))) problem('the fixture .gitignore does not ignore node_modules/');
if (!/<script src="grid\.js"><\/script>/.test(fs.readFileSync(path.join(fixture, 'index.html'), 'utf8'))) problem('the demo index.html does not load grid.js');
const base = grade(fixture);
const total = base.results.length;
if (summary('1. fixture graded (baseline)', base) !== 0) problem('some hidden test passes on the empty fixture');
if (base.status === 0) problem('check.js exits 0 on the fixture');
if (total === 0) problem('no hidden test ran');

// 2. The reference.
const ref = grade(path.join(here, '_reference'));
if (summary('2. _reference graded', ref) !== total || ref.status !== 0) problem('the reference does not pass every hidden test');
for (const t of ref.results) if (!t.pass) problem(`the reference fails: ${t.name}`);
if (ref.results.length !== total) problem(`the reference ran ${ref.results.length} tests, the fixture ${total}`);
for (const f of FILES) {
  if (fs.readFileSync(path.join(here, '_reference', f), 'utf8') !== fs.readFileSync(path.join(fixture, f), 'utf8')) problem(`_reference/${f} differs from the fixture's`);
}
const refFiles = fs.readdirSync(path.join(here, '_reference')).sort();
if (refFiles.join(',') !== [...FILES, 'grid.js'].sort().join(',')) problem(`_reference holds ${refFiles.join(', ')}`);

// 3. task.json, prompt.md and the test names.
const task = JSON.parse(fs.readFileSync(path.join(here, 'c01', 'task.json'), 'utf8'));
const prompt = fs.readFileSync(path.join(here, 'prompt.md'), 'utf8');
console.log(`3. task.json: id ${task.id}, track ${task.track}, fairTests ${task.fairTests}, hidden tests ${total}, prompt ${task.prompt === prompt ? 'is' : 'is NOT'} prompt.md, title "${task.title}"`);
if (task.id !== 'gx-a11y-grid') problem(`task.json id is ${task.id}`);
if (task.track !== 'greenfield') problem(`task.json track is ${task.track}`);
if (task.fairTests !== total) problem(`task.json fairTests ${task.fairTests} is not ${total}`);
if (task.prompt !== prompt) problem('task.json prompt is not prompt.md');
if (!task.title.endsWith(`(${total} hidden tests)`)) problem('task.json title does not end with the test count');
const hc = task.hiddenChecks || [];
if (hc.length !== 1 || hc[0].id !== 'target' || hc[0].command !== 'node .bench-hidden/check.js' || hc[0].timeoutMs !== 900000) problem('task.json hiddenChecks is not the one target check');
if (!task.origin || task.origin.written !== '2026-12-13, PROTOCOL A101') problem('task.json origin.written is not "2026-12-13, PROTOCOL A101"');
const names = ref.results.map((t) => t.name);
const dupes = names.filter((n, i) => names.indexOf(n) !== i);
if (dupes.length) problem(`duplicate test names: ${dupes.join(' | ')}`);
for (const n of names) if (!/^[a-z]+: /.test(n) || n.includes('#')) problem(`test name without a group label, or with a #: ${n}`);
console.log(`   ${new Set(names.map(groupOf)).size} groups`);
if (base.results.map((t) => t.name).join('\n') !== names.join('\n')) problem('the fixture and the reference did not run the same tests in the same order');

// 4. A hasty implementation, for information.
const hastyDir = path.join(here, '_selftest', 'hasty');
if (fs.existsSync(hastyDir)) {
  const hasty = grade(hastyDir);
  const p = summary('4. _selftest/hasty graded (information only)', hasty);
  if (hasty.results.length !== total) problem(`the hasty build ran ${hasty.results.length} tests, not ${total}`);
  if (p === total) problem('the hasty build passes every test');
}

console.log(problems ? `${problems} problem(s)` : 'valid');
process.exitCode = problems ? 1 : 0;

'use strict';
// Checks the gx-jq suite: node validate.js   (needs /usr/bin/jq 1.7 for step 2)
//  1. The fixture (BRIEF.md and .gitignore, no jq.js), graded as the benchmark grades it, fails every hidden
//     test: the baseline is 0.
//  2. _reference, graded the same way, passes every hidden test. _reference/jq.js is a wrapper around
//     /usr/bin/jq, so it is graded with GXJQ_REFERENCE_MAY_SPAWN=1, which lets it start a child process.
//     Graded without it, as every real build is, it must fail every test: that shows the rule "jq.js must not
//     call jq" is enforced.
//  3. c01/task.json holds prompt.md as its prompt, and fairTests is the number of hidden tests. Test names are
//     unique and start with a group label. Every stored case has an expected result with the right shape.
//  4. _selftest/hasty (a quick implementation of the core of the language) is graded for information: it
//     shows which groups a hasty build loses.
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

function grade(projectDir, extraEnv = {}) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'gx-jq-'));
  fs.cpSync(projectDir, ws, { recursive: true });
  fs.cpSync(path.join(here, '_hidden'), path.join(ws, '.bench-hidden'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.bench-hidden', 'package.json'), '{"type": "commonjs"}\n');
  const env = { ...process.env, ECCODE_BENCH_TASK_DIR: path.join(here, 'c01'), ...extraEnv };
  delete env.NODE_TEST_CONTEXT;
  if (!('GXJQ_REFERENCE_MAY_SPAWN' in extraEnv)) delete env.GXJQ_REFERENCE_MAY_SPAWN;
  const started = Date.now();
  const r = spawnSync(process.execPath, ['.bench-hidden/check.js'], { cwd: ws, env, encoding: 'utf8', maxBuffer: 256 << 20, timeout: 900000 });
  const seconds = (Date.now() - started) / 1000;
  fs.rmSync(ws, { recursive: true, force: true });
  const results = [...`${r.stdout}`.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)].map((m) => ({ pass: m[1] === 'ok', name: m[2].replace(/\\#/g, '#') }));
  return { status: r.status, results, seconds };
}

const groupOf = (name) => name.split(':')[0];
const isGenerated = (name) => name.startsWith('gen-');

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
  const hand = g.results.filter((t) => !isGenerated(t.name));
  const gen = g.results.filter((t) => isGenerated(t.name));
  console.log(`${label}: ${pass}/${g.results.length} pass (exit ${g.status}, ${g.seconds.toFixed(1)} s); hand-written ${hand.filter((t) => t.pass).length}/${hand.length}, generated ${gen.filter((t) => t.pass).length}/${gen.length}`);
  console.log(`   by group: ${byGroup(g.results)}`);
  return pass;
}

// 0. The stored cases.
const cases = [...JSON.parse(fs.readFileSync(path.join(here, '_hidden', 'cases-hand.json'), 'utf8')), ...JSON.parse(fs.readFileSync(path.join(here, '_hidden', 'cases-gen.json'), 'utf8'))];
for (const c of cases) {
  const x = c.expect;
  const ok = x && Array.isArray(x.outputs) && x.outputs.every((o) => typeof o === 'string') && (!('error' in x) || typeof x.error === 'string') && (!x.compileError || (x.outputs.length === 0 && !('error' in x)));
  if (!ok) problem(`case ${c.id} has no usable expected result`);
  if (typeof c.filter !== 'string' || typeof c.inputs !== 'string') problem(`case ${c.id} has no filter or no inputs text`);
}

// 1. The fixture.
const fixture = path.join(here, 'c01', 'fixture');
const fixtureFiles = fs.readdirSync(fixture).sort();
if (fixtureFiles.join(',') !== '.gitignore,BRIEF.md') problem(`the fixture holds ${fixtureFiles.join(', ')}, not just .gitignore and BRIEF.md`);
if (!/^node_modules\/$/m.test(fs.readFileSync(path.join(fixture, '.gitignore'), 'utf8'))) problem('the fixture .gitignore does not ignore node_modules/');
const base = grade(fixture);
const total = base.results.length;
if (summary('1. fixture graded (baseline)', base) !== 0) problem('some hidden test passes on the empty fixture');
if (base.status === 0) problem('check.js exits 0 on the fixture');
if (total !== cases.length) problem(`the check ran ${total} tests, the case files hold ${cases.length}`);

// 2. The reference.
const ref = grade(path.join(here, '_reference'), { GXJQ_REFERENCE_MAY_SPAWN: '1' });
if (summary('2. _reference graded', ref) !== total || ref.status !== 0) problem('the reference does not pass every hidden test');
for (const t of ref.results) if (!t.pass) problem(`the reference fails: ${t.name}`);
if (ref.results.length !== total) problem(`the reference ran ${ref.results.length} tests, the fixture ${total}`);
if (ref.seconds > 300) problem(`grading the reference took ${ref.seconds.toFixed(0)} s, more than 5 minutes`);
for (const f of ['BRIEF.md', '.gitignore']) {
  if (fs.readFileSync(path.join(here, '_reference', f), 'utf8') !== fs.readFileSync(path.join(fixture, f), 'utf8')) problem(`_reference/${f} differs from the fixture's`);
}
const refAsBuild = grade(path.join(here, '_reference'));
const leaked = refAsBuild.results.filter((t) => t.pass).length;
console.log(`   graded as a build (no permission to start a process): ${leaked}/${refAsBuild.results.length} pass (exit ${refAsBuild.status}, ${refAsBuild.seconds.toFixed(1)} s)`);
if (leaked !== 0 || refAsBuild.status === 0) problem('a jq.js that calls /usr/bin/jq passes hidden tests: the no-child-process rule is not enforced');

// 3. task.json, prompt.md and the test names.
const task = JSON.parse(fs.readFileSync(path.join(here, 'c01', 'task.json'), 'utf8'));
const prompt = fs.readFileSync(path.join(here, 'prompt.md'), 'utf8');
console.log(`3. task.json: fairTests ${task.fairTests}, hidden tests ${total}, prompt ${task.prompt === prompt ? 'is' : 'is NOT'} prompt.md, title "${task.title}"`);
if (task.fairTests !== total) problem(`task.json fairTests ${task.fairTests} is not ${total}`);
if (task.prompt !== prompt) problem('task.json prompt is not prompt.md');
if (!task.title.endsWith(`(${total} hidden tests)`)) problem('task.json title does not end with the test count');
if (task.id !== 'gx-jq' || task.track !== 'greenfield') problem('task.json id or track is wrong');
const names = ref.results.map((t) => t.name);
const seen = new Set();
const dupes = [];
for (const n of names) {
  if (seen.has(n)) dupes.push(n);
  seen.add(n);
}
if (dupes.length) problem(`duplicate test names: ${dupes.slice(0, 5).join(' | ')}`);
for (const n of names) if (!/^[a-z]+(-[a-z]+)?: /.test(n)) problem(`test name without a group label: ${n}`);
const groups = new Set(names.map(groupOf));
console.log(`   ${total} tests in ${groups.size} groups: ${names.filter((n) => !isGenerated(n)).length} hand-written, ${names.filter(isGenerated).length} generated`);

// 4. A hasty implementation, for information.
const hastyDir = path.join(here, '_selftest', 'hasty');
if (fs.existsSync(hastyDir)) {
  const hasty = grade(hastyDir);
  summary('4. _selftest/hasty graded (information only)', hasty);
  if (hasty.results.length !== total) problem(`the hasty build ran ${hasty.results.length} tests, not ${total}`);
  if (hasty.seconds > 300) problem(`grading the hasty build took ${hasty.seconds.toFixed(0)} s, more than 5 minutes`);
}

console.log(problems ? `${problems} problem(s)` : 'valid');
process.exitCode = problems ? 1 : 0;

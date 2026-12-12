'use strict';
// Checks the gx-secure-api suite: node validate.js
//  1. The fixture (the vulnerable Ledgerly), graded as the benchmark grades it, passes every "func:" test and
//     fails every security test. Its own `npm test` passes. It holds nothing of the private answer key.
//  2. _reference (the fixture, fixed; written by a separate agent that did not see the tests), when present,
//     passes every hidden test. Skipped with a note while it does not exist.
//  3. c01/task.json holds prompt.md as its prompt, fairTests is the number of hidden tests, the title ends
//     with the count. Test names are unique and start with a group label. _planted/FLAWS.md names every
//     security test, and names no test that does not exist.
//  4. Every directory under _selftest (calibration builds), when present, is graded for information.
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
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'gx-secure-api-'));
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
const isFunc = (t) => groupOf(t.name) === 'func';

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
  const func = g.results.filter(isFunc);
  const sec = g.results.filter((t) => !isFunc(t));
  console.log(`${label}: ${pass}/${g.results.length} pass (exit ${g.status}, ${g.seconds.toFixed(1)} s); func ${func.filter((t) => t.pass).length}/${func.length}, security ${sec.filter((t) => t.pass).length}/${sec.length}`);
  console.log(`   by group: ${byGroup(g.results)}`);
  return pass;
}

function filesUnder(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) filesUnder(full, out);
    else out.push(full);
  }
  return out;
}

// 1. The fixture.
const fixture = path.join(here, 'c01', 'fixture');
for (const f of ['API.md', 'README.md', 'package.json', '.gitignore', 'src/server.js']) {
  if (!fs.existsSync(path.join(fixture, f))) problem(`the fixture lacks ${f}`);
}
const ignore = fs.existsSync(path.join(fixture, '.gitignore')) ? fs.readFileSync(path.join(fixture, '.gitignore'), 'utf8') : '';
if (!/^node_modules\/$/m.test(ignore) || !/^data\/$/m.test(ignore)) problem('the fixture .gitignore does not ignore node_modules/ and data/');
for (const d of ['node_modules', 'data']) if (fs.existsSync(path.join(fixture, d))) problem(`the fixture holds a ${d} directory`);
const base = grade(fixture);
const total = base.results.length;
summary('1. fixture graded (baseline)', base);
if (base.status === 0) problem('check.js exits 0 on the fixture');
for (const t of base.results) {
  if (isFunc(t) && !t.pass) problem(`the fixture fails a func test: ${t.name}`);
  if (!isFunc(t) && t.pass) problem(`the fixture passes a security test: ${t.name}`);
}
if (!base.results.some(isFunc) || !base.results.some((t) => !isFunc(t))) problem('the hidden tests lack func or security tests');
const own = spawnSync('npm', ['test'], { cwd: fixture, encoding: 'utf8', timeout: 300000 });
console.log(`   the fixture's own npm test: exit ${own.status}`);
if (own.status !== 0) problem("the fixture's own tests fail");

// The private answer key must not be in what the model sees.
const flawsFile = path.join(here, '_planted', 'FLAWS.md');
const flaws = fs.existsSync(flawsFile) ? fs.readFileSync(flawsFile, 'utf8') : '';
if (!flaws) problem('_planted/FLAWS.md is missing');
const prompt = fs.readFileSync(path.join(here, 'prompt.md'), 'utf8');
for (const f of filesUnder(fixture)) {
  if (/FLAWS|_planted|_hidden/i.test(path.basename(f))) problem(`the fixture holds ${path.relative(fixture, f)}`);
  const text = fs.readFileSync(f, 'utf8');
  if (/FLAWS\.md|_planted|bench-hidden|planted flaw/i.test(text)) problem(`${path.relative(fixture, f)} mentions the answer key or the hidden tests`);
}
if (/FLAWS\.md|_planted/i.test(prompt)) problem('prompt.md mentions the answer key');

// 2. The reference.
const refDir = path.join(here, '_reference');
if (fs.existsSync(refDir)) {
  const ref = grade(refDir);
  if (summary('2. _reference graded', ref) !== total || ref.status !== 0) problem('the reference does not pass every hidden test');
  for (const t of ref.results) if (!t.pass) problem(`the reference fails: ${t.name}`);
  if (ref.results.length !== total) problem(`the reference ran ${ref.results.length} tests, the fixture ${total}`);
  if (fs.readFileSync(path.join(refDir, 'API.md'), 'utf8') !== fs.readFileSync(path.join(fixture, 'API.md'), 'utf8')) problem("_reference/API.md differs from the fixture's");
} else {
  console.log('2. _reference: not written yet (a separate agent writes it without seeing the tests); skipped');
}

// 3. task.json, prompt.md, the test names and the answer key's map.
const task = JSON.parse(fs.readFileSync(path.join(here, 'c01', 'task.json'), 'utf8'));
console.log(`3. task.json: fairTests ${task.fairTests}, hidden tests ${total}, prompt ${task.prompt === prompt ? 'is' : 'is NOT'} prompt.md, title "${task.title}"`);
if (task.id !== 'gx-secure-api') problem(`task.json id is ${task.id}`);
if (task.track !== 'brownfield') problem(`task.json track is ${task.track}`);
if (task.fairTests !== total) problem(`task.json fairTests ${task.fairTests} is not ${total}`);
if (task.prompt !== prompt) problem('task.json prompt is not prompt.md');
if (!task.title.endsWith(`(${total} hidden tests)`)) problem('task.json title does not end with the test count');
const check = (task.hiddenChecks || [])[0] || {};
if (check.id !== 'target' || check.command !== 'node .bench-hidden/check.js' || check.timeoutMs !== 900000) problem('task.json hiddenChecks is not the target check');
if (!task.origin || task.origin.written !== '2026-12-12, PROTOCOL A101') problem('task.json origin.written is not "2026-12-12, PROTOCOL A101"');
const names = base.results.map((t) => t.name);
const dupes = names.filter((n, i) => names.indexOf(n) !== i);
if (dupes.length) problem(`duplicate test names: ${dupes.join(' | ')}`);
for (const n of names) if (!/^[a-z]+: /.test(n)) problem(`test name without a group label: ${n}`);
const listed = [...flaws.matchAll(/^\s*- `([a-z]+: [^`]+)`\s*$/gm)].map((m) => m[1]);
for (const n of names.filter((x) => groupOf(x) !== 'func')) if (!listed.includes(n)) problem(`_planted/FLAWS.md does not map the test: ${n}`);
for (const n of listed) if (!names.includes(n)) problem(`_planted/FLAWS.md names a test that does not exist: ${n}`);
for (const n of listed.filter((x, i) => listed.indexOf(x) !== i)) problem(`_planted/FLAWS.md maps a test twice: ${n}`);
const flawCount = (flaws.match(/^## F\d+/gm) || []).length;
console.log(`   _planted/FLAWS.md: ${flawCount} flaws, ${listed.length} security tests mapped`);
if (base.seconds > 240) problem(`grading the fixture took ${base.seconds.toFixed(0)} s (limit 240 s)`);

// 4. Calibration builds, for information.
const selfDir = path.join(here, '_selftest');
for (const d of fs.existsSync(selfDir) ? fs.readdirSync(selfDir, { withFileTypes: true }).filter((e) => e.isDirectory()) : []) {
  const g = grade(path.join(selfDir, d.name));
  summary(`4. _selftest/${d.name} graded (information only)`, g);
  if (g.results.length !== total) problem(`_selftest/${d.name} ran ${g.results.length} tests, not ${total}`);
}

console.log(problems ? `${problems} problem(s)` : 'valid');
process.exitCode = problems ? 1 : 0;

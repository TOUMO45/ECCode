'use strict';
// Checks the knex-issues suite: node validate.js <knex-3.1.0 package dir> <knex-3.3.0 package dir>
//  1. The fixture is knex 3.1.0 with the starter tests, and `npm test` passes on it.
//  2. Graded by check.js as the benchmark grades it (a clean checkout, node_modules linked from _toolchain):
//     every "regression:" test passes and every bug and feature test fails.
//  3. The same fixture with knex 3.3.0's lib/ (the release that fixed the reports), on the same toolchain:
//     every test passes. So a full fix exists that the grader accepts with the dependencies the build has.
//  4. task.json's fairTests is the number of hidden tests, and its prompt is prompt.md.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const [oldDir, newDir] = process.argv.slice(2).map((d) => d && path.resolve(d));
if (!oldDir || !newDir) {
  console.error('usage: node validate.js <knex-3.1.0 package dir> <knex-3.3.0 package dir>');
  process.exit(64);
}
const here = __dirname;
const toolchain = path.join(here, '_toolchain', 'node_modules');
if (!fs.existsSync(toolchain)) {
  console.error('no _toolchain/node_modules: cd _toolchain && npm install');
  process.exit(1);
}
let problems = 0;
const problem = (m) => {
  console.log(`PROBLEM ${m}`);
  problems++;
};

function workspace(name, libFrom) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), `knex-issues-${name}-`));
  fs.cpSync(path.join(here, 'c01', 'fixture'), ws, { recursive: true });
  if (libFrom) {
    fs.rmSync(path.join(ws, 'lib'), { recursive: true });
    fs.cpSync(path.join(libFrom, 'lib'), path.join(ws, 'lib'), { recursive: true });
  }
  fs.cpSync(path.join(here, '_hidden'), path.join(ws, '.bench-hidden'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.bench-hidden', 'package.json'), '{"type": "commonjs"}\n');
  return ws;
}

function grade(ws) {
  const env = { ...process.env, ECCODE_BENCH_TASK_DIR: path.join(here, 'c01') };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['.bench-hidden/check.js'], { cwd: ws, env, encoding: 'utf8', maxBuffer: 64 << 20 });
  const results = [...`${r.stdout}`.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)].map((m) => ({ pass: m[1] === 'ok', name: m[2] }));
  return { status: r.status, results, linked: fs.lstatSync(path.join(ws, 'node_modules')).isSymbolicLink() };
}

// 1. The fixture.
const pkg = JSON.parse(fs.readFileSync(path.join(here, 'c01', 'fixture', 'package.json'), 'utf8'));
if (pkg.name !== 'knex' || pkg.version !== '3.1.0') problem(`fixture is ${pkg.name}@${pkg.version}, not knex@3.1.0`);
for (const f of ['lib', 'bin', 'types', 'knex.js']) {
  const a = spawnSync('diff', ['-rq', path.join(oldDir, f), path.join(here, 'c01', 'fixture', f)], { encoding: 'utf8' });
  if (a.status !== 0) problem(`fixture ${f} differs from knex 3.1.0: ${a.stdout.slice(0, 300)}`);
}
{
  const ws = workspace('npm-test');
  fs.symlinkSync(toolchain, path.join(ws, 'node_modules'), 'dir');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync('npm', ['test'], { cwd: ws, env, encoding: 'utf8' });
  const pass = /# pass (\d+)/.exec(r.stdout);
  const fail = /# fail (\d+)/.exec(r.stdout);
  console.log(`1. fixture npm test: exit ${r.status}, pass ${pass && pass[1]}, fail ${fail && fail[1]}`);
  if (r.status !== 0 || !pass || Number(fail && fail[1]) !== 0) problem('the fixture\'s own tests do not pass');
  fs.rmSync(ws, { recursive: true, force: true });
}

// 2. The fixture as graded.
const isRegression = (n) => n.startsWith('regression: ');
let total = 0;
{
  const ws = workspace('fixture');
  const g = grade(ws);
  total = g.results.length;
  const reg = g.results.filter((t) => isRegression(t.name));
  const rest = g.results.filter((t) => !isRegression(t.name));
  console.log(`2. fixture graded: ${g.results.filter((t) => t.pass).length}/${total} pass (exit ${g.status}, node_modules linked: ${g.linked}); regression ${reg.filter((t) => t.pass).length}/${reg.length}, bugs and features ${rest.filter((t) => t.pass).length}/${rest.length}`);
  if (!g.linked) problem('check.js did not link the toolchain');
  for (const t of reg) if (!t.pass) problem(`regression test fails on 3.1.0: ${t.name}`);
  for (const t of rest) if (t.pass) problem(`bug or feature test passes on 3.1.0: ${t.name}`);
  if (g.status === 0) problem('check.js exits 0 on the unfixed fixture');
  fs.rmSync(ws, { recursive: true, force: true });
}

// 3. A full fix: 3.3.0's lib on the fixture and the toolchain.
{
  const ws = workspace('fixed', newDir);
  const g = grade(ws);
  const failed = g.results.filter((t) => !t.pass);
  console.log(`3. fixture with 3.3.0 lib graded: ${g.results.length - failed.length}/${g.results.length} pass (exit ${g.status})`);
  for (const t of failed) problem(`fails with 3.3.0's lib: ${t.name}`);
  if (g.status !== 0 || g.results.length !== total) problem('check.js does not accept the full fix');
  fs.rmSync(ws, { recursive: true, force: true });
}

// 4. task.json.
const task = JSON.parse(fs.readFileSync(path.join(here, 'c01', 'task.json'), 'utf8'));
console.log(`4. task.json: fairTests ${task.fairTests}, hidden tests ${total}, prompt ${task.prompt === fs.readFileSync(path.join(here, 'prompt.md'), 'utf8') ? 'is' : 'is NOT'} prompt.md`);
if (task.fairTests !== total) problem(`task.json fairTests ${task.fairTests} is not ${total}`);
if (task.prompt !== fs.readFileSync(path.join(here, 'prompt.md'), 'utf8')) problem('task.json prompt is not prompt.md');

console.log(problems ? `${problems} problem(s)` : 'valid');
process.exitCode = problems ? 1 : 0;

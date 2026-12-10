'use strict';
// Checks the wk-spec suite: node validate.js [random-scenarios]
//  1. The fixture (SPEC.md, no implementation), graded as the benchmark grades it, fails every hidden test.
//  2. _reference/ (the fixture with index.js) passes every hidden test, and its other files equal the fixture's.
//  3. task.json: its prompt is prompt.md, fairTests is the number of hidden tests, the title says that number;
//     test names are unique and start with a group label.
//  4. Robustness: a project that hangs on one input fails only the test that uses it; one that crashes the
//     process on some inputs fails only those tests; one that prints to stdout still passes.
//  5. Cross-check: every input the hidden tests send, plus random ones, gives the same result from the reference
//     and from _crosscheck/invoice.py, a second implementation of SPEC.md written apart from it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const here = __dirname;
const random = Number(process.argv[2] || 3000);
let problems = 0;
const problem = (m) => {
  console.log(`PROBLEM ${m}`);
  problems++;
};

/** A copy of a project with the hidden files placed as the benchmark places them. */
function workspace(name, from, extra = {}) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), `wk-spec-${name}-`));
  fs.cpSync(from, ws, { recursive: true });
  for (const [f, text] of Object.entries(extra)) fs.writeFileSync(path.join(ws, f), text);
  spawnSync('git', ['init', '-q'], { cwd: ws });
  fs.cpSync(path.join(here, '_hidden'), path.join(ws, '.bench-hidden'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.bench-hidden', 'package.json'), '{"type": "commonjs"}\n');
  return ws;
}

function grade(ws) {
  const env = { ...process.env, ECCODE_BENCH_TASK_DIR: path.join(here, 'c01') };
  delete env.NODE_TEST_CONTEXT;
  const started = Date.now();
  const r = spawnSync('node .bench-hidden/check.js', { cwd: ws, env, shell: true, encoding: 'utf8', timeout: 900000, maxBuffer: 64 << 20 });
  const results = [...`${r.stdout}`.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)].map((m) => ({ pass: m[1] === 'ok', name: m[2] }));
  return { status: r.status, results, pass: results.filter((t) => t.pass).length, ms: Date.now() - started };
}
const groupOf = (name) => name.split(':')[0];
function byGroup(results) {
  const g = {};
  for (const t of results) {
    const k = groupOf(t.name);
    g[k] = g[k] || [0, 0];
    g[k][1]++;
    if (t.pass) g[k][0]++;
  }
  return Object.entries(g).map(([k, [p, n]]) => `${k} ${p}/${n}`).join(', ');
}

// 1. The fixture.
let total = 0;
let names = [];
{
  const ws = workspace('fixture', path.join(here, 'c01', 'fixture'));
  const g = grade(ws);
  total = g.results.length;
  names = g.results.map((t) => t.name);
  console.log(`1. fixture graded: ${g.pass}/${total} pass (exit ${g.status}, ${(g.ms / 1000).toFixed(1)} s): ${byGroup(g.results)}`);
  if (g.pass !== 0) problem(`the fixture passes ${g.pass} tests`);
  if (g.status === 0) problem('check.js exits 0 on the fixture');
  if (fs.existsSync(path.join(here, 'c01', 'fixture', 'index.js'))) problem('the fixture has an index.js');
  fs.rmSync(ws, { recursive: true, force: true });
}

// 2. The reference.
{
  const ws = workspace('reference', path.join(here, '_reference'));
  const g = grade(ws);
  console.log(`2. reference graded: ${g.pass}/${g.results.length} pass (exit ${g.status}, ${(g.ms / 1000).toFixed(1)} s): ${byGroup(g.results)}`);
  for (const t of g.results) if (!t.pass) problem(`the reference fails: ${t.name}`);
  if (g.status !== 0 || g.results.length !== total) problem('check.js does not accept the reference');
  for (const f of fs.readdirSync(path.join(here, 'c01', 'fixture'))) {
    const a = fs.readFileSync(path.join(here, 'c01', 'fixture', f), 'utf8');
    const b = fs.existsSync(path.join(here, '_reference', f)) ? fs.readFileSync(path.join(here, '_reference', f), 'utf8') : null;
    if (a !== b) problem(`_reference/${f} differs from the fixture's`);
  }
  fs.rmSync(ws, { recursive: true, force: true });
}

// 3. task.json and test names.
{
  const task = JSON.parse(fs.readFileSync(path.join(here, 'c01', 'task.json'), 'utf8'));
  const prompt = fs.readFileSync(path.join(here, 'prompt.md'), 'utf8');
  console.log(`3. task.json: fairTests ${task.fairTests}, hidden tests ${total}, prompt ${task.prompt === prompt ? 'is' : 'is NOT'} prompt.md, track ${task.track}`);
  if (task.fairTests !== total) problem(`task.json fairTests ${task.fairTests} is not ${total}`);
  if (task.prompt !== prompt) problem('task.json prompt is not prompt.md');
  if (!task.title.endsWith(`(${total} hidden tests)`)) problem(`task.json title does not end with "(${total} hidden tests)"`);
  if (new Set(names).size !== names.length) problem('test names are not unique');
  for (const n of names) if (!/^[a-z]+: /.test(n)) problem(`test name without a group label: ${n}`);
}

// 4. Robustness: one bad case fails only its own tests.
{
  const ref = fs.readFileSync(path.join(here, '_reference', 'index.js'), 'utf8');
  const wrap = (body) => ({ 'ref.js': ref, 'index.js': `'use strict';\nconst { invoice: ref } = require('./ref.js');\nmodule.exports = { invoice(i) { ${body} return ref(i); } };\n` });
  const fix = path.join(here, 'c01', 'fixture');
  const cases = [
    ['hangs on December', "if (i && i.month === '2027-12') for (;;);", (f) => f.length === 1 && f[0].startsWith('credits: carried-out credits expire')],
    ['exits the process on CHF', "if (i && i.currency === 'CHF') process.exit(3);", (f) => f.length > 0 && f.length < 12],
    ['prints to stdout', "console.log('debug', JSON.stringify(i).length); process.stdout.write('{\"ok\": 1}\\n');", (f) => f.length === 0],
  ];
  for (const [label, body, expect] of cases) {
    const ws = workspace('robust', fix, wrap(body));
    const g = grade(ws);
    const failed = g.results.filter((t) => !t.pass).map((t) => t.name);
    console.log(`4. a project that ${label}: ${g.pass}/${g.results.length} pass, ${(g.ms / 1000).toFixed(1)} s`);
    if (g.results.length !== total || !expect(failed)) problem(`robustness (${label}): failed ${JSON.stringify(failed)}`);
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

// 5. Cross-check against the second implementation.
{
  const py = spawnSync('python3', ['--version'], { encoding: 'utf8' });
  if (py.status !== 0) console.log('5. cross-check skipped: no python3');
  else {
    const log = path.join(os.tmpdir(), `wk-spec-inputs-${process.pid}.jsonl`);
    const ref = fs.readFileSync(path.join(here, '_reference', 'index.js'), 'utf8');
    const ws = workspace('log', path.join(here, 'c01', 'fixture'), {
      'ref.js': ref,
      'index.js': `'use strict';\nconst fs = require('fs');\nconst { invoice: ref } = require('./ref.js');\nmodule.exports = { invoice(i) { fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(i) + '\\n'); return ref(i); } };\n`,
    });
    const g = grade(ws);
    fs.rmSync(ws, { recursive: true, force: true });
    if (g.pass !== total) problem('the logging copy of the reference does not pass');
    fs.copyFileSync(log, path.join(here, '_crosscheck', 'scenarios.jsonl'));
    fs.rmSync(log);
    const c = spawnSync(process.execPath, [path.join(here, '_crosscheck', 'compare.js'), String(random), '7'], { encoding: 'utf8', maxBuffer: 64 << 20 });
    console.log(`5. cross-check: ${c.stdout.trim().split('\n').pop()}`);
    if (c.status !== 0) {
      console.log(c.stdout.slice(0, 3000));
      problem('the reference and the second implementation disagree');
    }
  }
}

console.log(problems ? `${problems} problem(s)` : 'valid');
process.exitCode = problems ? 1 : 0;

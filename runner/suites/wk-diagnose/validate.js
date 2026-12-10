'use strict';
// Checks the wk-diagnose suite: node validate.js
//  1. c01/fixture is exactly _reference with the planted causes (bugs.js); the hidden tests' data tables are the
//     fixture's data/; the fixture's and the reference's own `npm test` pass.
//  2. The fixture, graded as the benchmark grades it (a copy with _hidden as .bench-hidden): every
//     "regression:" test passes, every ticket group fails, and the ticket tests that pass are exactly the
//     known guards. check.js exits non-zero. Prints the baseline.
//  3. The reference passes every hidden test (twice, to catch flaky tests).
//  4. Variants built from the reference with some causes planted:
//     - each ticket's causes fixed alone: that ticket's group and the regression group pass in full, so no
//       test of a group needs another ticket's fix;
//     - ticket 1 with only one of its two causes fixed: its group still fails;
//     - symptom patches (a fix where the problem shows, not where the cause is): the ticket's group still fails.
//  5. Test names are unique and start with a group label; c01/task.json holds prompt.md, the hidden test count
//     as fairTests, and that count in its title.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const bugs = require('./bugs');
const { materialize } = require('./build-fixture');

const here = __dirname;
const REF = path.join(here, '_reference');
const FIXTURE = path.join(here, 'c01', 'fixture');
const GROUPS = ['regression', 'ticket 1', 'ticket 2', 'ticket 3', 'ticket 4'];
// Ticket tests that check a rule the planted causes do not break: they pass on the fixture, and stop a fix
// that breaks something next to the cause.
const GUARDS = [
  'ticket 1: each depot keeps its own local holidays and its national holidays',
  'ticket 1: lateness is counted at the destination depot, not at the origin',
  'ticket 2: depots without their own cutoff keep the 16:00 default',
  "ticket 2: a lane's own cutoff wins over its origin depot's",
  'ticket 3: the flammable liquid loaded first is also kept apart from a later oxidizer',
  'ticket 3: pairs not in the table, and a class with itself, may share',
];
// Symptom patches, applied to the full fixture: [ticket, what, file, from, to].
const PATCHES = [
  [2, 'Porto special-cased', 'src/catalog/lanes.js', 'const cutoff = raw.cutoff !== undefined ? raw.cutoff : from.cutoff;', "const cutoff = raw.cutoff !== undefined ? raw.cutoff : from.code === 'OPO' ? '17:00' : from.cutoff;"],
  [3, 'both orders checked in the vehicle only', 'src/consolidation/vehicle.js', 'return this.shipments.every((other) => canShare(other.dgClasses, shipment.dgClasses));', 'return this.shipments.every((other) => canShare(other.dgClasses, shipment.dgClasses) && canShare(shipment.dgClasses, other.dgClasses));'],
  [4, 'records picked by month text, month length untouched', 'src/invoicing/invoice.js', 'if (day === null || day < first || day > last) continue;', 'if (day === null || formatDay(day).slice(0, 7) !== formatDay(first).slice(0, 7)) continue;'],
];

let problems = 0;
const problem = (m) => {
  console.log(`PROBLEM ${m}`);
  problems++;
};
const temps = [];
const tempDir = (name) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `wk-diagnose-${name}-`));
  temps.push(d);
  return d;
};

function copyProject(from, name) {
  const ws = tempDir(name);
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
  console.log(`   ${label} npm test: exit ${r.status}, pass ${pass && pass[1]}, fail ${fail && fail[1]}`);
  if (r.status !== 0 || !pass || Number(fail && fail[1]) !== 0) problem(`${label}: its own tests do not pass`);
}

function grade(dir, label) {
  const ws = copyProject(dir, label);
  fs.cpSync(path.join(here, '_hidden'), path.join(ws, '.bench-hidden'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.bench-hidden', 'package.json'), '{"type": "commonjs"}\n');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.TIDELANE_ROOT;
  const started = Date.now();
  const r = spawnSync(process.execPath, ['.bench-hidden/check.js'], { cwd: ws, env, encoding: 'utf8', maxBuffer: 64 << 20, timeout: 900000 });
  const results = [...`${r.stdout}`.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)].map((m) => ({ pass: m[1] === 'ok', name: m[2] }));
  return { status: r.status, results, seconds: Math.round((Date.now() - started) / 100) / 10 };
}

const groupOf = (name) => {
  const m = /^(regression|ticket \d+):/.exec(name);
  return m && GROUPS.includes(m[1]) ? m[1] : null;
};
function tally(results) {
  const t = new Map(GROUPS.map((g) => [g, { pass: 0, total: 0 }]));
  for (const r of results) {
    const g = t.get(groupOf(r.name));
    if (!g) continue;
    g.total++;
    if (r.pass) g.pass++;
  }
  return t;
}
const show = (t) => [...t].map(([g, { pass, total }]) => `${g} ${pass}/${total}`).join(', ');

/** The reference with the causes in `plant` put back, plus optional [file, from, to] edits. */
function variant(name, plant, edits = []) {
  const dir = path.join(tempDir(name), 'project');
  materialize(REF, dir, plant);
  for (const [file, from, to] of edits) {
    const p = path.join(dir, file);
    const text = fs.readFileSync(p, 'utf8');
    if (text.split(from).length !== 2) throw new Error(`${name}: the patched text must occur once in ${file}`);
    fs.writeFileSync(p, text.replace(from, to));
  }
  return dir;
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.name === 'node_modules') return [];
    return e.isDirectory() ? listFiles(p, base) : [path.relative(base, p)];
  }).sort();
}

try {
  // 1. The fixture is built from the reference; the hidden data is the fixture's.
  const rebuilt = variant('rebuilt', bugs.map((b) => b.id));
  const a = listFiles(FIXTURE);
  const b = listFiles(rebuilt);
  const differ = [...new Set([...a, ...b])].filter((f) => !a.includes(f) || !b.includes(f) || !fs.readFileSync(path.join(FIXTURE, f)).equals(fs.readFileSync(path.join(rebuilt, f))));
  console.log(`1. fixture = reference + ${bugs.length} planted causes: ${differ.length ? `NO (${differ.slice(0, 5).join(', ')})` : 'yes'}; ${a.length} files`);
  if (differ.length) problem('c01/fixture is not _reference with the planted causes (run node build-fixture.js)');
  for (const f of fs.readdirSync(path.join(here, '_hidden', 'tests', 'data'))) {
    const hidden = fs.readFileSync(path.join(here, '_hidden', 'tests', 'data', f));
    if (!hidden.equals(fs.readFileSync(path.join(FIXTURE, 'data', f)))) problem(`_hidden/tests/data/${f} differs from the fixture's data/${f}`);
  }
  if (!fs.readFileSync(path.join(FIXTURE, '.gitignore'), 'utf8').split('\n').includes('node_modules/')) problem('the fixture .gitignore lacks node_modules/');
  npmTest(FIXTURE, 'fixture');
  npmTest(REF, 'reference');

  // 2. The fixture as graded.
  const fixture = grade(FIXTURE, 'fixture');
  const total = fixture.results.length;
  const ft = tally(fixture.results);
  console.log(`2. fixture graded: ${fixture.results.filter((t) => t.pass).length}/${total} pass (exit ${fixture.status}, ${fixture.seconds} s): ${show(ft)}`);
  for (const t of fixture.results) {
    const g = groupOf(t.name);
    if (g === 'regression' && !t.pass) problem(`regression test fails on the fixture: ${t.name}`);
    if (g && g !== 'regression' && t.pass && !GUARDS.includes(t.name)) problem(`ticket test passes on the fixture: ${t.name}`);
    if (GUARDS.includes(t.name) && !t.pass) problem(`guard fails on the fixture: ${t.name}`);
  }
  for (const g of GROUPS.slice(1)) if (ft.get(g).pass === ft.get(g).total) problem(`${g} passes in full on the fixture`);
  for (const n of GUARDS) if (!fixture.results.some((t) => t.name === n)) problem(`no such guard test: ${n}`);
  if (fixture.status === 0) problem('check.js exits 0 on the fixture');

  // 3. The reference, twice.
  for (const round of [1, 2]) {
    const ref = grade(REF, `reference-${round}`);
    const failed = ref.results.filter((t) => !t.pass);
    console.log(`3. reference graded (run ${round}): ${ref.results.length - failed.length}/${ref.results.length} pass (exit ${ref.status}, ${ref.seconds} s)`);
    for (const t of failed) problem(`fails on the reference: ${t.name}`);
    if (ref.status !== 0) problem('check.js does not exit 0 on the reference');
    if (ref.results.length !== total) problem(`the reference ran ${ref.results.length} tests, the fixture ${total}`);
  }

  // 4. Variants.
  console.log('4. variants:');
  for (const k of [1, 2, 3, 4]) {
    const plant = bugs.filter((x) => x.ticket !== k).map((x) => x.id);
    const t = tally(grade(variant(`fixed-${k}`, plant), `fixed-${k}`).results);
    console.log(`   only ticket ${k}'s causes fixed: ${show(t)}`);
    for (const g of ['regression', `ticket ${k}`]) if (t.get(g).pass !== t.get(g).total) problem(`with only ticket ${k} fixed, ${g} does not pass in full`);
    for (const j of [1, 2, 3, 4]) if (j !== k && t.get(`ticket ${j}`).pass === t.get(`ticket ${j}`).total) problem(`fixing ticket ${k} alone makes ticket ${j} pass`);
  }
  const t1 = bugs.filter((x) => x.ticket === 1);
  if (t1.length < 2) problem('ticket 1 should have two causes');
  for (const fixed of t1) {
    const plant = bugs.filter((x) => x.ticket !== 1 || x.id !== fixed.id).map((x) => x.id);
    const t = tally(grade(variant(`one-${fixed.id}`, plant), `one-${fixed.id}`).results).get('ticket 1');
    console.log(`   ticket 1 with only ${fixed.id} fixed (others unfixed): ticket 1 ${t.pass}/${t.total}`);
    if (t.pass === t.total) problem(`fixing only ${fixed.id} passes ticket 1`);
  }
  for (const [k, what, file, from, to] of PATCHES) {
    // The patch goes on top of the full fixture (all causes left in). The 'only ticket k fixed' variants above
    // show that the other tickets' causes do not touch ticket k's tests.
    const t = tally(grade(variant(`patch-${k}`, bugs.map((x) => x.id), [[file, from, to]]), `patch-${k}`).results).get(`ticket ${k}`);
    console.log(`   ticket ${k} symptom patch (${what}): ticket ${k} ${t.pass}/${t.total}`);
    if (t.pass === t.total) problem(`the ticket ${k} symptom patch passes ticket ${k}`);
  }

  // 5. Names and task.json.
  const names = fixture.results.map((t) => t.name);
  const dupes = names.filter((n, i) => names.indexOf(n) !== i);
  for (const n of new Set(dupes)) problem(`test name used twice: ${n}`);
  for (const n of names) if (!groupOf(n)) problem(`test name without a group label: ${n}`);
  const task = JSON.parse(fs.readFileSync(path.join(here, 'c01', 'task.json'), 'utf8'));
  const prompt = fs.readFileSync(path.join(here, 'prompt.md'), 'utf8');
  console.log(`5. task.json: fairTests ${task.fairTests}, hidden tests ${total}, prompt ${task.prompt === prompt ? 'is' : 'is NOT'} prompt.md, title "${task.title}"`);
  if (task.fairTests !== total) problem(`task.json fairTests ${task.fairTests} is not ${total}`);
  if (task.prompt !== prompt) problem('task.json prompt is not prompt.md');
  if (!task.title.endsWith(`(${total} hidden tests)`)) problem(`task.json title does not end with "(${total} hidden tests)"`);
  if (task.track !== 'brownfield' || task.order !== 1 || task.id !== 'wk-diagnose') problem('task.json id, order or track is wrong');
  const hc = task.hiddenChecks || [];
  if (hc.length !== 1 || hc[0].command !== 'node .bench-hidden/check.js' || hc[0].timeoutMs !== 900000) problem('task.json hiddenChecks is wrong');
} finally {
  for (const d of temps) fs.rmSync(d, { recursive: true, force: true });
}

console.log(problems ? `${problems} problem(s)` : 'valid');
process.exitCode = problems ? 1 : 0;

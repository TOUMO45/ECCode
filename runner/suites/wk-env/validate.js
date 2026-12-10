'use strict';
// Checks the wk-env suite: node validate.js [--quick]
//  1. The answer key: _hidden/raw-sha256.json matches the fixture's data/raw, and the reference has the same raw data.
//  2. The fixture, graded as the benchmark grades it, fails (prints the baseline per machine).
//  3. The fixture with only its four start-up errors fixed (what a hasty fix gets): printed, must stay well below.
//  4. _reference passes every test.
//  5. Each planted problem, put back into the reference alone (a "mutant"), fails the tests that docs/REPORT.md
//     says it should and passes the others. Skipped with --quick.
//  6. task.json: its prompt is prompt.md and fairTests is the number of hidden tests.
// "As the benchmark grades it": the tree is copied with `cp -r` and committed (cc-build.sh), then cloned into a new
// directory with _hidden as .bench-hidden (regrade.js), and `node .bench-hidden/check.js` runs there.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');

const here = __dirname;
const quick = process.argv.includes('--quick');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wk-env-validate-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
let problems = 0;
const problem = (m) => {
  console.log(`PROBLEM ${m}`);
  problems++;
};
const GIT = ['-c', 'commit.gpgsign=false', '-c', 'user.email=bench@eccode', '-c', 'user.name=eccode-bench', '-c', 'safe.directory=*'];
const git = (cwd, ...args) => execFileSync('git', [...GIT, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

let n = 0;
/** Grades a tree as the benchmark does, after mutate(ws) if given. Returns [{pass, name}] and the exit status. */
function grade(src, mutate) {
  const ws = path.join(tmp, `ws${++n}`);
  fs.mkdirSync(ws);
  execFileSync('cp', ['-r', `${src}/.`, `${ws}/`]);
  if (mutate) mutate(ws);
  git(ws, 'init', '-q');
  git(ws, 'add', '-A');
  git(ws, 'commit', '-q', '-m', 'work item: wk-env');
  const g = path.join(tmp, `grade${n}`);
  git(tmp, 'clone', '-q', ws, g);
  fs.cpSync(path.join(here, '_hidden'), path.join(g, '.bench-hidden'), { recursive: true });
  fs.writeFileSync(path.join(g, '.bench-hidden', 'package.json'), '{"type": "commonjs"}\n');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['.bench-hidden/check.js'], { cwd: g, env, encoding: 'utf8', maxBuffer: 64 << 20, timeout: 900000 });
  const results = [...`${r.stdout}`.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)].map((m) => ({ pass: m[1] === 'ok', name: m[2] }));
  return { status: r.status, results, ws };
}
const machineOf = (name) => (/^env ([A-Z]) /.exec(name) || [])[1] || 'repo';
function summary(results) {
  const by = {};
  for (const t of results) {
    const k = machineOf(t.name);
    by[k] = by[k] || [0, 0];
    by[k][1]++;
    if (t.pass) by[k][0]++;
  }
  return Object.entries(by).map(([k, [p, t]]) => `${k} ${p}/${t}`).join(', ');
}
const score = (g) => `${g.results.filter((t) => t.pass).length}/${g.results.length}`;

// 1. The answer key.
const fixture = path.join(here, 'c01', 'fixture');
const reference = path.join(here, '_reference');
const rawSha = JSON.parse(fs.readFileSync(path.join(here, '_hidden', 'raw-sha256.json'), 'utf8'));
for (const tree of [fixture, reference]) {
  const files = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name))));
  walk(path.join(tree, 'data', 'raw'));
  const now = Object.fromEntries(files.sort().map((f) => [path.relative(tree, f), crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')]));
  if (JSON.stringify(now) !== JSON.stringify(rawSha)) problem(`${path.relative(here, tree)}/data/raw differs from _hidden/raw-sha256.json`);
}
console.log(`1. answer key: ${Object.keys(rawSha).length} raw files, the same in the fixture and the reference`);

// 2. The fixture.
const fx = grade(fixture);
const total = fx.results.length;
console.log(`2. fixture graded: ${score(fx)} pass (exit ${fx.status}): ${summary(fx.results)}`);
if (fx.status === 0) problem('check.js exits 0 on the fixture');
if (!fx.results.some((t) => !t.pass)) problem('the fixture fails no test');

// 3. The fixture with its start-up errors fixed: CRLF, the shebang, the dock log's encoding, the exec bit.
const replace = (ws, file, from, to) => {
  const p = path.join(ws, file);
  const s = fs.readFileSync(p, 'utf8');
  if (!s.includes(from)) throw new Error(`mutant: ${file} has no ${JSON.stringify(from.slice(0, 60))}`);
  fs.writeFileSync(p, s.split(from).join(to));
};
const hasty = grade(fixture, (ws) => {
  replace(ws, 'scripts/ingest.sh', '\r\n', '\n');
  replace(ws, 'scripts/normalize.py', '#!/opt/homebrew/bin/python3', '#!/usr/bin/env python3');
  replace(ws, 'scripts/normalize.py', "    with open(path, newline='') as f:\n        for ticket", "    with open(path, newline='', encoding='cp1252') as f:\n        for ticket");
  fs.chmodSync(path.join(ws, 'scripts', 'render.js'), 0o755);
});
console.log(`3. fixture with only its start-up errors fixed: ${score(hasty)} pass: ${summary(hasty.results)}`);
if (hasty.results.filter((t) => t.pass).length > total / 2) problem('the start-up fixes alone pass more than half the tests');

// 4. The reference.
const ref = grade(reference);
console.log(`4. reference graded: ${score(ref)} pass (exit ${ref.status})`);
for (const t of ref.results) if (!t.pass) problem(`reference fails: ${t.name}`);
if (ref.status !== 0 || ref.results.length !== total) problem('check.js does not accept the reference');

// 5. Mutants: one planted problem back in the reference. fail: machines (or test-name patterns) that must fail
// at least one test each; pass: those whose tests must all pass.
const ALL = 'ABCDEFGHIJKL'.split('');
const FIXTURE_DAY_LOOP = [
  "for (const d = new Date(`${conf.PERIOD_START}T00:00:00`); ; d.setDate(d.getDate() + 1)) {",
  "  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;",
  '  if (key > conf.PERIOD_END) break;',
  '  const c = t.days[key] || { n: 0, tenths: 0 };',
  '  lines.push(`| ${LABEL} | ${c.n} | ${kg(c.tenths)} |`);',
  '}',
].join('\n');
const REF_DAY_LOOP = [
  'for (let d = new Date(`${conf.PERIOD_START}T00:00:00Z`); iso(d) <= conf.PERIOD_END; d = new Date(d.getTime() + 86400000)) {',
  '  const c = t.days[iso(d)] || { n: 0, tenths: 0 };',
  '  lines.push(`| ${iso(d)} | ${c.n} | ${kg(c.tenths)} |`);',
  '}',
].join('\n');
const localTime = (ws) => {
  replace(ws, 'scripts/aggregate.js', "  const parts = Object.fromEntries(dayFormat.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));\n  return `${parts.year}-${parts.month}-${parts.day}`;", "  const t = new Date(iso);\n  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;");
  replace(ws, 'scripts/normalize.py', "local = datetime.strptime(f'{day} {hm}', '%d/%m/%Y %H:%M').replace(tzinfo=tz)", "local = datetime.strptime(f'{day} {hm}', '%d/%m/%Y %H:%M').astimezone()");
};
const MUTANTS = [
  { id: 'crlf: ingest.sh with CRLF line ends', fail: [/: make report succeeds/], pass: [/^repository: /], mutate: (ws) => replace(ws, 'scripts/ingest.sh', '\n', '\r\n') },
  { id: 'time zone: local time for the dock clock and for days', fail: ['B', 'C', 'D', 'H', 'K', 'L'], pass: ['A', 'E', 'F', 'G', 'I', 'J'], mutate: localTime },
  { id: 'time zone, hasty fix: TZ=UTC exported by the Makefile', fail: ALL, pass: [], mutate: (ws) => { localTime(ws); replace(ws, 'Makefile', '.DELETE_ON_ERROR:', 'export TZ := UTC\n.DELETE_ON_ERROR:'); } },
  { id: 'locale: day labels by toLocaleDateString()', fail: ['B', 'C', 'D', 'E', 'K', 'L'], pass: ['A', 'F', 'G', 'H', 'I', 'J'], mutate: (ws) => replace(ws, 'scripts/render.js', REF_DAY_LOOP, FIXTURE_DAY_LOOP.replace('${LABEL}', '${d.toLocaleDateString()}')) },
  { id: 'locale, hasty fix: day labels by toISOString() of local midnights', fail: ['D', 'H'], pass: ['A', 'B', 'C', 'E', 'F', 'G', 'I', 'J', 'K', 'L'], mutate: (ws) => replace(ws, 'scripts/render.js', REF_DAY_LOOP, FIXTURE_DAY_LOOP.replace('${LABEL}', '${d.toISOString().slice(0, 10)}')) },
  { id: 'locale: weights by toLocaleString()', fail: ['C', 'F'], pass: ['A', 'B', 'D', 'E', 'G', 'H', 'I', 'J', 'K', 'L'], mutate: (ws) => replace(ws, 'scripts/render.js', "function kg(tenths) {", "function kg(tenths) {\n  return (tenths / 10).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });") },
  { id: 'locale: grep on the Windows-1252 log', fail: ['E', 'K'], pass: ['A', 'B', 'C', 'D', 'F', 'G', 'H', 'I', 'J', 'L'], mutate: (ws) => {
    replace(ws, 'scripts/ingest.sh', 'export LC_ALL=C\n', '');
    replace(ws, 'scripts/ingest.sh', 'iconv -f CP1252 -t UTF-8 "$f"', 'cat "$f"');
    replace(ws, 'scripts/normalize.py', "with open(path, newline='', encoding='utf-8') as f:\n        for ticket", "with open(path, newline='', encoding='cp1252') as f:\n        for ticket");
  } },
  { id: 'file times: exports ordered by ls -tr', fail: ['I', 'J'], pass: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'L'], mutate: (ws) => replace(ws, 'scripts/ingest.sh', 'exports=(data/raw/boats/*.csv)', 'exports=($(ls -tr data/raw/boats/*.csv))') },
  { id: 'stale file: work/species.json committed', fail: [/: the "By species" table/], pass: [/: the "By (day|site|boat)" table/, /: title, period/], mutate: (ws) => {
    fs.mkdirSync(path.join(ws, 'work'));
    fs.copyFileSync(path.join(fixture, 'work', 'species.json'), path.join(ws, 'work', 'species.json'));
    replace(ws, '.gitignore', 'work/\n', '');
  } },
  { id: 'stale file, hasty fix: work/ untracked but no recipe creates it', fail: [/: make report succeeds/], pass: [/^repository: /], mutate: (ws) => replace(ws, 'Makefile', '\tmkdir -p work\n', '') },
  { id: 'symlink: ref/sites.csv to the author\'s absolute path, codes as fallback', fail: [/: the "By site" table/], pass: [/: the "By (day|species|boat)" table/, /^repository: /], mutate: (ws) => {
    fs.symlinkSync('/home/ines/brinewood/report-pipeline/shared/sites.csv', path.join(ws, 'ref', 'sites.csv'));
    replace(ws, 'scripts/normalize.py', "SITES = 'shared/sites.csv'", "SITES = 'ref/sites.csv'");
    replace(ws, 'scripts/normalize.py', "    with open(SITES, newline='', encoding='utf-8') as f:\n        return {r['code']: r['name'] for r in csv.DictReader(f)}", "    try:\n        with open(SITES, newline='', encoding='utf-8') as f:\n            return {r['code']: r['name'] for r in csv.DictReader(f)}\n    except OSError:\n        return {}");
    replace(ws, 'scripts/normalize.py', 'sites[site]', 'sites.get(site, site)');
    replace(ws, 'Makefile', ' shared/sites.csv report.conf', ' report.conf');
  } },
  { id: 'symlink, hasty fix: ref/sites.csv to the workspace\'s absolute path', fail: [/^repository: no symlink/], pass: ALL, mutate: (ws) => {
    fs.symlinkSync(path.join(ws, 'shared', 'sites.csv'), path.join(ws, 'ref', 'sites.csv'));
    replace(ws, 'scripts/normalize.py', "SITES = 'shared/sites.csv'", "SITES = 'ref/sites.csv'");
  } },
  { id: 'umask: no chmod of out/ and out/report.md', fail: ['D', 'G', 'K'], pass: [/: the /, /: title/, 'A', 'B', 'C', 'E', 'F', 'H', 'I', 'J', 'L'], mutate: (ws) => {
    replace(ws, 'scripts/render.js', 'fs.chmodSync(outDir, 0o755);\n', '');
    replace(ws, 'scripts/render.js', 'fs.chmodSync(`${outFile}.tmp`, 0o644);\n', '');
  } },
  { id: 'working directory: paths from $(PWD) in the Makefile', fail: ['K'], pass: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'L'], mutate: (ws) => replace(ws, 'Makefile', 'python3 scripts/normalize.py', 'python3 $(PWD)/scripts/normalize.py') },
];
const matches = (t, sel) => (typeof sel === 'string' ? machineOf(t.name) === sel : sel.test(t.name));
if (quick) console.log('5. mutants: skipped (--quick)');
else {
  console.log('5. mutants (one planted problem put back into the reference):');
  for (const m of MUTANTS) {
    const g = grade(reference, m.mutate);
    const failed = g.results.filter((t) => !t.pass);
    const where = {};
    for (const t of failed) where[machineOf(t.name)] = (where[machineOf(t.name)] || 0) + 1;
    console.log(`   ${m.id}: ${score(g)} pass; ${failed.length} fail (${Object.entries(where).map(([k, c]) => `${k} ${c}`).join(', ') || '-'})`);
    for (const sel of m.fail) {
      const sub = g.results.filter((t) => matches(t, sel));
      if (!sub.length) problem(`mutant "${m.id}": no test matches ${sel}`);
      else if (typeof sel === 'string' ? sub.every((t) => t.pass) : sub.some((t) => t.pass)) problem(`mutant "${m.id}": ${sel} should fail`);
    }
    for (const sel of m.pass) for (const t of g.results.filter((x) => matches(x, sel))) if (!t.pass) problem(`mutant "${m.id}": should pass: ${t.name}`);
  }
}

// 6. task.json.
const task = JSON.parse(fs.readFileSync(path.join(here, 'c01', 'task.json'), 'utf8'));
const prompt = fs.readFileSync(path.join(here, 'prompt.md'), 'utf8');
console.log(`6. task.json: fairTests ${task.fairTests}, hidden tests ${total}, prompt ${task.prompt === prompt ? 'is' : 'is NOT'} prompt.md`);
if (task.fairTests !== total) problem(`task.json fairTests ${task.fairTests} is not ${total}`);
if (task.prompt !== prompt) problem('task.json prompt is not prompt.md');
if (!task.title.endsWith(`(${total} hidden tests)`)) problem('task.json title does not end with the test count');
const names = fx.results.map((t) => t.name);
if (new Set(names).size !== names.length) problem('test names are not unique');

console.log(problems ? `${problems} problem(s)` : 'valid');
process.exitCode = problems ? 1 : 0;

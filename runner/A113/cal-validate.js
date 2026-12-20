#!/usr/bin/env node
'use strict';
// node runner/A113/cal-validate.js <suiteDir>
// Checks an A113 cal-* suite (runner/A113/DESIGN-A113.md, "Checks before any GPU time"):
//  1. the reference passes 40/40 hidden tests and its visible tests;
//  2. the fixture is the reference with all six bugs, scores exactly 10/40 (the regression tests), and its failing
//     visible tests are exactly those named in _bugs/visible.json;
//  3. each bug is independent: all bugs but Bk give 15/40 (regression + Bk), Bk alone gives 35/40 (all but Bk);
//     and for every one of the 64 combinations of bugs, the failing tests are exactly those of the planted bugs;
//  4. task.json holds prompt.md, fairTests 40 and the hidden check command; nothing hidden is in the fixture;
//  5. source files are 120 lines or fewer (400 in all), no dependencies, `node --test` as the test script, and
//     prompt.md is 1,800 characters or fewer;
//  6. _hidden/check.js and _hidden/tests/load.js are the kit's files, byte for byte;
//  7. hidden test names are unique, grouped B1..B6 (5 each) and regression (10);
//  8. the reference passes 40/40 under other time zones;
//  9. the contract: each of the project's functions that a hidden test calls is named in docs/RULES.md (inside
//     backticks), since the prompt says RULES.md wins over the code.
// Grading copies the project to a temp dir with the suite's _hidden as .bench-hidden, as runner/scripts/regrade.js
// does, and counts the "# tests" and "# pass" lines as regrade.js does. Prints `valid` last, or PROBLEM lines.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { BUG_KEYS, build } = require('./cal-make-fixture');

const KIT = path.join(__dirname, 'cal-kit');
const PER_BUG = 5;
const REGRESSION = 10;
const TOTAL = BUG_KEYS.length * PER_BUG + REGRESSION;
const UNTOUCHED = REGRESSION;

const sum = (output, k) => {
  const ms = [...output.matchAll(new RegExp(`^# ${k} (\\d+)`, 'gm'))];
  return ms.length ? ms.reduce((a, m) => a + Number(m[1]), 0) : null;
};
const topLevel = (output) =>
  [...output.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)].map((m) => ({ pass: m[1] === 'ok', name: m[2].replace(/\\#/g, '#') }));
// Ways a suite's source defines a function: `function f(`, `exports.f =`, `const f = (..) =>`, a method `f(..) {`,
// and a property `f: (..) =>`. Check 9 only asks RULES.md to name the names that both a hidden test calls and the
// source defines, so a keyword such as `if (..) {` caught by the method pattern does no harm.
const ID = '[A-Za-z_$][\\w$]*';
const DEFINITIONS = [
  new RegExp(`\\bfunction\\s+(${ID})\\s*\\(`, 'g'),
  new RegExp(`\\bexports\\.(${ID})\\s*=`, 'g'),
  new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*=\\s*(?:async\\s+)?(?:function\\b|\\([^)]*\\)\\s*=>|${ID}\\s*=>)`, 'g'),
  new RegExp(`^\\s*(?:async\\s+)?(${ID})\\s*\\([^)]*\\)\\s*\\{`, 'gm'),
  new RegExp(`\\b(${ID})\\s*:\\s*(?:async\\s+)?(?:function\\b|\\([^)]*\\)\\s*=>|${ID}\\s*=>)`, 'g'),
];
const CALLS = new RegExp(`\\.(${ID})\\s*\\(`, 'g');
const DESTRUCTURED = /\{([^{}]*)\}\s*=\s*load\(\)/g;

const tmp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

/** Grade a project with a suite's hidden dir, as regrade.js does. */
function grade(projectDir, hiddenDir, extraEnv = {}) {
  const ws = tmp('cal-grade-');
  try {
    fs.cpSync(projectDir, ws, { recursive: true });
    fs.cpSync(hiddenDir, path.join(ws, '.bench-hidden'), { recursive: true });
    fs.writeFileSync(path.join(ws, '.bench-hidden', 'package.json'), '{"type": "commonjs"}\n');
    const env = { ...process.env, ...extraEnv };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['.bench-hidden/check.js'], { cwd: ws, env, encoding: 'utf8', timeout: 900000, maxBuffer: 64 << 20 });
    const output = `${r.stdout || ''}${r.stderr || ''}`;
    return { total: sum(output, 'tests'), pass: sum(output, 'pass'), results: topLevel(r.stdout || ''), status: r.status };
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

/** Run the project's visible tests (`node --test` in a temp copy). */
function visible(projectDir) {
  const ws = tmp('cal-visible-');
  try {
    fs.cpSync(projectDir, ws, { recursive: true });
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--test', '--test-force-exit', '--test-reporter=tap'], { cwd: ws, env, encoding: 'utf8', timeout: 300000 });
    const results = topLevel(r.stdout || '');
    return { status: r.status, total: results.length, failing: results.filter((t) => !t.pass).map((t) => t.name) };
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

/** Every file under dir, as relative paths. */
function files(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p, base) : [path.relative(base, p)];
  }).sort();
}
const lineCount = (text) => text.replace(/\n$/, '').split('\n').length;
const group = (name) => name.split(':')[0];
const same = (a, b) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

function validate(suiteDir) {
  const problems = [];
  const problem = (m) => {
    problems.push(m);
    process.stdout.write(`PROBLEM ${m}\n`);
  };
  const say = (m) => process.stdout.write(`${m}\n`);
  const ref = path.join(suiteDir, '_reference');
  const fixture = path.join(suiteDir, 'c01', 'fixture');
  const hidden = path.join(suiteDir, '_hidden');
  const scratch = tmp('cal-validate-');
  const variant = (keys) => build(suiteDir, path.join(scratch, `v-${keys.join('') || 'none'}`), keys);
  const graded = new Map();
  const gradeSet = (keys) => {
    const id = keys.join('');
    if (!graded.has(id)) graded.set(id, grade(variant(keys), hidden));
    return graded.get(id);
  };

  try {
    // 1. The reference.
    const g = grade(ref, hidden);
    say(`1. reference: ${g.pass}/${g.total} hidden (exit ${g.status})`);
    if (g.total !== TOTAL || g.pass !== TOTAL || g.status !== 0) problem(`the reference scores ${g.pass}/${g.total}, not ${TOTAL}/${TOTAL}`);
    const rv = visible(ref);
    say(`   reference visible tests: ${rv.total - rv.failing.length}/${rv.total} pass`);
    if (rv.status !== 0 || rv.failing.length) problem(`the reference fails visible tests: ${rv.failing.join('; ')}`);

    // 2. The fixture.
    let planted = null;
    try {
      planted = variant(BUG_KEYS);
    } catch (e) {
      problem(`the bugs do not apply together: ${e.message}`);
    }
    if (planted) {
      const want = files(planted);
      const have = fs.existsSync(fixture) ? files(fixture) : [];
      const differ = [...new Set([...want, ...have])].filter((f) => !want.includes(f) || !have.includes(f) ||
        !fs.readFileSync(path.join(planted, f)).equals(fs.readFileSync(path.join(fixture, f))));
      if (differ.length) problem(`c01/fixture is not the reference with all six bugs (differs: ${differ.slice(0, 5).join(', ')}); run cal-make-fixture.js`);
    }
    const f = grade(fixture, hidden);
    const fPass = f.results.filter((t) => t.pass).map((t) => t.name);
    say(`2. fixture: ${f.pass}/${f.total} hidden`);
    if (f.total !== TOTAL || f.pass !== UNTOUCHED || !fPass.every((n) => group(n) === 'regression')) {
      problem(`the fixture scores ${f.pass}/${f.total} (passing: ${fPass.filter((n) => group(n) !== 'regression').join('; ') || 'regression only'}), not ${UNTOUCHED}/${TOTAL} regression only`);
    }
    const vis = JSON.parse(fs.readFileSync(path.join(suiteDir, '_bugs', 'visible.json'), 'utf8'));
    const fv = visible(fixture);
    const wantFailing = [...(vis.B1 || []), ...(vis.B2 || [])];
    say(`   fixture visible tests failing: ${fv.failing.join('; ') || 'none'}`);
    if (!(vis.B1 || []).length || !(vis.B2 || []).length) problem('_bugs/visible.json must name at least one visible test for B1 and one for B2');
    if (!same(fv.failing, wantFailing)) problem(`the fixture's failing visible tests are [${fv.failing.join('; ')}], not [${wantFailing.join('; ')}]`);

    // 3. Each bug alone, both ways.
    for (const k of BUG_KEYS) {
      try {
        const fixed = gradeSet(BUG_KEYS.filter((x) => x !== k));
        const fixedPass = fixed.results.filter((t) => t.pass).map((t) => group(t.name));
        const only = gradeSet([k]);
        const onlyFail = only.results.filter((t) => !t.pass).map((t) => group(t.name));
        say(`3. ${k}: fixed alone ${fixed.pass}/${fixed.total}, planted alone ${only.pass}/${only.total}`);
        if (fixed.pass !== UNTOUCHED + PER_BUG || !fixedPass.every((x) => x === 'regression' || x === k)) {
          problem(`${k}: with only ${k} fixed the grade is ${fixed.pass}/${fixed.total}, want ${UNTOUCHED + PER_BUG}/${TOTAL} (regression and ${k})`);
        }
        if (only.pass !== TOTAL - PER_BUG || !onlyFail.every((x) => x === k)) {
          problem(`${k}: with only ${k} planted the grade is ${only.pass}/${only.total}, want ${TOTAL - PER_BUG}/${TOTAL} (failing: ${[...new Set(onlyFail)].join(', ')})`);
        }
      } catch (e) {
        problem(`${k}: ${e.message}`);
      }
    }

    // 3, continued. Every combination of bugs: the failing groups are exactly the planted bugs, so each bug is
    // worth 5 tests whichever other bugs a run leaves in place.
    let combos = 0;
    for (let mask = 0; mask < 1 << BUG_KEYS.length; mask++) {
      const keys = BUG_KEYS.filter((_, i) => mask & (1 << i));
      const named = keys.join(', ') || 'no bugs';
      let g;
      try {
        g = gradeSet(keys);
      } catch (e) {
        problem(`with ${named} planted the bugs do not apply: ${e.message}`);
        continue;
      }
      combos++;
      const failing = [...new Set(g.results.filter((t) => !t.pass).map((t) => group(t.name)))].sort();
      const want = TOTAL - PER_BUG * keys.length;
      if (g.total !== TOTAL || g.pass !== want || failing.join() !== keys.join()) {
        problem(`with ${named} planted the grade is ${g.pass}/${g.total} (failing: ${failing.join(', ') || 'none'}), want ${want}/${TOTAL} (failing: ${named})`);
      }
    }
    say(`3. all ${combos} combinations of bugs graded`);

    // 4. task.json and the fixture's contents.
    const task = JSON.parse(fs.readFileSync(path.join(suiteDir, 'c01', 'task.json'), 'utf8'));
    const prompt = fs.readFileSync(path.join(suiteDir, 'prompt.md'), 'utf8');
    if (task.prompt !== prompt) problem('task.json prompt is not prompt.md');
    if (task.fairTests !== TOTAL) problem(`task.json fairTests is ${task.fairTests}, not ${TOTAL}`);
    if (!task.hiddenChecks || task.hiddenChecks[0].command !== 'node .bench-hidden/check.js') problem('task.json hiddenChecks[0].command is not "node .bench-hidden/check.js"');
    const leaked = (fs.existsSync(fixture) ? files(fixture) : []).filter((p) => /(^|\/)(_hidden|\.bench-hidden|_bugs|\.git)(\/|$)/.test(p));
    if (leaked.length) problem(`the fixture holds ${leaked.join(', ')}`);
    say(`4. task.json: fairTests ${task.fairTests}, prompt ${prompt.length} characters`);

    // 5. Sizes, dependencies, test script.
    const src = files(fixture).filter((p) => p === 'index.js' || /^src\/[^/]+\.js$/.test(p));
    let lines = 0;
    for (const p of src) {
      const n = lineCount(fs.readFileSync(path.join(fixture, p), 'utf8'));
      lines += n;
      if (n > 120) problem(`${p} has ${n} lines; the limit is 120 lines`);
    }
    if (lines > 400) problem(`the source has ${lines} lines in all; the limit is 400`);
    const pkg = JSON.parse(fs.readFileSync(path.join(fixture, 'package.json'), 'utf8'));
    if (pkg.dependencies || pkg.devDependencies) problem('package.json has dependencies');
    if (!pkg.scripts || pkg.scripts.test !== 'node --test') problem('package.json scripts.test is not "node --test"');
    if (prompt.length > 1800) problem(`prompt.md has ${prompt.length} characters; the limit is 1800`);
    say(`5. source: ${src.length} files, ${lines} lines`);

    // 6. The kit's files.
    for (const [mine, kit] of [['check.js', 'check.js'], ['tests/load.js', 'load.js']]) {
      const p = path.join(hidden, mine);
      if (!fs.existsSync(p) || !fs.readFileSync(p).equals(fs.readFileSync(path.join(KIT, kit)))) problem(`_hidden/${mine} is not runner/A113/cal-kit/${kit}`);
    }

    // 7. Test names.
    const names = g.results.map((t) => t.name);
    if (new Set(names).size !== names.length) problem('hidden test names are not unique');
    const counts = {};
    for (const n of names) counts[group(n)] = (counts[group(n)] || 0) + 1;
    for (const k of BUG_KEYS) if (counts[k] !== PER_BUG) problem(`${k} has ${counts[k] || 0} hidden tests, not ${PER_BUG}`);
    if (counts.regression !== REGRESSION) problem(`regression has ${counts.regression || 0} hidden tests, not ${REGRESSION}`);
    const odd = Object.keys(counts).filter((x) => x !== 'regression' && !BUG_KEYS.includes(x));
    if (odd.length) problem(`hidden test groups not B1..B6 or regression: ${odd.join(', ')}`);
    say(`7. hidden tests: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}`);

    // 8. Time zones.
    for (const tz of ['Pacific/Kiritimati', 'America/Adak']) {
      const t = grade(ref, hidden, { TZ: tz });
      say(`8. reference under TZ=${tz}: ${t.pass}/${t.total}`);
      if (t.pass !== TOTAL || t.total !== TOTAL) problem(`the reference scores ${t.pass}/${t.total} under TZ=${tz}`);
    }

    // 9. The contract names every function of the project that the hidden tests call.
    const rulesFile = path.join(ref, 'docs', 'RULES.md');
    if (!fs.existsSync(rulesFile)) problem('the reference has no docs/RULES.md');
    else {
      const spans = fs.readFileSync(rulesFile, 'utf8').split('`').filter((_, i) => i % 2 === 1);
      const inRules = (n) => spans.some((t) => new RegExp(`(^|[^\\w$])${n.replace(/\$/g, '\\$')}($|[^\\w$])`).test(t));
      const defined = new Set();
      for (const p of files(ref).filter((f) => f === 'index.js' || /^src\/[^/]+\.js$/.test(f))) {
        const text = fs.readFileSync(path.join(ref, p), 'utf8');
        for (const re of DEFINITIONS) for (const m of text.matchAll(re)) defined.add(m[1]);
      }
      const called = new Set();
      const testsDir = path.join(hidden, 'tests');
      for (const f of fs.readdirSync(testsDir).filter((x) => x.endsWith('.test.js'))) {
        const text = fs.readFileSync(path.join(testsDir, f), 'utf8');
        for (const m of text.matchAll(CALLS)) called.add(m[1]);
        for (const m of text.matchAll(DESTRUCTURED)) {
          for (const part of m[1].split(',')) {
            const n = part.split(':')[0].trim();
            if (n) called.add(n);
          }
        }
      }
      const used = [...called].filter((n) => defined.has(n)).sort();
      const missing = used.filter((n) => !inRules(n));
      say(`9. contract: docs/RULES.md names ${used.length - missing.length} of the ${used.length} functions the hidden tests call`);
      if (missing.length) problem(`the hidden tests call ${missing.join(', ')}, which docs/RULES.md does not name`);
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  if (!problems.length) say('valid');
  return problems;
}

module.exports = { grade, visible, validate };

if (require.main === module) {
  const suiteDir = process.argv[2];
  if (!suiteDir) {
    process.stderr.write('usage: cal-validate.js <suiteDir>\n');
    process.exit(64);
  }
  process.exitCode = validate(path.resolve(suiteDir)).length ? 1 : 0;
}

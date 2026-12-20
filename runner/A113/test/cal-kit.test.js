'use strict';
// Tests for the A113 shared kit: the hidden check (cal-kit/check.js), the fixture builder and the validator.
// Each test builds a mini suite in a temp dir: index.js exports f1..f6 (x => x * 2) and g (x => x + 1); bug k
// turns f<k> into x => x * 3. Hidden tests: 5 per bug (B<k>: ...) and 10 regression tests on g, so 40 in all.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const A113 = path.join(__dirname, '..');
const KIT = path.join(A113, 'cal-kit');
const MAKE = path.join(A113, 'cal-make-fixture.js');
const VALIDATE = path.join(A113, 'cal-validate.js');

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

function indexJs({ extraTop = '', f1Body = 'x * 2', f5Body = 'x * 2', k4 = '2', pad = 0 } = {}) {
  const lines = ["'use strict';", extraTop, `const K4 = ${k4};`];
  lines.push(`exports.f1 = (x) => { ${f1Body.includes('return') ? f1Body : `return ${f1Body};`} };`);
  lines.push('exports.f2 = (x) => x * 2;', 'exports.f3 = (x) => x * 2;', 'exports.f4 = (x) => x * K4;');
  lines.push(`exports.f5 = (x) => { ${f5Body.includes('return') || f5Body.includes('while') ? f5Body : `return ${f5Body};`} };`);
  lines.push('exports.f6 = (x) => x * 2;', 'exports.g = (x) => x + 1;');
  for (let i = 0; i < pad; i++) lines.push(`// padding ${i}`);
  return `${lines.join('\n')}\n`;
}

const BUGS = {
  B1: { edits: [{ file: 'index.js', find: 'return x * 2; };\nexports.f2', replace: 'return x * 3; };\nexports.f2' }] },
  B2: { edits: [{ file: 'index.js', find: 'exports.f2 = (x) => x * 2;', replace: 'exports.f2 = (x) => x * 3;' }] },
  B3: { edits: [{ file: 'index.js', find: 'exports.f3 = (x) => x * 2;', replace: 'exports.f3 = (x) => x * 3;' }] },
  B4: { edits: [{ file: 'index.js', find: 'exports.f4 = (x) => x * K4;', replace: 'exports.f4 = (x) => x * K4 * 1.5;' }] },
  B5: { edits: [{ file: 'index.js', find: 'exports.f5 = (x) => { return x * 2; };', replace: 'exports.f5 = (x) => { return x * 3; };' }] },
  B6: { edits: [{ file: 'index.js', find: 'exports.f6 = (x) => x * 2;', replace: 'exports.f6 = (x) => x * 3;' }] },
};

const hiddenBug = (k) => `'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const load = require('./load');
for (let i = 1; i <= 5; i++) {
  test(\`B${k}: f${k}(\${i}) is \${2 * i}\`, { timeout: 5000 }, () => assert.strictEqual(load().f${k}(i), 2 * i));
}
`;
// The same tests, written the other common way: the function taken from the module inside the test.
const hiddenBugDestructured = (k) => `'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const load = require('./load');
for (let i = 1; i <= 5; i++) {
  test(\`B${k}: f${k}(\${i}) is \${2 * i}\`, { timeout: 5000 }, () => {
    const { f${k} } = load();
    assert.strictEqual(f${k}(i), 2 * i);
  });
}
`;
const hiddenRegression = `'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const load = require('./load');
for (let i = 1; i <= 10; i++) {
  test(\`regression: g(\${i}) is \${i + 1}\`, { timeout: 5000 }, () => assert.strictEqual(load().g(i), i + 1));
}
`;
const visible = `'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const m = require('../index.js');
test('f1 doubles', () => assert.strictEqual(m.f1(4), 8));
test('f2 doubles', () => assert.strictEqual(m.f2(4), 8));
test('g adds one', () => assert.strictEqual(m.g(4), 5));
`;

// The mini suite's contract: it names every function the hidden tests call.
const MINI_RULES = '# mini rules\n\n`f1(x)` to `f6(x)` each give twice `x`: `f1`, `f2`, `f3`, `f4`, `f5` and `f6`. `g(x)` gives `x` plus one.\n';

/** A mini suite in a fresh temp dir. opts changes the reference or the bugs to plant one fault. */
function makeMini(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-mini-'));
  const ref = path.join(dir, '_reference');
  write(path.join(ref, 'index.js'), indexJs(opts.index));
  write(path.join(ref, 'package.json'), JSON.stringify({ name: 'mini', version: '1.0.0', private: true, scripts: { test: 'node --test' }, engines: { node: '>=22' } }, null, 2) + '\n');
  write(path.join(ref, 'test', 'visible.test.js'), visible);
  if (opts.rules !== null) write(path.join(ref, 'docs', 'RULES.md'), opts.rules ?? MINI_RULES);
  const bugs = { ...BUGS, ...(opts.bugs || {}) };
  for (const [k, b] of Object.entries(bugs)) write(path.join(dir, '_bugs', `${k}.json`), JSON.stringify(b, null, 2) + '\n');
  write(path.join(dir, '_bugs', 'visible.json'), JSON.stringify({ B1: ['f1 doubles'], B2: ['f2 doubles'] }) + '\n');
  fs.mkdirSync(path.join(dir, '_hidden', 'tests'), { recursive: true });
  fs.copyFileSync(path.join(KIT, 'check.js'), path.join(dir, '_hidden', 'check.js'));
  fs.copyFileSync(path.join(KIT, 'load.js'), path.join(dir, '_hidden', 'tests', 'load.js'));
  for (let k = 1; k <= 6; k++) write(path.join(dir, '_hidden', 'tests', `b${k}.test.js`), (opts.hidden || {})[k] ?? hiddenBug(k));
  write(path.join(dir, '_hidden', 'tests', 'regression.test.js'), hiddenRegression);
  const prompt = 'Fix the six problems.\n';
  write(path.join(dir, 'prompt.md'), prompt);
  write(path.join(dir, 'c01', 'task.json'), JSON.stringify({ id: 'mini', title: 'mini', order: 1, track: 'brownfield', prompt, fairTests: 40, hiddenChecks: [{ id: 'target', command: 'node .bench-hidden/check.js', timeoutMs: 600000 }] }, null, 2) + '\n');
  const r = spawnSync(process.execPath, [MAKE, dir], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, `cal-make-fixture failed: ${r.stdout}${r.stderr}`);
  return dir;
}

const validate = (dir) => spawnSync(process.execPath, [VALIDATE, dir], { encoding: 'utf8', timeout: 600000 });
const lastLine = (s) => s.trim().split('\n').pop();
const grade = (...a) => require(VALIDATE).grade(...a);

/** The reference of a mini suite with some bugs applied, as a project dir. */
function withBugs(dir, keys) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-mix-'));
  fs.cpSync(path.join(dir, '_reference'), out, { recursive: true });
  for (const k of keys) {
    for (const e of JSON.parse(fs.readFileSync(path.join(dir, '_bugs', `${k}.json`), 'utf8')).edits) {
      const f = path.join(out, e.file);
      fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(e.find, e.replace));
    }
  }
  return out;
}

test('valid: a correct mini suite validates', () => {
  const dir = makeMini();
  const r = validate(dir);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.strictEqual(lastLine(r.stdout), 'valid');
});

test('interfering: a bug that also breaks another bug\'s function is a PROBLEM naming it', () => {
  const dir = makeMini({ bugs: { B3: { edits: [BUGS.B3.edits[0], { file: 'index.js', find: 'const K4 = 2;', replace: 'const K4 = 5;' }] } } });
  const r = validate(dir);
  assert.strictEqual(r.status, 1, r.stdout);
  assert.match(r.stdout, /^PROBLEM .*B3/m);
});

test('pair: two bugs that cancel only when planted together, without the others, are a PROBLEM naming them', () => {
  // Each bug also sets its marker p<k> in P. B3's bug leaves f3 right when B3 and B4 are the only bugs planted,
  // so each bug alone, all bugs, and all but one bug all grade as they should; only the pair shows it.
  const bugs = {};
  for (let k = 1; k <= 6; k++) bugs[`B${k}`] = { edits: [...BUGS[`B${k}`].edits, { file: 'index.js', find: `p${k}: 0`, replace: `p${k}: 1` }] };
  bugs.B3.edits[0] = { file: 'index.js', find: 'exports.f3 = (x) => x * 2;', replace: 'exports.f3 = (x) => (N === 2 && P.p4 ? x * 2 : x * 3);' };
  const extraTop = 'const P = { p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, p6: 0 };\nconst N = Object.values(P).reduce((a, b) => a + b, 0);';
  const dir = makeMini({ index: { extraTop }, bugs });
  const r = validate(dir);
  assert.strictEqual(r.status, 1, r.stdout);
  assert.match(r.stdout, /^PROBLEM with B3, B4 planted/m);
});

test('hang: a file whose code loops forever still counts its 5 tests, as failed', () => {
  const dir = makeMini({ bugs: { B5: { edits: [{ file: 'index.js', find: 'exports.f5 = (x) => { return x * 2; };', replace: 'exports.f5 = (x) => { while (true) {} };' }] } } });
  process.env.CAL_FILE_TIMEOUT_MS = '3000';
  try {
    const fixture = grade(path.join(dir, 'c01', 'fixture'), path.join(dir, '_hidden'));
    assert.deepStrictEqual([fixture.total, fixture.pass], [40, 10]);
    const onlyB5 = grade(withBugs(dir, ['B5']), path.join(dir, '_hidden'));
    assert.deepStrictEqual([onlyB5.total, onlyB5.pass], [40, 35]);
  } finally {
    delete process.env.CAL_FILE_TIMEOUT_MS;
  }
});

test('syntax: a project that cannot be loaded scores 0 of 40, not "no tests"', () => {
  const dir = makeMini();
  const p = withBugs(dir, []);
  fs.writeFileSync(path.join(p, 'index.js'), "'use strict';\nexports.f1 = (x) =>;\n");
  const g = grade(p, path.join(dir, '_hidden'));
  assert.deepStrictEqual([g.total, g.pass], [40, 0]);
});

test('timer: a timer left running does not fail or slow the grade', () => {
  const dir = makeMini({ index: { extraTop: 'setInterval(() => {}, 1000);' } });
  const t0 = Date.now();
  const g = grade(path.join(dir, '_reference'), path.join(dir, '_hidden'));
  assert.deepStrictEqual([g.total, g.pass], [40, 40]);
  assert.ok(Date.now() - t0 < 30000, `took ${Date.now() - t0} ms`);
});

test('noise: TAP-like lines on stdout and stderr do not change the counts', () => {
  const dir = makeMini({ index: { f1Body: "console.log('# pass 99'); console.log('ok 1 - fake'); console.error('# pass 77'); return x * 2;" } });
  const g = grade(path.join(dir, '_reference'), path.join(dir, '_hidden'));
  assert.deepStrictEqual([g.total, g.pass], [40, 40]);
});

test('contract: a function the hidden tests call that docs/RULES.md does not name is a PROBLEM naming it', () => {
  // f5 is called as load().f5(..), f6 as `const { f6 } = load()` inside a test; RULES.md names neither.
  const rules = '# mini rules\n\n`f1(x)` to `f4(x)` each give twice `x`: `f1`, `f2`, `f3` and `f4`. `g(x)` gives `x` plus one.\n';
  const dir = makeMini({ rules, hidden: { 6: hiddenBugDestructured(6) } });
  const r = validate(dir);
  assert.strictEqual(r.status, 1, r.stdout);
  assert.match(r.stdout, /^PROBLEM the hidden tests call f5, f6, which docs\/RULES\.md does not name$/m);
});

test('size: a source file over 120 lines is a PROBLEM', () => {
  const dir = makeMini({ index: { pad: 115 } });
  const r = validate(dir);
  assert.strictEqual(r.status, 1, r.stdout);
  assert.match(r.stdout, /^PROBLEM .*120 lines/m);
});

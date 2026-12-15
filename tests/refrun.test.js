'use strict';
// `eccode ref run | try | status` (PROTOCOL A96): ECCode runs the reference-match cases itself, from the
// project's adapter.js, with a time limit on the reference and on the product.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const refrun = require('../lib/refrun');
const ref = require('../lib/refmatch');

const CLI = path.join(__dirname, '..', 'bin', 'eccode.js');
const BRIEF = [
  '# Brief',
  'Functions: `upper(x)`, `lower(x)` and `trim(x)`.',
  'A name: `minisql`.',
].join('\n');
const ITEMS = [
  { id: 'I1', section: 'Functions', feature: 'upper', probe: 'upper(', gen: true, rules: ['R001'] },
  { id: 'I2', section: 'Functions', feature: 'lower', probe: 'lower(', rules: ['R001'] },
  { id: 'I3', section: 'Functions', feature: 'trim', probe: 'trim(', rules: ['R001'] },
];
const MAP = { brief: 'PROMPT.md', reference: 'a stand-in: the input in upper case', items: ITEMS, notFeatures: [{ token: 'minisql', why: 'the product name' }], notRules: [{ rule: 'R002', why: 'the product name' }] };

// The product: prints its input in upper case; some inputs make it hang, crash or answer wrongly.
const PRODUCT = "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{if(s.includes('HANG')){setInterval(()=>{},1000);return;}if(s.includes('CRASH'))process.exit(3);process.stdout.write(s.includes('WRONG')?'nope':s.toUpperCase());});";
// The adapter: the reference never returns on REFHANG and throws on REFTHROW.
const ADAPTER = "module.exports={product:['node','prod.js'],timeoutMs:700,reference(input){if(input.includes('REFHANG'))for(;;){}if(input.includes('REFTHROW'))throw new Error('ref broke');return input.toUpperCase();}};";
// A fast pair for big suites: the product is `cat`, the reference answers the input itself, except on DIFF.
const CAT_ADAPTER = "module.exports={product:['cat'],reference(input){return input.includes('DIFF')?'other':input;}};";

function project({ map = MAP, adapter = ADAPTER, product = PRODUCT, cases = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecc-refrun-'));
  fs.writeFileSync(path.join(dir, 'PROMPT.md'), BRIEF);
  fs.mkdirSync(path.join(dir, '.eccode', 'ref', 'cases', 'gen'), { recursive: true });
  if (map) fs.writeFileSync(path.join(dir, '.eccode', 'ref', 'map.json'), JSON.stringify(map));
  if (adapter) fs.writeFileSync(path.join(dir, '.eccode', 'ref', 'adapter.js'), adapter);
  if (product) fs.writeFileSync(path.join(dir, 'prod.js'), product);
  for (const [f, inputs] of Object.entries(cases)) fs.writeFileSync(path.join(dir, '.eccode', 'ref', 'cases', f), inputs.map((input) => JSON.stringify({ input })).join('\n') + '\n');
  return dir;
}
const records = (dir) => fs.readFileSync(path.join(dir, '.eccode', 'ref', 'last-run.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const cli = (dir, ...args) => spawnSync(process.execPath, [CLI, 'ref', ...args], { cwd: dir, encoding: 'utf8' });

function broadCases({ diff = false } = {}) {
  const hand = [];
  for (const p of ['upper(', 'lower(', 'trim(']) for (let i = 0; i < 3; i++) hand.push(`select ${p}'${i}')`);
  if (diff) hand[0] = "select upper('DIFF')";
  const gen = [[], [], []];
  for (let i = 0; i < 2100; i++) gen[i % 3].push(`select upper('g${i}')`);
  return { 'hand.jsonl': hand, 'gen/a.jsonl': gen[0], 'gen/b.jsonl': gen[1], 'gen/c.jsonl': gen[2] };
}

test('listCases reads every .jsonl under cases/, marks cases/gen/ as generated, and names lines that are not a case', () => {
  const dir = project({ cases: { 'a.jsonl': ['select 1'], 'gen/g.jsonl': ['select 2', 'select 3'] } });
  fs.appendFileSync(path.join(dir, '.eccode', 'ref', 'cases', 'a.jsonl'), 'not json\n{"sql":"x"}\n');
  fs.writeFileSync(path.join(dir, '.eccode', 'ref', 'cases', 'notes.txt'), 'ignored');
  const { cases, badLines } = refrun.listCases(dir);
  assert.deepStrictEqual(cases.map((c) => [c.file, c.line, c.input, c.generated]), [
    ['.eccode/ref/cases/a.jsonl', 1, 'select 1', false],
    ['.eccode/ref/cases/gen/g.jsonl', 1, 'select 2', true],
    ['.eccode/ref/cases/gen/g.jsonl', 2, 'select 3', true],
  ]);
  assert.deepStrictEqual(badLines, ['.eccode/ref/cases/a.jsonl:2', '.eccode/ref/cases/a.jsonl:3']);
});

test('a run: a match, a wrong answer, a crash and a product that never ends are records; a reference that hangs or throws is dropped', async () => {
  const dir = project({ cases: { 'a.jsonl': ['select 1', 'WRONG one', 'CRASH now', 'HANG here', 'REFHANG x', 'REFTHROW y'], 'gen/g.jsonl': ['abc'] } });
  const started = Date.now();
  const r = await refrun.run(dir);
  assert.ok(Date.now() - started < 20000, 'a hanging reference or product costs one time limit, not the run');
  assert.strictEqual(r.code, 0, r.lines.join('\n'));
  assert.match(r.lines[0], /^5 cases \(1 generated\) in \d+ s: 3 mismatches, 2 dropped$/);
  assert.ok(r.lines.some((l) => /dropped, the reference did not answer in 0\.7 s: \.eccode\/ref\/cases\/a\.jsonl:5 REFHANG x/.test(l)), r.lines.join('\n'));
  const recs = records(dir);
  assert.strictEqual(recs.length, 7);
  const by = Object.fromEntries(recs.map((x) => [x.input, x]));
  assert.deepStrictEqual(by['select 1'], { file: '.eccode/ref/cases/a.jsonl', input: 'select 1', generated: false, match: true, want: 'SELECT 1', got: 'SELECT 1' });
  assert.strictEqual(by.abc.generated, true);
  assert.deepStrictEqual([by['WRONG one'].match, by['WRONG one'].got], [false, 'nope']);
  assert.strictEqual(by['CRASH now'].match, false);
  assert.match(by['CRASH now'].got, /^exit 3/);
  assert.strictEqual(by['HANG here'].match, false);
  assert.match(by['HANG here'].got, /the product did not finish in 0\.7 s/);
  assert.match(by['REFHANG x'].dropped, /did not answer/);
  assert.strictEqual(by['REFHANG x'].line, 5);
  assert.match(by['REFTHROW y'].dropped, /the reference threw: ref broke/);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, '.eccode', 'ref', 'last-run.meta.json'), 'utf8')).full, true);
  // The gate reads the same records: dropped cases are not cases, and more than 1% of them is a problem.
  const read = ref.readRun(path.join(dir, '.eccode', 'ref', 'last-run.jsonl'));
  assert.deepStrictEqual([read.records.length, read.dropped.length, read.bad.length], [5, 2, 0]);
  assert.ok(ref.gate(dir, { run: false }).problems.some((p) => /2 dropped case\(s\): at most 1/.test(p)));
});

test('a run of part of the suite (--items, --grep) updates those records and keeps the others; a deleted case is forgotten', async () => {
  const dir = project({ cases: { 'a.jsonl': ["select upper('a')", "select lower('WRONG')", "select trim('c')"] } });
  await refrun.run(dir);
  assert.deepStrictEqual(records(dir).map((x) => x.match), [true, false, true]);
  // The product is fixed for lower(, and broken for trim(: only the items that are run again change.
  fs.writeFileSync(path.join(dir, 'prod.js'), PRODUCT.replace("s.includes('WRONG')", "s.includes('trim')"));
  const r = await refrun.run(dir, { items: ['I2'] });
  assert.match(r.lines[0], /^1 case \(0 generated\) in \d+ s: 0 mismatches$/);
  assert.ok(r.lines.some((l) => /updated 1 of the 3 records/.test(l)));
  assert.deepStrictEqual(records(dir).map((x) => x.match), [true, true, true], 'the trim( record is the earlier one');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, '.eccode', 'ref', 'last-run.meta.json'), 'utf8')).full, false);
  const g = await refrun.run(dir, { grep: 'trim(' });
  assert.match(g.lines[0], /1 mismatch$/);
  assert.deepStrictEqual(records(dir).map((x) => x.match), [true, true, false]);
  fs.writeFileSync(path.join(dir, '.eccode', 'ref', 'cases', 'a.jsonl'), JSON.stringify({ input: "select upper('a')" }) + '\n' + JSON.stringify({ input: "select lower('new')" }) + '\n');
  await refrun.run(dir, { items: ['I2'] });
  assert.deepStrictEqual(records(dir).map((x) => x.input), ["select upper('a')", "select lower('new')"]);
  const out = await refrun.run(dir, { grep: 'upper', out: 'tmp/part.jsonl' });
  assert.ok(out.lines.some((l) => /wrote tmp\/part\.jsonl/.test(l)));
  assert.strictEqual(fs.readFileSync(path.join(dir, 'tmp', 'part.jsonl'), 'utf8').trim().split('\n').length, 1);
  assert.match((await refrun.run(dir, { items: ['I9'] })).lines[0], /no item of map\.json has the id/);
  assert.match((await refrun.run(dir, { grep: 'nothing has this' })).lines[0], /nothing was run/);
});

test('an adapter that is missing, does not load or lacks its parts stops the run with the reason; no case stops it too', async () => {
  const none = await refrun.run(project({ adapter: null, cases: { 'a.jsonl': ['x'] } }));
  assert.strictEqual(none.code, 2);
  assert.match(none.lines[0], /no \.eccode\/ref\/adapter\.js/);
  const broken = await refrun.run(project({ adapter: 'module.exports = {', cases: { 'a.jsonl': ['x'] } }));
  assert.match(broken.lines[0], /adapter\.js does not load/);
  const partial = await refrun.run(project({ adapter: "module.exports={product:'node cli.js'};", cases: { 'a.jsonl': ['x'] } }));
  assert.ok(partial.lines.some((l) => /"product" must be the command/.test(l)) && partial.lines.some((l) => /"reference" must be a function/.test(l)));
  const empty = await refrun.run(project());
  assert.match(empty.lines[0], /no case under \.eccode\/ref\/cases/);
  const crashing = await refrun.run(project({ adapter: "module.exports={product:['cat'],reference(i){process.exit(7);}};", cases: { 'a.jsonl': ['1', '2', '3', '4', '5', '6', '7', '8'] } }), { workers: 1 });
  assert.strictEqual(crashing.code, 2);
  assert.ok(crashing.lines.some((l) => /the adapter crashes on every case/.test(l)), crashing.lines.join('\n'));
});

test('eccode ref try prints both answers and the match; an input the reference cannot answer is not a case', () => {
  const dir = project();
  const ok = cli(dir, 'try', 'select 1');
  assert.strictEqual(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /match: true\nwant: SELECT 1\ngot: {2}SELECT 1/);
  assert.match(cli(dir, 'try', 'WRONG').stdout, /match: false\nwant: WRONG\ngot: {2}nope/);
  const dashed = cli(dir, 'try', '--', '-- a comment');
  assert.match(dashed.stdout, /want: -- A COMMENT/);
  fs.writeFileSync(path.join(dir, 'in.txt'), 'from a file');
  assert.match(cli(dir, 'try', '--file', 'in.txt').stdout, /want: FROM A FILE/);
  const piped = spawnSync(process.execPath, [CLI, 'ref', 'try'], { cwd: dir, encoding: 'utf8', input: 'piped in' });
  assert.match(piped.stdout, /want: PIPED IN/);
  const hang = cli(dir, 'try', 'REFHANG');
  assert.strictEqual(hang.status, 2);
  assert.match(hang.stdout, /dropped: the reference did not answer/);
});

test('a build with its own runner still runs, under a time limit, and is told how to move to the adapter', async () => {
  const dir = project({ adapter: null, map: { ...MAP, runner: 'sleep 30' } });
  const started = Date.now();
  const r = await refrun.run(dir, { legacySeconds: 1 });
  assert.ok(Date.now() - started < 10000);
  assert.strictEqual(r.code, 124);
  assert.ok(r.lines.some((l) => /did not finish in 1 s and was stopped/.test(l)) && r.lines.some((l) => /Write \.eccode\/ref\/adapter\.js/.test(l)));
  const fine = await refrun.run(project({ adapter: null, map: { ...MAP, runner: 'echo ran' } }));
  assert.deepStrictEqual([fine.code, fine.lines[0]], [0, 'ran']);
});

test('a timed-out runner is stopped with everything it started (process tree, Windows too): a child sleeping 30 s under a 1 s limit ends in under 5 s', async () => {
  // The sleeper is a grandchild (sh -> node): it holds the output pipe open, so the run only ends once it is killed too.
  const dir = project({ adapter: null, map: { ...MAP, runner: 'node -e "setTimeout(() => {}, 30000)"' } });
  const started = Date.now();
  const r = await refrun.run(dir, { legacySeconds: 1 });
  assert.ok(Date.now() - started < 5000, `took ${Date.now() - started} ms`);
  assert.strictEqual(r.code, 124);
  assert.ok(r.lines.some((l) => /did not finish in 1 s and was stopped/.test(l)));
});

test('eccode ref run and eccode ref check from the command line: the gate runs every case and passes on a broad, agreeing suite', () => {
  const dir = project({ adapter: CAT_ADAPTER, product: null, cases: broadCases() });
  const run = cli(dir, 'run');
  assert.strictEqual(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /^2109 cases \(2100 generated\) in \d+ s: 0 mismatches\n/);
  const check = cli(dir, 'check');
  assert.strictEqual(check.status, 0, check.stdout + check.stderr);
  assert.match(check.stdout, /The reference gate passes/);
  const share = cli(dir, 'check', '--items', 'I2');
  assert.strictEqual(share.status, 0, share.stdout + share.stderr);
  assert.match(share.stdout, /passes for 1 item/);
  const bad = project({ adapter: CAT_ADAPTER, product: null, cases: broadCases({ diff: true }) });
  const failing = cli(bad, 'check');
  assert.strictEqual(failing.status, 2);
  assert.match(failing.stdout, /1 case\(s\) disagree with the reference/);
});

test('eccode ref status names the step from the files on disk: map, adapter, builder, testers, fix rounds, passed', async () => {
  const step = (dir) => { const s = ref.status(dir); return [s.step, s.name, s.passed]; };
  assert.deepStrictEqual(step(project({ map: null, adapter: null })), [1, 'the map', false]);
  assert.deepStrictEqual(step(project({ map: { ...MAP, notFeatures: [] }, adapter: null })), [1, 'the map', false]);
  const noAdapter = ref.status(project({ adapter: null }));
  assert.deepStrictEqual([noAdapter.step, noAdapter.name], [2, 'the adapter']);
  const legacy = ref.status(project({ adapter: null, map: { ...MAP, runner: 'node .eccode/ref/run.js' } }));
  assert.strictEqual(legacy.step, 2);
  assert.match(legacy.lines[0], /has its own runner \(node \.eccode\/ref\/run\.js\).*move the runner's reference and comparison code into adapter\.js/);
  assert.deepStrictEqual(step(project({ adapter: "module.exports={product:['node']};" })), [2, 'the adapter', false]);
  assert.deepStrictEqual(step(project({ product: null })), [3, 'the builder', false]);
  const noCases = ref.status(project());
  assert.deepStrictEqual([noCases.step, noCases.name], [4, 'the testers']);
  const thin = project({ cases: { 'a.jsonl': ["select upper('a')"] } });
  assert.match(ref.status(thin).lines[0], /1 cases, none run yet/);
  // Records an older runner wrote are not a run of the cases as the adapter runs them.
  fs.writeFileSync(path.join(thin, '.eccode', 'ref', 'last-run.jsonl'), JSON.stringify({ file: 'a', input: "select upper('a')", match: true, generated: false }) + '\n');
  assert.match(ref.status(thin).lines[0], /1 cases, none run yet by eccode ref run \(last-run\.jsonl is from an older runner\)/);
  await refrun.run(thin);
  fs.appendFileSync(path.join(thin, '.eccode', 'ref', 'cases', 'a.jsonl'), JSON.stringify({ input: "select upper('b')" }) + '\n');
  const added = ref.status(thin);
  assert.deepStrictEqual([added.step, added.lines[0], added.next], [4, '1 of 2 cases have not been run', 'eccode ref run, then eccode ref check']);
  await refrun.run(thin);
  const thinNow = ref.status(thin);
  assert.strictEqual(thinNow.step, 4);
  assert.ok(thinNow.lines.some((l) => /too few hand cases/.test(l)), thinNow.lines.join('\n'));

  const dir = project({ adapter: CAT_ADAPTER, product: null, cases: broadCases({ diff: true }) });
  await refrun.run(dir);
  const fixing = ref.status(dir);
  assert.deepStrictEqual([fixing.step, fixing.name, fixing.passed], [5, 'the fix rounds', false]);
  assert.match(fixing.lines[0], /2109 cases run \(2100 generated\), 1 mismatch, over 1 item/);
  assert.match(fixing.next, /eccode ref worst/);
  // The mismatch is fixed, but only part of the suite was run again: the gate needs a whole run.
  fs.writeFileSync(path.join(dir, '.eccode', 'ref', 'adapter.js'), "module.exports={product:['cat'],reference(input){return input;}};");
  await refrun.run(dir, { items: ['I1'] });
  const part = ref.status(dir);
  assert.deepStrictEqual([part.step, part.passed], [5, false]);
  assert.match(part.lines[0], /only part of the suite/);
  await refrun.run(dir);
  assert.deepStrictEqual(step(dir), [6, 'passed', true]);
  const out = cli(dir, 'status');
  assert.strictEqual(out.status, 0);
  assert.match(out.stdout, /^Step 6 of 6: passed\n/);
  const early = cli(project({ adapter: null }), 'status');
  assert.strictEqual(early.status, 2);
  assert.match(early.stdout, /^Step 2 of 6: the adapter \(not passed\)\n[\s\S]*\nNext: /);
});

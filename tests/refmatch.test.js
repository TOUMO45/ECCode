'use strict';
// The reference-match gate (/eccode:ref-build, PROTOCOL A93): eccode ref tokens | format | check.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const ref = require('../lib/refmatch');

const CLI = path.join(__dirname, '..', 'bin', 'eccode.js');
const BRIEF = [
  '# Brief',
  'Functions: `upper(x)`, `lower(x)` and `trim(x)`. Operators `||` and `->`.',
  'Statements: `CREATE TABLE`, `ON CONFLICT DO NOTHING`. A name: `minisql`. Values like `x` and `42`.',
  'Out of scope: BLOBs and anything nondeterministic.',
].join('\n');

function project(map, { cases = [], accepted } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecc-ref-'));
  fs.writeFileSync(path.join(dir, 'PROMPT.md'), BRIEF);
  fs.mkdirSync(path.join(dir, '.eccode', 'ref'), { recursive: true });
  // The runner: writes the given cases as last-run.jsonl.
  fs.writeFileSync(path.join(dir, 'cases.json'), JSON.stringify(cases));
  fs.writeFileSync(path.join(dir, 'run.js'), "const fs=require('fs');const c=require('./cases.json');fs.writeFileSync('.eccode/ref/last-run.jsonl',c.map(x=>JSON.stringify(x)).join('\\n')+'\\n');");
  fs.writeFileSync(path.join(dir, '.eccode', 'ref', 'map.json'), JSON.stringify(map));
  if (accepted) fs.writeFileSync(path.join(dir, '.eccode', 'ref', 'accepted.json'), JSON.stringify(accepted));
  return dir;
}

const ITEMS = [
  { id: 'I1', section: 'Functions', feature: 'upper', probe: 'upper(', gen: true },
  { id: 'I2', section: 'Functions', feature: 'lower', probe: 'lower(', gen: true },
  { id: 'I3', section: 'Functions', feature: 'trim', probe: 'trim(' },
  { id: 'I4', section: 'Operators', feature: 'concat', probe: '||' },
  { id: 'I5', section: 'Operators', feature: 'arrow', probe: '->' },
  { id: 'I6', section: 'Statements', feature: 'create table', probe: 'CREATE TABLE' },
  { id: 'I7', section: 'Statements', feature: 'upsert', probe: 'ON CONFLICT DO NOTHING' },
];
const MAP = { brief: 'PROMPT.md', reference: 'a stand-in', runner: 'node run.js', items: ITEMS, notFeatures: [{ token: 'minisql', why: 'the product name' }] };

function goodCases() {
  const out = [];
  for (const p of ['upper(', 'lower(', 'trim(', '||', '->', 'CREATE TABLE', 'ON CONFLICT DO NOTHING']) for (let i = 0; i < 3; i++) out.push({ file: 'hand.sql', input: `select ${p} ${i}`, match: true, generated: false });
  for (let i = 0; i < 2100; i++) out.push({ file: `gen-${i % 3}.sql`, input: `select ${i % 2 ? 'upper' : 'lower'}('${i}')`, match: true, generated: true });
  return out;
}

test('featureTokens takes the names in backticks: functions, keywords, operators; not single letters or numbers', () => {
  const t = ref.featureTokens(BRIEF);
  for (const x of ['upper', 'lower', 'trim', '||', '->', 'CREATE TABLE', 'ON CONFLICT DO', 'minisql']) assert.ok(t.includes(x), x);
  assert.ok(!t.includes('x') && !t.includes('42'));
});

test('checkMap: an unmapped token fails; notFeatures with a reason or a probe containing it maps it', () => {
  const r = ref.checkMap({ ...MAP, notFeatures: [] }, BRIEF);
  assert.deepStrictEqual(r.unmapped, ['minisql']);
  assert.strictEqual(ref.checkMap(MAP, BRIEF).problems.length, 0);
  const noWhy = ref.checkMap({ ...MAP, notFeatures: [{ token: 'minisql', why: '' }] }, BRIEF);
  assert.ok(noWhy.problems.some((p) => /needs "token" and a "why"/.test(p)));
  const dup = ref.checkMap({ ...MAP, items: [...ITEMS, ITEMS[0]] }, BRIEF);
  assert.ok(dup.problems.some((p) => /used twice/.test(p)));
});

test('the gate passes on a broad, agreeing suite; the CLI exits 0', () => {
  const dir = project(MAP, { cases: goodCases() });
  const r = ref.gate(dir);
  assert.deepStrictEqual(r.problems, []);
  assert.strictEqual(r.summary.cases, 21 + 2100);
  const c = spawnSync(process.execPath, [CLI, 'ref', 'check'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(c.status, 0, c.stdout + c.stderr);
  assert.match(c.stdout, /The reference gate passes/);
});

test('thin hand cases, thin generated cases, too few generated cases or files each fail the gate', () => {
  const cases = goodCases().filter((c) => !(c.input.includes('trim(') && c.input.endsWith(' 2')));
  const r = ref.gate(project(MAP, { cases }));
  assert.ok(r.problems.some((p) => /fewer than 3 hand cases: I3 trim\( \(2\)/.test(p)), r.problems.join('\n'));
  const few = goodCases().filter((c) => !c.generated || Number(c.input.match(/\d+/)[0]) < 15);
  const r2 = ref.gate(project(MAP, { cases: few }));
  assert.ok(r2.problems.some((p) => /fewer than 20 generated cases: I1/.test(p)));
  assert.ok(r2.problems.some((p) => /generated cases: at least 2000/.test(p)));
  const oneFile = goodCases().map((c) => (c.generated ? { ...c, file: 'gen.sql' } : c));
  assert.ok(ref.gate(project(MAP, { cases: oneFile })).problems.some((p) => /from 1 file/.test(p)));
  const noGen = ref.gate(project({ ...MAP, items: ITEMS.map((i) => ({ ...i, gen: false })) }, { cases: goodCases() }));
  assert.ok(noGen.problems.some((p) => /0 of 7 items are marked "gen"/.test(p)));
});

test('a mismatch fails; accepted only with a reason that quotes the brief, and at most 1% of cases', () => {
  const cases = goodCases();
  cases[0] = { ...cases[0], match: false };
  const r = ref.gate(project(MAP, { cases }));
  assert.ok(r.problems.some((p) => /1 case\(s\) disagree/.test(p)));
  const bad = ref.gate(project(MAP, { cases, accepted: [{ input: cases[0].input, reason: 'not important' }] }));
  assert.ok(bad.problems.some((p) => /must quote the brief/.test(p)));
  const ok = ref.gate(project(MAP, { cases, accepted: [{ input: cases[0].input, reason: 'The brief says "Out of scope: BLOBs and anything nondeterministic."' }] }));
  assert.deepStrictEqual(ok.problems, []);
  assert.strictEqual(ok.summary.accepted, 1);
  const many = cases.map((c, i) => (i < 40 ? { ...c, match: false } : c));
  const acc = many.slice(0, 40).map((c) => ({ input: c.input, reason: '"Out of scope: BLOBs and anything nondeterministic."' }));
  assert.ok(ref.gate(project(MAP, { cases: many, accepted: acc })).problems.some((p) => /accepted mismatches: at most 21/.test(p)));
});

test('a runner that writes nothing, or bad lines, fails; --items reports only a share; --map-only skips the run', () => {
  const dir = project({ ...MAP, runner: 'true' });
  assert.ok(ref.gate(dir).problems.some((p) => /did not write .eccode\/ref\/last-run.jsonl/.test(p)));
  const bad = project(MAP, { cases: [{ input: 1 }] });
  assert.ok(ref.gate(bad).problems.some((p) => /needs "input"/.test(p)));
  const share = ref.gate(project(MAP, { cases: goodCases().filter((c) => !c.input.includes('lower(')) }), { only: ['I1', 'I3'] });
  assert.deepStrictEqual(share.problems, []);
  const m = spawnSync(process.execPath, [CLI, 'ref', 'check', '--map-only'], { cwd: project(MAP), encoding: 'utf8' });
  assert.strictEqual(m.status, 0, m.stdout);
  assert.match(m.stdout, /map only/);
});

test('eccode ref tokens lists the unmapped tokens once a map exists', () => {
  const dir = project({ ...MAP, notFeatures: [] });
  const t = spawnSync(process.execPath, [CLI, 'ref', 'tokens'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(t.status, 0);
  assert.match(t.stdout, /1 of \d+ tokens not mapped yet:\nminisql/);
});

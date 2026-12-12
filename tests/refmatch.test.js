'use strict';
// The reference-match gate (/eccode:ref-build, PROTOCOL A93, v2 in A94): eccode ref tokens | rules | format | check | worst.
// These projects have their own runner ("runner" in map.json), as builds before A96 did; tests/refrun.test.js
// covers the cases ECCode runs itself.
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
  { id: 'I1', section: 'Functions', feature: 'upper', probe: 'upper(', gen: true, rules: ['R001'] },
  { id: 'I2', section: 'Functions', feature: 'lower', probe: 'lower(', gen: true, rules: ['R001'] },
  { id: 'I3', section: 'Functions', feature: 'trim', probe: 'trim(', rules: ['R001'] },
  { id: 'I4', section: 'Operators', feature: 'concat', probe: '||', rules: ['R002'] },
  { id: 'I5', section: 'Operators', feature: 'arrow', probe: '->', rules: ['R002'] },
  { id: 'I6', section: 'Statements', feature: 'create table', probe: 'CREATE TABLE', rules: ['R003'] },
  { id: 'I7', section: 'Statements', feature: 'upsert', probe: 'ON CONFLICT DO NOTHING', rules: ['R003'] },
];
const NOT_RULES = [
  { rule: 'R004', why: 'the product name' },
  { rule: 'R005', why: 'example values' },
  { rule: 'R006', why: 'out of scope, as the brief says' },
];
const MAP = { brief: 'PROMPT.md', reference: 'a stand-in', runner: 'node run.js', items: ITEMS, notFeatures: [{ token: 'minisql', why: 'the product name' }], notRules: NOT_RULES };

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
  assert.ok(r.problems.some((p) => /too few hand cases .*I3 trim\( \(2 of 3\)/.test(p)), r.problems.join('\n'));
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
  const none = project({ ...MAP, runner: undefined });
  assert.ok(ref.gate(none, { run: false }).problems.some((p) => /no .eccode\/ref\/adapter.js/.test(p)), 'a build with neither an adapter nor a runner cannot run its cases');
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

test('briefRules: one rule per sentence, numbered in order, under its heading; backticks and quotes stay whole', () => {
  const brief = [
    '# Top', 'Intro line one.', 'It goes on. And ends here.', '',
    '## Interface',
    '- A statement ends with `;`. The last one may have no `;`.',
    '- Comments are `-- like this` and `/* this */`. A statement that is empty or only comments is skipped and prints nothing.',
    '  It continues on the next line.',
    '1. Numbered rule. With "a quote. Inside it" kept.',
    '| col | value |', '|---|---|', '| a | the first row value |',
  ].join('\n');
  const r = ref.briefRules(brief);
  const texts = r.map((x) => x.text);
  assert.deepStrictEqual(r.map((x) => x.id), texts.map((_, i) => `R${String(i + 1).padStart(3, '0')}`));
  assert.ok(texts.includes('Intro line one.') && texts.includes('It goes on.') && texts.includes('And ends here.'));
  assert.ok(texts.includes('A statement ends with `;`.'));
  assert.ok(texts.includes('A statement that is empty or only comments is skipped and prints nothing.'), texts.join('|'));
  assert.ok(texts.includes('It continues on the next line.'));
  assert.ok(texts.includes('With "a quote. Inside it" kept.'));
  assert.ok(texts.some((t) => /a the first row value/.test(t)));
  assert.strictEqual(r.find((x) => /prints nothing/.test(x.text)).section, 'Interface');
  assert.strictEqual(r[0].section, 'Top');
});

test('checkMap: every rule is in an item or in notRules with a reason; unknown rule ids fail', () => {
  assert.deepStrictEqual(ref.checkMap(MAP, BRIEF).problems, []);
  const left = ref.checkMap({ ...MAP, notRules: NOT_RULES.slice(1) }, BRIEF);
  assert.deepStrictEqual(left.unmappedRules.map((r) => r.id), ['R004']);
  assert.ok(left.problems.some((p) => /1 rule\(s\) of the brief are in no item's "rules"[\s\S]*R004 A name/.test(p)), left.problems.join('\n'));
  const unknown = ref.checkMap({ ...MAP, items: [...ITEMS, { id: 'I8', section: 's', feature: 'f', probe: 'upper(', rules: ['R099'] }] }, BRIEF);
  assert.ok(unknown.problems.some((p) => /rule id\(s\) the brief does not have.*R099/.test(p)));
  const noWhy = ref.checkMap({ ...MAP, notRules: [...NOT_RULES.slice(1), { rule: 'R004', why: ' ' }] }, BRIEF);
  assert.ok(noWhy.problems.some((p) => /notRules\[2\] needs "rule" and a "why"/.test(p)));
  const badRules = ref.checkMap({ ...MAP, items: [{ ...ITEMS[0], rules: 'R001' }, ...ITEMS.slice(1)] }, BRIEF);
  assert.ok(badRules.problems.some((p) => /"rules" is a list of rule ids/.test(p)));
});

test('an item needs one hand case per rule it lists, and at least 3', () => {
  const four = { ...MAP, items: ITEMS.map((i) => (i.id === 'I3' ? { ...i, rules: ['R001', 'R002', 'R003', 'R001', 'R005'] } : i)), notRules: NOT_RULES.filter((n) => n.rule !== 'R005') };
  const r = ref.gate(project(four, { cases: goodCases() }));
  assert.ok(r.problems.some((p) => /I3 trim\( \(3 of 4\)/.test(p)), r.problems.join('\n'));
  const more = goodCases().concat([{ file: 'hand.sql', input: 'select trim( 9', match: true, generated: false }]);
  assert.deepStrictEqual(ref.gate(project(four, { cases: more })).problems, []);
});

test('worst: each mismatch counts for its most specific item, with want and got; the CLI prints it', () => {
  const cases = goodCases();
  // upper( is in 1,000+ cases and trim( in 3, so both mismatches count for trim (I3), not upper.
  cases.push({ file: 'hand.sql', input: "select upper(trim(' a b '))", match: false, generated: false, want: '"A B"', got: '"A b"' });
  cases.push({ file: 'hand.sql', input: 'select trim( 7 )', match: false, generated: false });
  // || is rarer than trim(: this one counts for I4.
  cases.push({ file: 'hand.sql', input: "select trim('x') || 'y'", match: false, generated: false });
  const dir = project(MAP, { cases });
  ref.gate(dir);
  const w = ref.worst(dir);
  assert.strictEqual(w.mismatches, 3);
  assert.strictEqual(w.items[0].id, 'I3');
  assert.strictEqual(w.items[0].mismatches, 2);
  assert.strictEqual(w.items[0].examples[0].want, '"A B"');
  assert.deepStrictEqual(w.items.map((i) => [i.id, i.mismatches]), [['I3', 2], ['I4', 1]]);
  const c = spawnSync(process.execPath, [CLI, 'ref', 'worst', '--limit', '1'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(c.status, 0, c.stderr);
  assert.match(c.stdout, /3 of \d+ cases mismatch[\s\S]*I3 trim \[trim\(\]: 2 of \d+ cases[\s\S]*want "A B"\n\s+got {2}"A b"/);
  assert.doesNotMatch(c.stdout, /I4/);
});

test('eccode ref rules lists every rule, then only the unmapped ones once a map exists; a big suite gets a note', () => {
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'ecc-ref-'));
  fs.writeFileSync(path.join(plain, 'PROMPT.md'), BRIEF);
  const all = spawnSync(process.execPath, [CLI, 'ref', 'rules'], { cwd: plain, encoding: 'utf8' });
  assert.match(all.stdout, /^6 rules in the brief[\s\S]*R006 \[Brief\] Out of scope/);
  const dir = project({ ...MAP, notRules: NOT_RULES.slice(0, 2) });
  const left = spawnSync(process.execPath, [CLI, 'ref', 'rules'], { cwd: dir, encoding: 'utf8' });
  assert.match(left.stdout, /^1 of 6 rules not mapped yet[\s\S]*R006/);
  const big = goodCases().concat(Array.from({ length: 8000 }, (_, i) => ({ file: 'gen-0.sql', input: `select upper('${i}x')`, match: true, generated: true })));
  const r = ref.gate(project(MAP, { cases: big }));
  assert.deepStrictEqual(r.problems, []);
  assert.match(r.summary.note, /3,000-8,000 run faster/);
});

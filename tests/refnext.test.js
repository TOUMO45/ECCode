'use strict';
// `eccode ref next` (PROTOCOL A97): the coordinator of a reference build gets its next step from code - the
// agents to start and the line to give each - so its context holds a few lines per step and no part of the brief.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const refnext = require('../lib/refnext');
const refrun = require('../lib/refrun');
const ref = require('../lib/refmatch');
const timeoutHook = require('../scripts/hooks/ref-timeout.js');

const CLI = path.join(__dirname, '..', 'bin', 'eccode.js');
const BRIEF = ['# Brief', 'Functions: `upper(x)`, `lower(x)` and `trim(x)`.', 'A name: `minisql`.'].join('\n');
const ITEMS = [
  { id: 'I1', section: 'Functions', feature: 'upper', probe: 'upper(', gen: true, rules: ['R001'] },
  { id: 'I2', section: 'Functions', feature: 'lower', probe: 'lower(', rules: ['R001'] },
  { id: 'I3', section: 'Functions', feature: 'trim', probe: 'trim(', rules: ['R001'] },
];
const MAP = { brief: 'PROMPT.md', reference: 'a stand-in: the input itself', items: ITEMS, notFeatures: [{ token: 'minisql', why: 'the product name' }], notRules: [{ rule: 'R002', why: 'the product name' }] };
// The product prints its input; the reference answers the input itself, except on DIFF.
const PRODUCT = "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(s));";
const adapter = (diff) => `module.exports={product:['node','prod.js'],reference(input){return ${diff ? `input.includes('${diff === true ? 'DIFF' : diff}')?'other':input` : 'input'};}};`;
const refDir = (dir) => path.join(dir, '.eccode', 'ref');
const put = (dir, rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const cases = (dir, files) => { for (const [f, inputs] of Object.entries(files)) put(dir, `.eccode/ref/cases/${f}`, inputs.map((input) => JSON.stringify({ input })).join('\n') + '\n'); };
function broad({ diff = false } = {}) {
  const hand = [];
  for (const p of ['upper(', 'lower(', 'trim(']) for (let i = 0; i < 3; i++) hand.push(`select ${p}'${i}')`);
  if (diff) hand[0] = "select upper('DIFF')";
  const gen = [[], [], []];
  for (let i = 0; i < 2100; i++) gen[i % 3].push(`select upper('g${i}')`);
  return { 'A-hand.jsonl': hand, 'gen/A-a.jsonl': gen[0], 'gen/A-b.jsonl': gen[1], 'gen/A-c.jsonl': gen[2] };
}
function empty() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecc-refnext-'));
  put(dir, 'PROMPT.md', BRIEF);
  return dir;
}
const one = (r) => { assert.strictEqual(r.agents.length, 1, r.lines.join('\n')); return `${r.agents[0].type} -> ${r.agents[0].prompt}`; };
const state = (dir) => JSON.parse(fs.readFileSync(path.join(refDir(dir), 'next.json'), 'utf8'));
// A vet that passes (lib/refvet.js, PROTOCOL A102): 20 samples over 5 quotes of the brief, each judged "agree".
const QUOTES = ['"Functions: `upper(x)`"', '"`upper(x)`, `lower(x)`"', '"`lower(x)` and `trim(x)`"', '"and `trim(x)`."', '"A name: `minisql`."'];
async function passVet(dir) {
  const vet = require('../lib/refvet');
  for (let i = 0; i < 20; i++) assert.ok(vet.add(dir, `select upper('v${i}')`, 'the input itself', QUOTES[i % 5]).ok);
  await vet.run(dir);
  for (let i = 1; i <= 20; i++) assert.ok(vet.judge(dir, String(i), 'agree').ok);
  assert.strictEqual(vet.status(dir).passed, true);
}

test('shares: the items in order, in at most 6 shares of about equal size; a section stays whole unless it is larger than a share', () => {
  const mk = (sizes) => ({ items: sizes.flatMap((n, s) => Array.from({ length: n }, (_, i) => ({ id: `S${s}-${i}`, section: `sec ${s}` }))) });
  assert.deepStrictEqual(refnext.shares({ items: [] }), []);
  assert.deepStrictEqual(refnext.shares(mk([7])).map((s) => [s.name, s.items.length]), [['A', 7]]);
  const six = refnext.shares(mk([10, 40, 30, 60, 20, 50, 25, 45, 51]));   // 331 items in 9 sections
  assert.deepStrictEqual(six.map((s) => s.name), ['A', 'B', 'C', 'D', 'E', 'F']);
  assert.strictEqual(six.reduce((a, s) => a + s.items.length, 0), 331);
  assert.deepStrictEqual(six.flatMap((s) => s.items.map((it) => it.id)), mk([10, 40, 30, 60, 20, 50, 25, 45, 51]).items.map((it) => it.id), 'every item once, in the map\'s order');
  for (const s of six) assert.ok(s.items.length >= 25 && s.items.length <= 90, `share ${s.name} has ${s.items.length} items`);
  // One section of 300 items is cut into shares; the same map gives the same shares.
  const big = refnext.shares(mk([300]));
  assert.deepStrictEqual(big.map((s) => s.items.length), [50, 50, 50, 50, 50, 50]);
  assert.deepStrictEqual(refnext.shares(mk([300])), big);
});

test('eccode ref share lists the shares and prints one share\'s items with the rules they test; --share stands for its item ids', () => {
  const dir = empty();
  put(dir, '.eccode/ref/map.json', JSON.stringify(MAP));
  const cli = (...args) => spawnSync(process.execPath, [CLI, 'ref', ...args], { cwd: dir, encoding: 'utf8' });
  const all = cli('share');
  assert.strictEqual(all.status, 0, all.stderr);
  assert.match(all.stdout, /^Share A: 3 items \(I1\.\.I3\), 1 gen; sections: Functions\n$/);
  const a = cli('share', 'a');
  assert.match(a.stdout, /^Share A: 3 items \(I1\.\.I3\)\./);
  assert.match(a.stdout, /\nI1 \[Functions\] upper \| probe "upper\(" \| gen \| R001\n/);
  assert.match(a.stdout, /\nR001 \[Brief\] Functions: `upper\(x\)`, `lower\(x\)` and `trim\(x\)`\.\n/);
  assert.strictEqual(cli('share', 'Z').status, 2);
  assert.deepStrictEqual(refnext.shareItems(dir, 'A'), ['I1', 'I2', 'I3']);
  assert.strictEqual(refnext.shareItems(dir, 'B'), null);
  put(dir, '.eccode/ref/adapter.js', adapter(false));
  put(dir, 'prod.js', PRODUCT);
  cases(dir, { 'A-hand.jsonl': ["select upper('a')", "select lower('a')"] });
  const run = cli('run', '--share', 'A');
  assert.strictEqual(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /2 cases/);
  assert.match(cli('check', '--share', 'A', '--no-run').stdout, /3 item\(s\) with too few hand cases/);
  assert.notStrictEqual(cli('run', '--share', 'Q').status, 0, 'an unknown share is an error');
});

test('next: the mapper, then the builder, then the testers, each named with the exact line to give it; the same call twice is the same ask', async () => {
  const dir = empty();
  const first = await refnext.next(dir, { brief: 'PROMPT.md' });
  assert.strictEqual(first.kind, 'mapper');
  assert.strictEqual(one(first), 'ref-mapper -> Write the map and the adapter. Brief: PROMPT.md.');
  assert.match(first.lines.join('\n'), /^Step 1 of 6: the map \(not passed\)\n[\s\S]*Do this now: start 1 agent in the foreground[\s\S]*\n {2}ref-mapper -> Write the map and the adapter\. Brief: PROMPT\.md\.\n[\s\S]*run `eccode ref next` again \(Bash timeout 600000\)\.$/);
  assert.strictEqual(one(await refnext.next(dir)), 'ref-mapper -> Write the map and the adapter. Brief: PROMPT.md.', 'the brief\'s file is remembered');
  assert.strictEqual(state(dir).asks.mapper.n, 1, 'nothing changed on disk: the same ask, not a second try');
  put(dir, '.eccode/ref/map.json', JSON.stringify(MAP));
  assert.strictEqual(one(await refnext.next(dir)), 'ref-mapper -> The map is done: write the adapter. Brief: PROMPT.md.');
  put(dir, '.eccode/ref/adapter.js', adapter(true));
  const v = await refnext.next(dir);
  assert.deepStrictEqual([v.kind, one(v)], ['vetter', 'ref-vetter -> Vet the reference. Brief: PROMPT.md.'], 'the vetter checks the adapter before the builder starts');
  await passVet(dir);
  const b = await refnext.next(dir);
  assert.deepStrictEqual([b.kind, one(b)], ['builder', 'ref-builder -> Build the whole product. Brief: PROMPT.md.']);
  put(dir, 'notes.txt', 'the builder ran and wrote no product');
  assert.strictEqual(one(await refnext.next(dir)), 'ref-builder -> Go on with the product: it does not start yet. Read DESIGN.md and git log first. Brief: PROMPT.md.');
  put(dir, 'prod.js', PRODUCT);
  // The product starts, but the builder's own checklist has a section left: the builder goes on, once more.
  put(dir, 'DESIGN.md', '# Design\n- [x] functions\n- [ ] errors\n');
  const more = await refnext.next(dir);
  assert.deepStrictEqual([more.kind, one(more)], ['builder', 'ref-builder -> Go on with the product: 1 section of DESIGN.md is not ticked. Read DESIGN.md and git log first. Brief: PROMPT.md.']);
  assert.strictEqual(state(dir).asks.builder.n, 3);
  put(dir, 'notes.txt', 'the builder ran again and ticked nothing');
  const t = await refnext.next(dir);
  assert.deepStrictEqual([t.kind, one(t)], ['testers', 'ref-tester -> Share A. Brief: PROMPT.md.'], 'three builders at most: the testers start');
  // A thin suite: next runs the cases itself, then sends the share's tester again.
  cases(dir, { 'A-hand.jsonl': ["select upper('a')"] });
  const again = await refnext.next(dir);
  assert.strictEqual(one(again), 'ref-tester -> Share A again: 3 of its items are thin (eccode ref check --share A --no-run | tail -8 names them). Brief: PROMPT.md.');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(refDir(dir), 'last-run.meta.json'), 'utf8')).full, true, 'next ran the whole suite');
  assert.strictEqual(refnext.stale(dir), false);
  assert.strictEqual(refnext.finished(dir), false);
});

test('next: fix groups from the worst items; an item two fixers could not move gets one last try, then the second round, then the report says what is left', async () => {
  const dir = empty();
  put(dir, '.eccode/ref/map.json', JSON.stringify(MAP));
  put(dir, '.eccode/ref/adapter.js', adapter(true));
  put(dir, 'prod.js', PRODUCT);
  cases(dir, broad({ diff: true }));
  const f1 = await refnext.next(dir, { brief: 'PROMPT.md' });
  assert.deepStrictEqual([f1.kind, f1.step, one(f1)], ['fixer', 5, 'ref-fixer -> Fix item I1 (1 mismatch). Brief: PROMPT.md.']);
  assert.strictEqual(one(await refnext.next(dir)), 'ref-fixer -> Fix item I1 (1 mismatch). Brief: PROMPT.md.', 'no run since: the same group');
  assert.deepStrictEqual([state(dir).items.I1.asked, state(dir).items.I1.fails], [1, 0]);
  put(dir, 'fix-1.txt', 'a fixer changed a file and fixed nothing');
  assert.strictEqual(one(await refnext.next(dir)), 'ref-fixer -> Fix item I1 (1 mismatch). Brief: PROMPT.md.', 'a second fixer for the item');
  assert.deepStrictEqual([state(dir).items.I1.asked, state(dir).items.I1.fails], [2, 1]);
  put(dir, 'fix-2.txt', 'so did the second');
  const last = await refnext.next(dir);
  assert.strictEqual(one(last), "ref-fixer -> Last try for item I1 (1 mismatch): fix them, or, for a mismatch the brief itself puts out of scope, add it to accepted.json with the brief's words. Brief: PROMPT.md.");
  put(dir, 'fix-3.txt', 'and the third');
  // Only mismatches no fixer could move are left: the second round still runs, once.
  const r2 = await refnext.next(dir);
  assert.deepStrictEqual([r2.kind, r2.passed, one(r2)], ['round2', false, 'ref-tester -> Round 2, share A. Brief: PROMPT.md.']);
  cases(dir, { 'A-r2-hand.jsonl': ["select trim('r2')"] });
  const sweep2 = await refnext.next(dir);
  assert.match(one(sweep2), /^ref-fixer -> Last try for item I1 /, 'one more last try after the second round');
  put(dir, 'fix-4.txt', 'no');
  const rep = await refnext.next(dir);
  assert.strictEqual(rep.kind, 'report');
  assert.match(rep.lines.join('\n'), /1 mismatches are left on items the fixers could not move/);
  assert.match(rep.lines.join('\n'), /write \.eccode\/ref\/ref-build-report\.md yourself[\s\S]*the gate: FAILS: 2110 cases \(10 hand, 2100 generated\), 3 items, 1 open mismatches/);
  assert.strictEqual(refnext.finished(dir), false, 'the report is asked for, not written');
  put(dir, '.eccode/ref/ref-build-report.md', '# Report\nThe gate fails: 1 mismatch left.\n');
  assert.strictEqual(refnext.finished(dir), true);
  const end = await refnext.next(dir);
  assert.deepStrictEqual([end.kind, end.done], ['done', true]);
  assert.match(end.lines.join('\n'), /Done: the report is written; the gate does not pass/);
});

test('next: a suite that is thin after its testers\' three tries gets no second round: the report says what is left', async () => {
  const dir = empty();
  put(dir, '.eccode/ref/map.json', JSON.stringify(MAP));
  put(dir, '.eccode/ref/adapter.js', adapter(false));
  put(dir, 'prod.js', PRODUCT);
  cases(dir, { 'A-hand.jsonl': ["select upper('a')"] });
  const seen = [];
  for (let i = 0; i < 4; i++) { const r = await refnext.next(dir, { brief: 'PROMPT.md' }); seen.push(r.kind); put(dir, `try-${i}.txt`, 'a tester wrote nothing useful'); }
  assert.deepStrictEqual(seen.slice(0, 3), ['testers', 'testers', 'testers']);
  assert.notStrictEqual(seen[3], 'round2');
  let r = null;
  for (let i = 0; i < 8 && (!r || r.kind !== 'report'); i++) { r = await refnext.next(dir); put(dir, `more-${i}.txt`, 'x'); }
  assert.strictEqual(r.kind, 'report', seen.join(' '));
  assert.match(r.lines.join('\n'), /the gate does not pass and no agent is left to try[\s\S]*the gate: FAILS/);
});

test('next: a fix that works resets the item; when the gate passes, one second round of testers, then the report, then done', async () => {
  const dir = empty();
  put(dir, '.eccode/ref/map.json', JSON.stringify(MAP));
  put(dir, '.eccode/ref/adapter.js', adapter(true));
  put(dir, 'prod.js', PRODUCT);
  cases(dir, broad({ diff: true }));
  assert.strictEqual((await refnext.next(dir, { brief: 'PROMPT.md' })).kind, 'fixer');
  put(dir, '.eccode/ref/adapter.js', adapter(false));          // stands for a fix of the product
  const r2 = await refnext.next(dir);
  assert.deepStrictEqual([r2.kind, r2.passed, one(r2)], ['round2', true, 'ref-tester -> Round 2, share A. Brief: PROMPT.md.']);
  assert.strictEqual(state(dir).items.I1.pending, true, 'judged at the next fix round only');
  assert.strictEqual((await refnext.next(dir)).kind, 'round2', 'the same ask while nothing changed');
  // The round-2 tester writes new cases; one disagrees, so a fixer is named before the report.
  put(dir, '.eccode/ref/adapter.js', adapter('R2BAD'));
  cases(dir, { 'A-r2-hand.jsonl': ["select lower('R2BAD')", "select trim('r2')"] });
  const f = await refnext.next(dir);
  assert.deepStrictEqual([f.kind, one(f)], ['fixer', 'ref-fixer -> Fix item I2 (1 mismatch). Brief: PROMPT.md.']);
  assert.strictEqual(state(dir).items.I1.fails, 0, 'I1 went from 1 mismatch to none');
  put(dir, '.eccode/ref/adapter.js', adapter(false));
  const rep = await refnext.next(dir);
  assert.strictEqual(rep.kind, 'report');
  assert.match(rep.lines.join('\n'), /the gate: PASSES: 2111 cases \(11 hand, 2100 generated\), 3 items, 0 open mismatches, 0 accepted, 0 dropped/);
  assert.match(rep.lines.join('\n'), /the product's command: node prod\.js/);
  put(dir, '.eccode/ref/ref-build-report.md', '# Report\n');
  const cli = spawnSync(process.execPath, [CLI, 'ref', 'next'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /^Step 6 of 6: passed\n[\s\S]*Done: the report is written and the gate passes\. End your turn now with one line\.\n$/);
  assert.strictEqual(state(dir).done, true);
});

test('next: an accepted mismatch is not a fix group; with no brief file it asks for one', async () => {
  const dir = empty();
  put(dir, '.eccode/ref/map.json', JSON.stringify(MAP));
  put(dir, '.eccode/ref/adapter.js', adapter(true));
  put(dir, 'prod.js', PRODUCT);
  cases(dir, broad({ diff: true }));
  put(dir, '.eccode/ref/accepted.json', JSON.stringify([{ input: "select upper('DIFF')", reason: 'the brief names it: "A name: `minisql`."' }]));
  const r = await refnext.next(dir, { brief: 'PROMPT.md' });
  assert.strictEqual(r.kind, 'round2', r.lines.join('\n'));
  assert.strictEqual(ref.worst(dir).mismatches, 0);
  assert.strictEqual(ref.worst(dir).accepted, 1);
  const none = fs.mkdtempSync(path.join(os.tmpdir(), 'ecc-refnext-'));
  const ask = await refnext.next(none);
  assert.strictEqual(ask.kind, 'brief');
  assert.match(ask.lines.join('\n'), /eccode ref next --brief <the file that holds the brief>/);
});

test('treeStamp: the same files give the same stamp; a changed file changes it; a run\'s own records and the coordinator\'s state do not', async () => {
  const dir = empty();
  put(dir, '.eccode/ref/map.json', JSON.stringify(MAP));
  const a = refrun.treeStamp(dir);
  assert.strictEqual(refrun.treeStamp(dir), a);
  put(dir, '.eccode/ref/last-run.jsonl', '{}\n');
  put(dir, '.eccode/ref/last-run.meta.json', '{}\n');
  put(dir, '.eccode/ref/next.json', '{}\n');
  put(dir, '.eccode/ref/.stop-gate.json', '{}\n');
  put(dir, '.eccode/ref/ref-build-report.md', '# r\n');
  put(dir, '.git/HEAD', 'ref: refs/heads/main\n');
  assert.strictEqual(refrun.treeStamp(dir), a);
  put(dir, 'src/a.js', '1');
  const b = refrun.treeStamp(dir);
  assert.notStrictEqual(b, a);
  put(dir, 'src/a.js', '12');
  assert.notStrictEqual(refrun.treeStamp(dir), b);
});

test('ref-timeout: a command that runs the reference cases gets the 10-minute limit; nothing else is touched, and no permission is decided', () => {
  const run = (command, extra = {}) => timeoutHook.decide({ tool_name: 'Bash', tool_input: { command, ...extra } });
  for (const c of ['eccode ref next', 'eccode ref next --brief PROMPT.md', 'eccode ref run --items I1,I2 | tail -8', 'cd /w && node /p/bin/eccode.js ref check | tail -20', 'node .claude/eccode/bin/eccode.js ref run']) {
    const out = run(c).hookSpecificOutput;
    assert.deepStrictEqual(out, { hookEventName: 'PreToolUse', updatedInput: { command: c, timeout: 600000 } }, c);
  }
  assert.strictEqual(run('eccode ref run', { timeout: 30000, description: 'd' }).hookSpecificOutput.updatedInput.description, 'd', 'other fields are kept');
  for (const c of ['eccode ref status', 'eccode ref check --map-only | tail -20', 'eccode ref check --share A --no-run', 'eccode ref worst --items I1', "eccode ref try 'select 1'", 'npm test', 'echo eccode ref next is a command']) assert.strictEqual(run(c), null, c);
  assert.strictEqual(run('eccode ref run', { timeout: 600000 }), null);
  assert.strictEqual(run('eccode ref run', { run_in_background: true }), null);
  assert.strictEqual(timeoutHook.decide({ tool_name: 'Read', tool_input: { command: 'eccode ref run' } }), null);
  assert.strictEqual(timeoutHook.decide(null), null);
  const plugin = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'hooks', 'hooks.json'), 'utf8')).hooks.PreToolUse;
  assert.ok(plugin.some((g) => g.matcher === 'Bash' && g.hooks.some((h) => /ref-timeout\.js/.test(h.command))));
});

// PROTOCOL A98: a mapper wrote a reference side that answered wrongly; every fixer saw it and none could act.
const QUOTE = 'the brief: "Functions: `upper(x)`, `lower(x)` and `trim(x)`."';
async function stuck() {
  const dir = empty();
  put(dir, '.eccode/ref/map.json', JSON.stringify(MAP));
  put(dir, '.eccode/ref/adapter.js', adapter(true));              // the reference answers "other" on DIFF
  put(dir, 'prod.js', PRODUCT);
  cases(dir, broad({ diff: true }));
  assert.strictEqual(one(await refnext.next(dir, { brief: 'PROMPT.md' })), 'ref-fixer -> Fix item I1 (1 mismatch). Brief: PROMPT.md.');
  return dir;
}

test('next: a doubt about the reference sends the mapper before another fixer; a repaired adapter is run again', async () => {
  const dir = await stuck();
  const stamp = refrun.treeStamp(dir);
  assert.strictEqual(ref.addDoubt(dir, "select upper('DIFF')", 'the reference answers other, the brief says upper').ok, false, 'a doubt quotes the brief');
  assert.strictEqual(ref.addDoubt(dir, '', QUOTE).ok, false, 'a doubt names an input');
  const d = ref.addDoubt(dir, "select upper('DIFF')", `the reference answers "other"; ${QUOTE}`);
  assert.deepStrictEqual([d.ok, /^Recorded as doubt 1\. ECCode sends the mapper/.test(d.lines[0])], [true, true]);
  assert.match(ref.addDoubt(dir, "select  upper('DIFF')", QUOTE).lines[0], /already recorded/);
  assert.strictEqual(refrun.treeStamp(dir), stamp, 'a doubt is a note: it calls for no new run');
  const m = await refnext.next(dir);
  assert.deepStrictEqual([m.kind, one(m)], ['mapper', 'ref-mapper -> Check the reference: 1 doubt about its answers (eccode ref doubts lists them). Brief: PROMPT.md.']);
  // The mapper's answer names what it did, with the brief's words.
  assert.strictEqual(ref.answerDoubt(dir, 1, 'I fixed it').ok, false);
  assert.strictEqual(ref.answerDoubt(dir, 1, 'fixed: reference() answers the input').ok, false, 'an answer quotes the brief');
  assert.strictEqual(ref.answerDoubt(dir, 2, `kept: ${QUOTE}`).ok, false, 'no such doubt');
  put(dir, '.eccode/ref/adapter.js', adapter(false));
  const cli = (...a) => spawnSync(process.execPath, [CLI, 'ref', ...a], { cwd: dir, encoding: 'utf8' });
  const ans = cli('answer', '1', `fixed: reference() answers the input itself; ${QUOTE}`);
  assert.deepStrictEqual([ans.status, ans.stdout.trim()], [0, 'Doubt 1 is answered (fixed). No doubt is open.']);
  assert.match(cli('doubts').stdout, /^1 doubt\(s\) about the reference, 0 open:\n1\. \[fixed\] input: select upper\('DIFF'\)\n {3}reason: .*\n {3}answer: fixed: /);
  assert.strictEqual(cli('doubt', "select trim('x')", '--reason', 'no words of the brief').status, 2);
  const after = await refnext.next(dir);
  assert.deepStrictEqual([after.kind, after.passed, state(dir).repaired], ['round2', true, 1], 'the cases ran again on the repaired adapter and agree');
});

test('next: after a repair the items fixers could not move get their tries back; a kept or unanswered doubt goes back to the fixers', async () => {
  const dir = await stuck();
  // Two fixers change files and move nothing: I1 is set aside (its next ask would be the last try).
  put(dir, 'fix-1.txt', 'x'); await refnext.next(dir);
  put(dir, 'fix-2.txt', 'x');
  assert.match(one(await refnext.next(dir)), /^ref-fixer -> Last try for item I1 /);
  assert.strictEqual(ref.addDoubt(dir, "select upper('DIFF')", `the reference answers "other"; ${QUOTE}`).ok, true);
  // A mapper that answers nothing is asked three times, each after a change on disk; then the fixers go on.
  for (let i = 0; i < 3; i++) {
    put(dir, `m-${i}.txt`, 'x');
    assert.strictEqual((await refnext.next(dir)).kind, 'mapper', `mapper ask ${i + 1}`);
  }
  put(dir, 'm-3.txt', 'x');
  assert.notStrictEqual((await refnext.next(dir)).kind, 'mapper', 'no fourth mapper for the same doubts');
  // The repair, late: the set-aside item is an ordinary fix group again.
  put(dir, '.eccode/ref/adapter.js', adapter('NEVER'));
  put(dir, 'prod.js', PRODUCT.replace('process.stdout.write(s)', "process.stdout.write(s.replace('lower','LOWER'))"));   // one real bug is left
  assert.strictEqual(ref.answerDoubt(dir, 1, `fixed: reference() answers the input; ${QUOTE}`).ok, true);
  const f = await refnext.next(dir);
  assert.strictEqual(one(f), 'ref-fixer -> Fix item I2 (3 mismatches). Brief: PROMPT.md.');
  assert.deepStrictEqual([state(dir).repaired, state(dir).items.I1.fails], [1, 0]);
  // A second doubt, which the mapper keeps: no repair is counted, and the report names both.
  assert.strictEqual(ref.addDoubt(dir, "select lower('0')", `the reference answers lower; ${QUOTE}`).ok, true);
  assert.strictEqual((await refnext.next(dir)).kind, 'mapper');
  assert.strictEqual(ref.answerDoubt(dir, 2, `kept: the reference is right, the product writes LOWER; ${QUOTE}`).ok, true);
  let r = await refnext.next(dir);
  assert.strictEqual(r.kind, 'fixer');
  for (let i = 0; i < 14 && r.kind !== 'report'; i++) { put(dir, `late-${i}.txt`, 'x'); r = await refnext.next(dir); }
  assert.strictEqual(r.kind, 'report');
  assert.match(r.lines.join('\n'), /doubts about the reference \(eccode ref doubts\): 2; the adapter was repaired for 1, kept for 1, 0 not answered/);
  assert.strictEqual(state(dir).repaired, 1);
});

test('the fixer is told how to record a doubt, and the mapper how to answer one', () => {
  const root = path.join(__dirname, '..');
  const read = (a) => fs.readFileSync(path.join(root, 'agents', `${a}.md`), 'utf8');
  assert.match(read('ref-fixer'), /eccode ref doubt '<one small input that shows it>' --reason/);
  assert.match(read('ref-mapper'), /Your prompt may say `Check the reference: N doubts`[\s\S]*eccode ref answer <n> 'fixed: /);
  assert.match(read('ref-mapper'), /once for \*\*each kind of answer the brief describes\*\*/);
  assert.match(ref.FORMAT, /doubts\.json \(written by eccode ref doubt and eccode ref answer, never by hand\)/);
});

test('the ref agents are summarised before 100K tokens, and the command sends the coordinator to eccode ref next', () => {
  const root = path.join(__dirname, '..');
  for (const a of ['ref-mapper', 'ref-vetter', 'ref-builder', 'ref-tester', 'ref-fixer']) {
    const text = fs.readFileSync(path.join(root, 'agents', `${a}.md`), 'utf8');
    assert.match(text.split('\n---')[0], /\nautoCompactWindow: 100000$/m, a);
    assert.match(text, /a message says your earlier work was summarised/, a);
  }
  const cmd = fs.readFileSync(path.join(root, 'commands', 'ref-build.md'), 'utf8');
  assert.match(cmd, /eccode ref next --brief <the brief's file>/);
  assert.ok(cmd.length < 3600, `the command is ${cmd.length} characters: it is in the coordinator's context for the whole build`);
});

'use strict';
// PROTOCOL A102: the vet of the reference before the builder (lib/refvet.js), and the lead's stop request
// that ECCode accepts only when the fix rounds stalled (lib/refnext.js stopRequest).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const vet = require('../lib/refvet');
const refnext = require('../lib/refnext');
const ref = require('../lib/refmatch');
const stopGate = require('../scripts/hooks/ref-stop.js');

const CLI = path.join(__dirname, '..', 'bin', 'eccode.js');
// A98's case in small: the brief asks for the count of rows a write changed; the first adapter answers 0.
const BRIEF = [
  '# Brief',
  'A SELECT prints its rows, one per line.',
  'INSERT, UPDATE and DELETE print the number of rows inserted, updated or deleted.',
  'An unknown table is an error: `no such table`.',
].join('\n');
const MAP = { brief: 'PROMPT.md', reference: 'a stand-in', items: [{ id: 'I1', section: 'Brief', feature: 'select', probe: 'SELECT', rules: ['R001'] }, { id: 'I2', section: 'Brief', feature: 'writes', probe: 'INSERT', rules: ['R002'] }, { id: 'I3', section: 'Brief', feature: 'errors', probe: 'nosuch', rules: ['R003'] }] };
const put = (dir, rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
// The reference side: "rows:<input>" for a SELECT, the changed count for a write ("changes:0" when wrong), an error for "nosuch".
const adapter = (right) => `module.exports={product:['node','prod.js'],reference(input){if(/nosuch/.test(input))return 'error: no such table';if(/^SELECT/.test(input))return 'rows:'+input;return 'changes:'+(${right ? "(input.match(/\\d+/)||['0'])[0]" : '0'});}};`;
function project(right) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecc-refvet-'));
  put(dir, 'PROMPT.md', BRIEF);
  put(dir, '.eccode/ref/map.json', JSON.stringify(MAP));
  put(dir, '.eccode/ref/adapter.js', adapter(right));
  return dir;
}
const Q = {
  select: '"A SELECT prints its rows, one per line."',
  rows: '"one per line"',
  write: '"print the number of rows inserted, updated or deleted"',
  insert: '"INSERT, UPDATE and DELETE print"',
  error: '"An unknown table is an error"',
};
// 20 samples: 8 selects, 8 writes of 1..8 rows (each says how many), 4 errors.
async function samples(dir) {
  const qs = [Q.select, Q.rows];
  for (let i = 0; i < 8; i++) assert.ok(vet.add(dir, `SELECT ${i}`, 'its rows', qs[i % 2]).ok);
  for (let i = 1; i <= 8; i++) assert.ok(vet.add(dir, `INSERT ${i} rows`, `${i} rows changed`, i % 2 ? Q.write : Q.insert).ok);
  for (let i = 0; i < 4; i++) assert.ok(vet.add(dir, `SELECT from nosuch${i}`, 'an error', Q.error).ok);
  await vet.run(dir);
}

test('a sample needs the brief\'s words; the vet needs 20 samples over 5 quotes before the reference is asked', async () => {
  const dir = project(false);
  assert.match(vet.add(dir, 'SELECT 1', 'its rows', '"words that are not in the brief"').lines[0], /^Not recorded: --quote must quote the brief/);
  assert.strictEqual(vet.add(dir, 'SELECT 1', 'its rows', Q.select).ok, true);
  assert.strictEqual(vet.add(dir, 'SELECT 1', 'its rows', Q.select).ok, false, 'the same input twice');
  assert.strictEqual(vet.add(dir, '', 'nothing is printed', Q.rows).ok, true, 'an empty input is a fair sample');
  assert.strictEqual(vet.status(dir).need, 'samples');
  const r = await refnext.next(dir);
  assert.strictEqual(r.kind, 'vetter');
  assert.match(`${r.agents[0].type} -> ${r.agents[0].prompt}`, /^ref-vetter -> Go on vetting the reference: needs at least 20 samples quoting at least 5 different parts of the brief \(now 2 samples, 2 quotes\)\. Brief: PROMPT\.md\.$/);
});

test('A98 in small: the vetter disagrees with "0 rows changed", the builder waits, the mapper repairs, the vet passes', async () => {
  const dir = project(false);
  await samples(dir);
  const st = vet.status(dir);
  assert.strictEqual(st.need, 'judge');
  const v = vet.read(dir);
  assert.strictEqual(v.cases[8].want, 'changes:0', 'ECCode asked the reference: it answers 0 for a 1-row insert');
  // The vetter judges: selects and errors agree, every write disagrees with the brief's words.
  v.cases.forEach((c, i) => {
    const r = /INSERT/.test(c.input) ? vet.judge(dir, String(i + 1), 'disagree', `the brief says writes "print the number of rows inserted, updated or deleted" but the reference answers ${c.want}`) : vet.judge(dir, String(i + 1), 'agree');
    assert.ok(r.ok, r.lines.join('\n'));
  });
  assert.strictEqual(ref.readDoubts(dir).length, 5, 'each disagreement is a doubt; at most 5 wait at once');
  assert.strictEqual(vet.status(dir).need, 'doubts');
  const m = await refnext.next(dir);
  assert.strictEqual(m.kind, 'mapper', 'the builder does not start: the mapper checks the reference');
  assert.match(m.agents[0].prompt, /^Check the reference: the vetter disagrees with its answers/);
  // The mapper repairs the adapter and answers the doubts it was given.
  put(dir, '.eccode/ref/adapter.js', adapter(true));
  ref.readDoubts(dir).forEach((d, i) => assert.ok(ref.answerDoubt(dir, String(i + 1), 'fixed: writes report run().changes, as the brief says "print the number of rows inserted, updated or deleted"').ok));
  // ECCode asks the reference again: the write samples' answers changed, so their verdicts are cleared.
  const again = await refnext.next(dir);
  assert.strictEqual(again.kind, 'vetter');
  assert.match(again.agents[0].prompt, /^Go on vetting the reference: .*8 sample\(s\) not judged yet/);
  const w = vet.read(dir);
  assert.strictEqual(w.cases[8].want, 'changes:1');
  w.cases.forEach((c, i) => { if (!c.verdict) assert.ok(vet.judge(dir, String(i + 1), 'agree').ok); });
  assert.strictEqual(vet.status(dir).passed, true);
  const b = await refnext.next(dir);
  assert.strictEqual(b.kind, 'builder', 'the vet passes: the builder starts');
});

test('a disagreement the mapper keeps with the brief\'s words is explained; one left unexplained refuses the build', async () => {
  const dir = project(false);
  await samples(dir);
  vet.read(dir).cases.forEach((c, i) => assert.ok(vet.judge(dir, String(i + 1), i === 8 ? 'disagree' : 'agree', i === 8 ? 'the brief says writes "print the number of rows inserted, updated or deleted"' : undefined).ok));
  assert.ok(ref.answerDoubt(dir, '1', 'kept: this sample\'s insert is rejected, and the brief says "An unknown table is an error"').ok);
  assert.strictEqual(vet.status(dir).passed, true, 'kept, with the brief\'s words: explained');

  const dir2 = project(false);
  await samples(dir2);
  vet.read(dir2).cases.forEach((c, i) => assert.ok(vet.judge(dir2, String(i + 1), i === 8 ? 'disagree' : 'agree', i === 8 ? 'the brief says writes "print the number of rows inserted, updated or deleted"' : undefined).ok));
  assert.ok(ref.answerDoubt(dir2, '1', 'fixed: I looked, as the brief says "print the number of rows inserted, updated or deleted"').ok);
  // "fixed", but adapter.js is unchanged and the answer is the same: not explained.
  assert.strictEqual(vet.status(dir2).need, 'explain');
  const once = await refnext.next(dir2);
  assert.deepStrictEqual([once.kind, once.agents[0].prompt.split(':')[0]], ['vetter', 'Judge again'], 'the vetter judges once more');
  // The same ask is shown again while nothing changes on disk (LIMITS.reprints), then the build is refused.
  let refused = await refnext.next(dir2);
  for (let i = 0; i < 4 && refused.kind !== 'report'; i++) refused = await refnext.next(dir2);
  assert.strictEqual(refused.kind, 'report');
  assert.match(refused.lines.join('\n'), /the build is refused: disagreements between the brief and the reference are not explained/);
});

test('eccode ref vet on the command line: add, run, judge, status', () => {
  const dir = project(true);
  const cli = (...args) => spawnSync(process.execPath, [CLI, 'ref', 'vet', ...args], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(cli('add', 'INSERT 3 rows', '--expect', '3 rows changed', '--quote', Q.write).status, 0);
  assert.strictEqual(cli('run').status, 0);
  const s = cli();
  assert.strictEqual(s.status, 2, 'not passed: 1 sample of 20');
  assert.match(s.stdout, /1\. \[to judge\] input: INSERT 3 rows\n {3}brief demands: 3 rows changed\n {3}reference: changes:3/);
  assert.strictEqual(cli('judge', '1', 'agree').status, 0);
  assert.match(cli('judge', '1', 'disagree', '--why', 'no quote').stdout, /Not recorded/);
});

// The lead's stop request: A98's lead was right that no fixer could help, and was refused twelve times.
function stalledProject(log, { doubt = false } = {}) {
  const dir = project(true);
  put(dir, '.eccode/ref/next.json', JSON.stringify({ brief: 'PROMPT.md', asks: { fixer: { n: log.length, stamp: 'x', prints: 0 } }, items: {}, openLog: log }));
  if (doubt) ref.addDoubt(dir, 'INSERT 1 rows', 'the brief says "print the number of rows inserted, updated or deleted"');
  return dir;
}

test('a stop request is refused while the fix rounds still make progress or a doubt waits, and accepted when they stalled', () => {
  assert.match(refnext.stopRequest(stalledProject([4987, 4950, 4942, 4940]), 'x').lines[0], /^Usage/, 'a reason of a sentence');
  const moving = refnext.stopRequest(stalledProject([900, 700, 500, 300]), 'the fixers cannot clear the writes');
  assert.deepStrictEqual([moving.accepted, /not stalled \(open mismatches fell from 900 to 300/.test(moving.lines[0])], [false, true]);
  const short = refnext.stopRequest(stalledProject([4987, 4950]), 'the fixers cannot clear the writes');
  assert.match(short.lines[0], /only 2 fixer round\(s\) are recorded; a stall needs 4/);
  const waiting = refnext.stopRequest(stalledProject([4987, 4950, 4942, 4942], { doubt: true }), 'the fixers cannot clear the writes');
  assert.match(waiting.lines[0], /^Not accepted: 1 doubt\(s\) about the reference wait for the mapper/);
  const ok = refnext.stopRequest(stalledProject([4987, 4950, 4942, 4942]), 'the fixers cannot clear the writes');
  assert.strictEqual(ok.accepted, true);
  assert.match(ok.lines[0], /^Accepted: the fix rounds stalled \(open mismatches 4987 -> 4942/);
});

test('an accepted stop ends the build cleanly: the report names the reason and the stop gate lets the session end', async () => {
  const dir = stalledProject([4987, 4950, 4942, 4942]);
  const transcript = path.join(dir, 't.jsonl');
  fs.writeFileSync(transcript, '{"content":"/eccode:ref-build PROMPT.md"}\n');
  const gate = () => stopGate.decide({ root: dir, sessionId: 's', transcriptPath: transcript, env: {} });
  const before = gate();
  assert.strictEqual(before.block, true, 'before the request the gate refuses');
  assert.match(before.reason, /eccode ref stop '<what blocks it>'/, 'and names the way out');
  const cli = spawnSync(process.execPath, [CLI, 'ref', 'stop', 'the adapter answers 0 rows for every write and no fixer may change it'], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(cli.status, 0, cli.stdout + cli.stderr);
  const r = await refnext.next(dir);
  assert.strictEqual(r.kind, 'report');
  assert.match(r.lines.join('\n'), /stopped at the lead's request, accepted by ECCode: the adapter answers 0 rows for every write/);
  put(dir, '.eccode/ref/ref-build-report.md', '# Report\nStopped: the adapter answers 0 rows for every write.\n');
  assert.strictEqual(gate().block, false, 'the report is written: the session may end, with no refused stop');
  assert.strictEqual((await refnext.next(dir)).kind, 'done');
});

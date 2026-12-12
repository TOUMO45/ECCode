'use strict';
// The stop gate of the reference-match path (PROTOCOL A96, A97): scripts/hooks/ref-stop.js refuses the end of the
// lead's turn until the build is over (lib/refnext.js: finished), in a session that ran /eccode:ref-build.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { decide, isRefSession, MAX } = require('../scripts/hooks/ref-stop.js');

const HOOK = path.join(__dirname, '..', 'scripts', 'hooks', 'ref-stop.js');
const BRIEF = '# Brief\nFunctions: `upper(x)`.\n';
const MAP = { brief: 'PROMPT.md', reference: 'a stand-in', items: [{ id: 'I1', section: 'Functions', feature: 'upper', probe: 'upper(', gen: true, rules: ['R001'] }] };

function project({ ref = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecc-refstop-'));
  fs.writeFileSync(path.join(dir, 'PROMPT.md'), BRIEF);
  if (ref) {
    fs.mkdirSync(path.join(dir, '.eccode', 'ref'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.eccode', 'ref', 'map.json'), JSON.stringify(MAP));
  }
  return dir;
}
function transcript(dir, text) {
  const f = path.join(dir, 'transcript.jsonl');
  fs.writeFileSync(f, text);
  return f;
}
const REF_SESSION = '{"type":"queue-operation","content":"/eccode:ref-build Build minisql"}\n';

test('a session that ran the reference path is one whose transcript names the command or the skill', () => {
  const dir = project();
  assert.strictEqual(isRefSession(transcript(dir, REF_SESSION)), true);
  assert.strictEqual(isRefSession(transcript(dir, '{"skill":"eccode-ref-build-method"}\n')), true);
  assert.strictEqual(isRefSession(transcript(dir, 'x'.repeat(1024 * 1024 - 5) + 'eccode:ref-build')), true, 'a mark across two read blocks is found');
  assert.strictEqual(isRefSession(transcript(dir, '{"content":"fix the login page"}\n')), false);
  assert.strictEqual(isRefSession(path.join(dir, 'no-such-file')), false);
  assert.strictEqual(isRefSession(undefined), false);
});

test('the gate refuses the stop with the step and the next thing to do, while the build has not passed', () => {
  const dir = project();
  const d = decide({ root: dir, sessionId: 's1', transcriptPath: transcript(dir, REF_SESSION), env: {} });
  assert.strictEqual(d.block, true);
  assert.match(d.reason, /the work is not finished\. Step 2 of 6: the adapter\./);
  assert.match(d.reason, /\nNext: run `eccode ref next` \(Bash tool, timeout 600000\) and do exactly what it prints\./);
  assert.match(d.reason, /Wait for nothing/);
  assert.match(d.reason, /\(Stop 1 of 12 refused\./);
});

test('it leaves other sessions and other projects alone, and can be turned off', () => {
  const dir = project();
  const t = transcript(dir, REF_SESSION);
  assert.strictEqual(decide({ root: dir, sessionId: 's', transcriptPath: transcript(dir, '{"content":"unrelated work"}\n'), env: {} }).block, false, 'another kind of session');
  const plain = project({ ref: false });
  assert.strictEqual(decide({ root: plain, sessionId: 's', transcriptPath: transcript(plain, REF_SESSION), env: {} }).block, false, 'a project with no .eccode/ref');
  assert.strictEqual(decide({ root: dir, sessionId: 's', transcriptPath: t, env: { ECCODE_HOOKS: 'off' } }).block, false);
  assert.strictEqual(decide({ root: dir, sessionId: 's', transcriptPath: t, env: { ECCODE_REF_STOP: 'off' } }).block, false);
  assert.ok(!fs.existsSync(path.join(dir, '.eccode', 'ref', '.stop-gate.json')), 'nothing is counted when nothing is refused');
});

test('it refuses at most 12 stops per session, then lets the session end with a note; a new session starts again', () => {
  const dir = project();
  const t = transcript(dir, REF_SESSION);
  for (let i = 1; i <= MAX; i++) {
    const d = decide({ root: dir, sessionId: 's1', transcriptPath: t, env: {} });
    assert.strictEqual(d.block, true, `stop ${i}`);
    assert.match(d.reason, new RegExp(`\\(Stop ${i} of ${MAX} refused`));
  }
  const last = decide({ root: dir, sessionId: 's1', transcriptPath: t, env: {} });
  assert.strictEqual(last.block, false);
  assert.match(last.note, /is not over after 12 refused stops/);
  assert.strictEqual(decide({ root: dir, sessionId: 's2', transcriptPath: t, env: {} }).block, true);
});

test('a build may stop when eccode ref next said it is over, or asked for the report and the report is there; a passed gate alone is not the end', async () => {
  const dir = project();
  const refDir = path.join(dir, '.eccode', 'ref');
  fs.writeFileSync(path.join(refDir, 'adapter.js'), "module.exports={product:['cat'],reference(input){return input;}};");
  fs.mkdirSync(path.join(refDir, 'cases', 'gen'), { recursive: true });
  fs.writeFileSync(path.join(refDir, 'cases', 'hand.jsonl'), [0, 1, 2].map((i) => JSON.stringify({ input: `select upper('${i}')` })).join('\n') + '\n');
  for (const f of ['a', 'b', 'c']) fs.writeFileSync(path.join(refDir, 'cases', 'gen', `${f}.jsonl`), Array.from({ length: 700 }, (_, i) => JSON.stringify({ input: `select upper('${f}${i}')` })).join('\n') + '\n');
  const t = transcript(dir, REF_SESSION);
  assert.strictEqual(decide({ root: dir, sessionId: 's1', transcriptPath: t, env: {} }).block, true, 'cases not run yet');
  const r = await require('../lib/refrun').run(dir);
  assert.strictEqual(r.code, 0, r.lines.join('\n'));
  const passed = decide({ root: dir, sessionId: 's1', transcriptPath: t, env: {} });
  assert.strictEqual(passed.block, true, 'the gate passes, but the second round and the report are not done');
  assert.match(passed.reason, /Step 6 of 6: passed \(the second round and the report are still to do\)\./);
  fs.writeFileSync(path.join(refDir, 'next.json'), JSON.stringify({ report: { asked: true } }));
  assert.strictEqual(decide({ root: dir, sessionId: 's1', transcriptPath: t, env: {} }).block, true, 'the report was asked for and is not written');
  fs.writeFileSync(path.join(refDir, 'ref-build-report.md'), '# Report\n');
  assert.deepStrictEqual(decide({ root: dir, sessionId: 's1', transcriptPath: t, env: {} }), { block: false });
  fs.rmSync(path.join(refDir, 'ref-build-report.md'));
  fs.writeFileSync(path.join(refDir, 'next.json'), JSON.stringify({ done: true }));
  assert.deepStrictEqual(decide({ root: dir, sessionId: 's1', transcriptPath: t, env: {} }), { block: false });
});

test('as a Stop hook it prints a block decision, and nothing for a session it does not gate; a bad input never traps the session', () => {
  const dir = project();
  const input = JSON.stringify({ session_id: 'abc', transcript_path: transcript(dir, REF_SESSION), cwd: dir, hook_event_name: 'Stop' });
  const env = { ...process.env, CLAUDE_PROJECT_DIR: '', ECCODE_HOOKS: '', ECCODE_REF_STOP: '' };
  const r = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env });
  assert.strictEqual(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.strictEqual(out.decision, 'block');
  assert.match(out.reason, /Step 2 of 6/);
  const other = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ session_id: 'abc', transcript_path: transcript(dir, '{}\n'), cwd: dir }), encoding: 'utf8', env });
  assert.deepStrictEqual([other.status, other.stdout], [0, '']);
  const bad = spawnSync(process.execPath, [HOOK], { input: 'not json', encoding: 'utf8', env });
  assert.deepStrictEqual([bad.status, bad.stdout], [0, '']);
  const off = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: { ...env, ECCODE_HOOKS: 'off' } });
  assert.deepStrictEqual([off.status, off.stdout], [0, '']);
});

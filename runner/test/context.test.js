'use strict';
// Context clearing (lib/context.js) and its use by the loop.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const context = require('../lib/context');
const { runTask } = require('../lib/loop');
const fake = require('../lib/adapters/fake');
const { Shell, executor } = require('../lib/tools');

const call = (id, command) => ({ role: 'assistant', content: [{ type: 'text', text: 'next' }, { type: 'tool_use', id, name: 'bash', input: { command } }] });
const result = (id, content) => ({ role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] });

function conversation(n, size, cmd = (i) => `cat file${i}.js`) {
  const m = [{ role: 'user', content: 'TASK '.repeat(2000) }];
  for (let i = 0; i < n; i++) m.push(call(`c${i}`, cmd(i)), result(`c${i}`, `line of file ${i}\n`.repeat(size)));
  return m;
}

test('under the budget nothing is touched; with no budget nothing is ever touched', () => {
  const m = conversation(4, 100);
  const copy = JSON.stringify(m);
  assert.strictEqual(context.compact(m, { budgetChars: 1e6 }).cleared, 0);
  assert.strictEqual(context.compact(m, { budgetChars: 0 }).cleared, 0);
  assert.strictEqual(JSON.stringify(m), copy);
});

test('over the budget the oldest results are cut to their first lines, oldest first, down to the target', () => {
  const m = conversation(10, 300, (i) => `npm run check${i}`); // 10 command outputs of about 4,500 characters
  const before = context.historyChars(m);
  const r = context.compact(m, { budgetChars: 30000, targetChars: 20000, keepRecent: 6 });
  assert.ok(r.cleared >= 5 && r.after <= 20000 + 5000, JSON.stringify(r));
  assert.strictEqual(r.before, before);
  assert.strictEqual(context.historyChars(m), r.after);
  // The task, the model's own calls and the latest messages are whole.
  assert.strictEqual(m[0].content, 'TASK '.repeat(2000));
  for (const x of m) if (x.role === 'assistant') assert.match(x.content[1].input.command, /^npm run check\d$/);
  for (const x of m.slice(-6)) if (x.role === 'user') assert.ok(!/cleared to save context/.test(x.content[0].content));
  // A cut result keeps its start, says what happened and how to get the rest, and has no stray field.
  const first = m[2].content[0];
  assert.match(first.content, /^line of file 0\n/);
  assert.match(first.content, /more characters of this old result were cleared to save context\. The files are on disk/);
  assert.deepStrictEqual(Object.keys(first).sort(), ['content', 'tool_use_id', 'type']);
  // The oldest go first: the first result is cut, the newest eligible one may be whole.
  assert.ok(m[2].content[0].content.length < 1000);
});

test('a result already cut is not cut again; short results and errors stay as they are', () => {
  const m = conversation(10, 300, (i) => `npm run check${i}`);
  m.splice(3, 0, call('s', 'ls'), result('s', 'a.js\nb.js'));
  context.compact(m, { budgetChars: 30000, targetChars: 1000, keepRecent: 2 });
  const snapshot = JSON.stringify(m);
  const again = context.compact(m, { budgetChars: 1, targetChars: 0, keepRecent: 2 });
  assert.strictEqual(again.cleared, 0);
  assert.strictEqual(JSON.stringify(m), snapshot);
  assert.strictEqual(m[4].content[0].content, 'a.js\nb.js');
});

test('the loop clears old results before a turn, counts it, and the model still gets its latest result whole', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-ctx-')));
  for (let i = 0; i < 8; i++) fs.writeFileSync(path.join(root, `f${i}.txt`), `content of file ${i}\n`.repeat(200));
  const script = [...Array.from({ length: 8 }, (_, i) => fake.bash(`cat f${i}.txt`)), fake.say('DONE')];
  const adapter = fake.create({ script });
  const execute = executor({ root, shell: new Shell({ root, isolate: false, timeoutMs: 5000 }) });
  const events = [];
  const r = await runTask({ adapter, system: 's', task: 'Read the files.', execute, fuse: { maxCalls: 50, maxMs: 60000 }, contextBudget: 12000, log: (e) => events.push(e) });
  assert.strictEqual(r.stop, 'done');
  assert.ok(r.contextClears > 0);
  assert.ok(events.some((e) => e.type === 'context_cleared' && e.after < e.before));
  // What the model was sent at its last turn: the newest result whole, the oldest cut.
  const last = adapter.requests.at(-1).messages;
  assert.match(last.at(-1).content[0].content, /^(content of file 7\n){200}/);
  assert.match(last[2].content[0].content, /cleared to save context/);
  assert.ok(context.historyChars(last) < 8 * 4000);
  // The transcript still holds every result in full.
  assert.ok(events.filter((e) => e.type === 'tool').every((e) => e.output.length >= 3600));
  // Without a budget the same run sends everything every time.
  const plain = fake.create({ script });
  const p = await runTask({ adapter: plain, system: 's', task: 'Read the files.', execute, fuse: { maxCalls: 50, maxMs: 60000 } });
  assert.strictEqual(p.contextClears, 0);
  assert.ok(context.historyChars(plain.requests.at(-1).messages) > 8 * 3500);
});

test('a soft budget of tool calls: past it a result says to wrap up (once, then every 10 calls), the conversation is not cut, a gate refusal renews half', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-soft-')));
  const script = [fake.bash('echo 1'), fake.bash('echo 2'), fake.bash('echo 3'), fake.bash('echo 4'), fake.say('DONE'), fake.bash('echo 5'), fake.bash('echo 6'), fake.bash('echo 7'), fake.say('DONE again')];
  const adapter = fake.create({ script });
  const execute = executor({ root, shell: new Shell({ root, isolate: false, timeoutMs: 5000 }) });
  let refused = false;
  const r = await runTask({
    adapter, system: 's', task: 't', execute, fuse: { maxCalls: 50, maxMs: 60000 }, softCalls: 3,
    onDone: async () => (refused ? null : (refused = true, { message: 'Tests fail: fix them.', report: { rounds: 1 } })),
  });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.toolCalls, 7, 'nothing was cut');
  assert.strictEqual(r.softBudgetAt, 3);
  const sent = (i) => adapter.requests[i].messages.at(-1).content;
  assert.doesNotMatch(sent(2)[0].content, /Step budget/, 'the second result is plain');
  assert.match(sent(3)[0].content, /^3\n[\s\S]*Step budget: you have made 3 tool calls/, 'the third result carries the note');
  assert.doesNotMatch(sent(4)[0].content, /Step budget/, 'the note is not repeated on the next call (A53: once, then every 10)');
  // After the gate's refusal the model has ceil(3/2) = 2 more calls before the note returns.
  assert.doesNotMatch(sent(6)[0].content, /Step budget/);
  assert.match(sent(7)[0].content, /Step budget: you have made 6 tool calls/);
});

test('step budgets by kind of step', () => {
  const { softCallsFor, INTEGRATE_TASK, VERIFY_TASK } = require('../lib/pipeline');
  assert.deepStrictEqual(['spec', 'plan-fix1', 'merge-S3', 'integrate-W2', 'slice-S4', 'verify', 'fix'].map(softCallsFor), [20, 20, 15, 20, 45, 45, 45]);
  const t = INTEGRATE_TASK([{ id: 'S2', title: 'a', criteria: ['AC1'] }, { id: 'S3', title: 'b', criteria: ['AC2'] }], ['S1 "skeleton"']);
  assert.match(t, /make them one body/);
  assert.match(t, /at most five small edits\. Do not read the files only one slice changed; do not restyle, rename or refactor code that works/);
  assert.match(t, /An independent tester checks every acceptance criterion of these slices right after you/);
  assert.match(VERIFY_TASK, /at most six/);
});

test('old reasoning goes first: dropped from old turns before any result is cut, kept in the latest turns', () => {
  const think = (i) => ({ type: 'reasoning', text: `thinking about step ${i} `.repeat(150) }); // about 3,400 characters
  const m = [{ role: 'user', content: 'TASK' }];
  for (let i = 0; i < 8; i++) {
    m.push({ role: 'assistant', content: [think(i), { type: 'tool_use', id: `c${i}`, name: 'bash', input: { command: `cat f${i}` } }] });
    m.push(result(`c${i}`, `out ${i}\n`.repeat(150))); // about 900 characters: clearable, but small
  }
  const r = context.compact(m, { budgetChars: 20000, targetChars: 18000, keepRecent: 6 });
  assert.strictEqual(r.reasoning, 5, 'the five old turns lose their reasoning');
  assert.strictEqual(r.cleared, 0, 'that was enough: no result is cut');
  assert.ok(r.after <= 18000 && r.after === context.historyChars(m));
  for (const x of m.slice(1, -6)) if (x.role === 'assistant') assert.deepStrictEqual(x.content.map((b) => b.type), ['tool_use']);
  for (const x of m.slice(-6)) if (x.role === 'assistant') assert.deepStrictEqual(x.content.map((b) => b.type), ['reasoning', 'tool_use']);
  // A turn that is only reasoning keeps it (an empty assistant message is not valid).
  const only = [{ role: 'user', content: 'TASK' }, { role: 'assistant', content: [think(0)] }, { role: 'user', content: 'go on' }, ...m.slice(1)];
  context.compact(only, { budgetChars: 1000, targetChars: 0, keepRecent: 2 });
  assert.deepStrictEqual(only[1].content.map((b) => b.type), ['reasoning']);
});

test('a hard budget behind the soft one: calls past it are refused, and after three refused turns the step ends through its gate', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-hard-')));
  fs.writeFileSync(path.join(root, 'ran.txt'), '');
  // A model that never stops calling tools.
  const script = Array.from({ length: 12 }, (_, i) => fake.bash(`echo ${i} >> ran.txt`));
  const execute = executor({ root, shell: new Shell({ root, isolate: false, timeoutMs: 5000 }) });
  const gated = [];
  const adapter = fake.create({ script });
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: { maxCalls: 50, maxMs: 60000 }, softCalls: 2, hardCalls: 4, onDone: async (text) => { gated.push(text); return { report: { rounds: 1, resolved: true } }; } });
  assert.strictEqual(r.stop, 'budget_calls');
  assert.strictEqual(r.toolCalls, 4, 'four calls ran');
  assert.strictEqual(fs.readFileSync(path.join(root, 'ran.txt'), 'utf8'), '0\n1\n2\n3\n', 'the refused calls did nothing');
  assert.strictEqual(r.hardBudgetAt, 4);
  assert.strictEqual(r.turns, 7, 'four turns that ran, three refused');
  assert.match(adapter.requests[5].messages.at(-1).content[0].content, /Not run: this step has used its whole budget of tool calls\. Reply DONE now/);
  assert.deepStrictEqual(gated, ['DONE (the step used its budget of tool calls)'], 'the gate still ran, once');
  assert.deepStrictEqual(r.gate, { rounds: 1, resolved: true });

  // A gate that refuses gives the model half the budget again to fix what it found.
  fs.writeFileSync(path.join(root, 'ran.txt'), '');
  let first = true;
  const again = await runTask({ adapter: fake.create({ script: [...script.slice(0, 7), fake.bash('echo fix >> ran.txt'), fake.say('DONE')] }), system: 's', task: 't', execute, fuse: { maxCalls: 50, maxMs: 60000 }, softCalls: 2, hardCalls: 4, onDone: async () => (first ? (first = false, { message: 'A test fails: fix it.', report: { rounds: 1 } }) : null) });
  assert.strictEqual(again.stop, 'done');
  assert.strictEqual(again.toolCalls, 5, 'four calls, then one more after the gate asked for a fix');
  assert.match(fs.readFileSync(path.join(root, 'ran.txt'), 'utf8'), /fix\n$/);
});

test('a done gate that cannot run (its call refused) ends the step as an API error instead of crashing the run', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-gateerr-')));
  const execute = executor({ root, shell: new Shell({ root, isolate: false, timeoutMs: 5000 }) });
  const events = [];
  const r = await runTask({
    adapter: fake.create({ script: [fake.bash('echo hi'), fake.say('DONE')] }), system: 's', task: 't', execute, fuse: { maxCalls: 50, maxMs: 60000 }, log: (e) => events.push(e),
    onDone: async () => { const e = new Error('402: {"error":{"code":"insufficient_quota"}}'); e.status = 402; throw e; },
  });
  assert.strictEqual(r.stop, 'api_error');
  assert.strictEqual(r.error.status, 402);
  assert.match(r.error.message, /insufficient_quota/);
  assert.ok(events.some((e) => e.type === 'gate_error'));
  assert.ok(events.some((e) => e.type === 'end' && e.stop === 'api_error'), 'the run ends in the ordinary way');
});

test('what a call read: plain reads of files, not commands that run or change things', () => {
  const bash = (command) => ({ name: 'bash', input: { command } });
  assert.deepStrictEqual(context.readsOf(bash('cat routes/orders.js')), ['routes/orders.js']);
  assert.deepStrictEqual(context.readsOf(bash("cd /repo && sed -n '40,100p' routes/orders.js; head -20 views/order.pug")), ['routes/orders.js', 'views/order.pug']);
  assert.deepStrictEqual(context.readsOf({ name: 'str_replace_based_edit_tool', input: { command: 'view', path: 'libs/auth.js' } }), ['libs/auth.js']);
  assert.strictEqual(context.readsOf({ name: 'str_replace_based_edit_tool', input: { command: 'str_replace', path: 'libs/auth.js' } }), null);
  assert.strictEqual(context.readsOf(bash('node index.js & sleep 1; curl -s localhost:3000/; cat server.log')), null, 'a run is not a read');
  assert.strictEqual(context.readsOf(bash('cat a.js > b.js')), null, 'a write is not a read');
  assert.strictEqual(context.readsOf(bash('ls -la; grep -rn TODO .')), null);
  assert.strictEqual(context.readsOf(null), null);
});

test('clearing order: a read made again since goes first, then command outputs, and the files being worked on last', () => {
  const big = (label) => `${label}\n`.repeat(400); // about 4,000 characters
  const m = [{ role: 'user', content: 'TASK' }];
  const add = (id, command, out) => m.push(call(id, command), result(id, out));
  add('r1', 'cat routes/orders.js', big('orders v1'));        // read again later: goes first
  add('r2', 'cat views/order.pug', big('order.pug'));          // the only copy: goes last
  add('t1', 'node index.js & sleep 1; curl -s localhost:3000/', big('test output 1'));
  add('r3', 'cat routes/orders.js', big('orders v2'));        // the newer copy
  add('t2', 'npm test', big('test output 2'));
  for (let i = 0; i < 3; i++) add(`k${i}`, `echo ${i}`, 'ok'); // the latest messages
  const text = (id) => m.find((x) => x.role === 'user' && Array.isArray(x.content) && x.content[0].tool_use_id === id).content[0].content;
  // A little over: only the superseded read goes.
  let r = context.compact(m, { budgetChars: 23000, targetChars: 20500, keepRecent: 6 });
  assert.strictEqual(r.cleared, 1);
  assert.match(text('r1'), /you read this again later, and that newer copy is below/);
  for (const id of ['r2', 't1', 'r3', 't2']) assert.ok(text(id).length > 3500, `${id} is whole`);
  // More over: the command outputs go next, oldest first; both files stay.
  r = context.compact(m, { budgetChars: 15000, targetChars: 10000, keepRecent: 6 });
  assert.strictEqual(r.cleared, 2);
  assert.match(text('t1'), /cleared to save context/);
  assert.match(text('t2'), /cleared to save context/);
  assert.ok(text('r2').length > 3500 && text('r3').length > 3500, 'the files being worked on are still whole');
  // Still over: only now the files, oldest first.
  r = context.compact(m, { budgetChars: 8000, targetChars: 6500, keepRecent: 6 });
  assert.strictEqual(r.cleared, 1);
  assert.match(text('r2'), /cleared to save context/);
  assert.ok(text('r3').length > 3500);
});

test('the only copy of a file is cut only while the history is over the budget itself, not down to the target (A39)', () => {
  // Ten files read once each, about 4,500 characters each: 45,000 in all.
  const m = conversation(10, 300);
  const r = context.compact(m, { budgetChars: 30000, targetChars: 10000, keepRecent: 2 });
  assert.ok(r.after <= 30000, JSON.stringify(r));
  assert.ok(r.after > 30000 - 5000, `stops as soon as it is under the budget, far above the target: ${JSON.stringify(r)}`);
  const whole = m.filter((x) => x.role === 'user' && Array.isArray(x.content) && !/cleared/.test(x.content[0].content)).length;
  assert.ok(whole >= 6, `most files are still whole: ${whole}`);
  // Command outputs in the same place go down to the target.
  const c = conversation(10, 300, (i) => `npm run check${i}`);
  assert.ok(context.compact(c, { budgetChars: 30000, targetChars: 10000, keepRecent: 2 }).after <= 15000);
});

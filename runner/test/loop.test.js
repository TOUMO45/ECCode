'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runTask } = require('../lib/loop');
const { getConfig, AUTO_REPLY } = require('../lib/configs');
const fake = require('../lib/adapters/fake');
const { Shell, executor } = require('../lib/tools');
const ledger = require('../lib/ledger');
const { costOf } = require('../lib/pricing');

const FUSE = { maxCalls: 150, maxMs: 60 * 60000 };

function setup(script, opts = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-l-')));
  fs.writeFileSync(path.join(root, 'calc.py'), 'def add(a, b):\n    return a - b\n');
  const adapter = fake.create({ script, costPerTurn: opts.costPerTurn || 0 });
  const execute = executor({ root, shell: new Shell({ root, isolate: false, timeoutMs: 5000 }) });
  return { root, adapter, execute };
}

test('a scripted model fixes a bug through real tools and says DONE', async () => {
  const { root, adapter, execute } = setup([
    fake.bash('cat calc.py'),
    fake.edit({ command: 'str_replace', path: 'calc.py', old_str: 'a - b', new_str: 'a + b' }),
    fake.bash('python3 -c "import calc; print(calc.add(2, 3))"'),
    fake.say('DONE: add now adds.'),
  ]);
  const r = await runTask({ adapter, system: getConfig('free').system(root), task: 'Fix add.', execute, fuse: FUSE });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.toolCalls, 3);
  assert.strictEqual(r.turns, 4);
  assert.match(fs.readFileSync(path.join(root, 'calc.py'), 'utf8'), /a \+ b/);
  // The model saw the real output of its test command.
  const last = adapter.requests[3].messages.at(-1).content[0];
  assert.strictEqual(last.type, 'tool_result');
  assert.match(last.content, /^5/);
  assert.strictEqual(r.usage.input_tokens, 40);
});

test('the conversation is append-only: assistant content goes back unchanged (thinking blocks included)', async () => {
  const thinking = { type: 'thinking', thinking: '', signature: 'sig-abc' };
  const { root, adapter, execute } = setup([
    { content: [thinking, { type: 'tool_use', id: 'toolu_t1', name: 'bash', input: { command: 'true' } }], stop_reason: 'tool_use' },
    fake.say('DONE'),
  ]);
  await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE });
  const sent = adapter.requests[1].messages;
  assert.deepStrictEqual(sent[1], { role: 'assistant', content: [thinking, { type: 'tool_use', id: 'toolu_t1', name: 'bash', input: { command: 'true' } }] });
  assert.strictEqual(sent[2].content[0].tool_use_id, 'toolu_t1');
});

test('a malformed call is answered with an error and the run continues', async () => {
  const { adapter, execute } = setup([fake.call('bash', { cmd: 'ls' }), fake.call('nonexistent', {}), fake.say('DONE')]);
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.malformedCalls, 2);
  assert.strictEqual(r.toolErrors, 2);
  assert.strictEqual(adapter.requests[1].messages.at(-1).content[0].is_error, true);
});

test('a model that stops without DONE gets the fixed reply, counted, then may finish', async () => {
  const { adapter, execute } = setup([fake.say('Should I also update the docs?'), fake.say('DONE, docs left as they were.')]);
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.autoReplies, 1);
  assert.deepStrictEqual(r.questions, ['Should I also update the docs?']);
  assert.strictEqual(adapter.requests[1].messages.at(-1).content, AUTO_REPLY);
});

test('after maxAutoReplies replies without DONE the run ends as quit', async () => {
  const { adapter, execute } = setup([fake.say('?'), fake.say('?'), fake.say('?'), fake.say('I give up.')]);
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE, maxAutoReplies: 3 });
  assert.strictEqual(r.stop, 'quit');
  assert.strictEqual(r.autoReplies, 3);
});

test('a reply cut off at the output limit, or an empty one, gets a neutral continue, not the auto-reply', async () => {
  const cut = { content: [{ type: 'reasoning', text: 'thinking...' }], stop_reason: 'max_tokens' };
  const empty = { content: [], stop_reason: 'end_turn' };
  const { adapter, execute } = setup([cut, empty, fake.say('DONE')]);
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE });
  assert.strictEqual(r.stop, 'done');
  assert.strictEqual(r.truncations, 1);
  assert.strictEqual(r.emptyReplies, 1);
  assert.strictEqual(r.autoReplies, 0);
  assert.match(adapter.requests[1].messages.at(-1).content, /cut off at the output length limit/);
  assert.match(adapter.requests[2].messages.at(-1).content, /was empty/);
});

test('continues are bounded: after maxContinues the run stops as truncated or empty', async () => {
  const cut = { content: [], stop_reason: 'max_tokens' };
  const { adapter, execute } = setup(Array.from({ length: 10 }, () => cut));
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE, maxContinues: 3 });
  assert.strictEqual(r.stop, 'truncated');
  assert.strictEqual(r.truncations, 4);
});

test('the tool-call fuse stops the run and is reported', async () => {
  const steps = Array.from({ length: 10 }, () => fake.bash('true'));
  const { adapter, execute } = setup(steps);
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: { maxCalls: 4, maxMs: 60000 } });
  assert.strictEqual(r.stop, 'fuse_calls');
  assert.strictEqual(r.toolCalls, 4);
});

test('the wall-clock fuse stops the run', async () => {
  let t = 0;
  const now = () => t;
  const steps = Array.from({ length: 10 }, () => (req) => { t += 30000; return fake.bash('true'); });
  const { adapter, execute } = setup(steps);
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: { maxCalls: 150, maxMs: 60000 }, now });
  assert.strictEqual(r.stop, 'fuse_time');
});

test('a call cut off at the output limit is not run', async () => {
  const cut = { content: [{ type: 'tool_use', id: 'toolu_cut', name: 'bash', input: { command: 'touch SHOULD_NOT_EXIST' } }], stop_reason: 'max_tokens' };
  const { root, adapter, execute } = setup([cut, fake.say('DONE')]);
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE });
  assert.strictEqual(r.stop, 'done');
  assert.ok(!fs.existsSync(path.join(root, 'SHOULD_NOT_EXIST')));
  assert.match(adapter.requests[1].messages.at(-1).content[0].content, /output token limit/);
});

test('a refusal ends the run and keeps its details', async () => {
  const { adapter, execute } = setup([{ content: [], stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber' } }]);
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE });
  assert.strictEqual(r.stop, 'refusal');
  assert.strictEqual(r.refusal.category, 'cyber');
});

test('a provider failure ends the run as api_error, with no secret in the record', async () => {
  const { adapter, execute } = setup([]);
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE });
  assert.strictEqual(r.stop, 'api_error');
  assert.match(r.error.message, /exhausted/);
});

test('the spending ceiling stops a running run', async () => {
  const steps = Array.from({ length: 10 }, () => fake.bash('true'));
  const { adapter, execute } = setup(steps, { costPerTurn: 1 });
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE, budget: { spentBefore: 7, ceilingUsd: 10 } });
  assert.strictEqual(r.stop, 'ceiling');
  assert.ok(r.costUsd >= 3 && r.costUsd < 5);
});

test('the token ceiling stops a running run, and the ledger refuses a start at 80% of it', async () => {
  const steps = Array.from({ length: 10 }, () => fake.bash('true'));
  const { adapter, execute } = setup(steps); // each response reports 15 tokens
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE, budget: { spentBefore: 0, ceilingUsd: null, tokensBefore: 70, ceilingTokens: 100 } });
  assert.strictEqual(r.stop, 'ceiling');
  assert.strictEqual(r.tokens, 30);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-ledger-')), 'spend.jsonl');
  ledger.record(file, { run: 'a', costUsd: 0, tokens: 50 });
  ledger.record(file, { run: 'a', costUsd: 0, tokens: 79 });
  assert.strictEqual(ledger.spentTokens(file), 79);
  assert.strictEqual(ledger.canStart(file, null, 100).ok, true);
  ledger.record(file, { run: 'b', costUsd: 0, tokens: 1 });
  const g = ledger.canStart(file, null, 100);
  assert.strictEqual(g.ok, false);
  assert.strictEqual(g.over, 'tokens');
});

test('ledger: one run counts once; no run starts at 80% of the ceiling', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-ledger-')), 'spend.jsonl');
  ledger.record(file, { run: 'a', costUsd: 1 });
  ledger.record(file, { run: 'a', costUsd: 3 });
  ledger.record(file, { run: 'b', costUsd: 4 });
  assert.strictEqual(ledger.spent(file), 7);
  assert.strictEqual(ledger.canStart(file, 10).ok, true);
  ledger.record(file, { run: 'c', costUsd: 1 });
  assert.strictEqual(ledger.canStart(file, 10).ok, false);
});

test('pricing: Haiku 5.5 bills long prompts at the higher rate; unknown models have no price', () => {
  const short = costOf('claude-haiku-5-5', { input_tokens: 1e6 / 10, output_tokens: 0 });
  assert.ok(Math.abs(short - 0.01) < 1e-9);
  const long = costOf('claude-haiku-5-5', { input_tokens: 200000, output_tokens: 1000 });
  assert.ok(Math.abs(long - (200000 * 0.5 + 1000 * 2.5) / 1e6) < 1e-9);
  assert.strictEqual(costOf('some-other-model', { input_tokens: 1 }), null);
});

test('GUIDED is SENIOR\'s method as text only; SENIOR adds the gate; unknown configurations are an explicit error', () => {
  const g = getConfig('guided');
  const s = getConfig('senior');
  assert.deepStrictEqual(g.mechanisms, []);
  assert.ok(!g.gate);
  assert.ok(s.gate);
  assert.match(g.system('/r'), /copying every name/);
  assert.doesNotMatch(g.system('/r'), /independent tester/, 'GUIDED is not told about a gate it does not have');
  assert.match(s.system('/r'), /independent tester/);
  const gate = getConfig('gate');
  assert.ok(gate.gate, 'GATE has the done gate');
  assert.strictEqual(gate.system('/r'), getConfig('free').system('/r'), 'and FREE\'s words, no method');
  assert.throws(() => getConfig('eccode'), /not wired/);
  assert.throws(() => getConfig('bogus'), /unknown configuration/);
});

test('the anthropic adapter refuses models it was not written for', () => {
  const { create } = require('../lib/adapters/anthropic');
  assert.throws(() => create({ model: 'gpt-x', client: {} }), /does not support/);
  const a = create({ model: 'claude-haiku-5-5', client: {} });
  assert.deepStrictEqual(a.tools.map((t) => t.type), ['bash_20250124', 'text_editor_20250728']);
});

test('A53: a model whose tool calls keep being cut off stops after maxContinues, through its done gate', async () => {
  const cut = () => ({ ...fake.edit({ command: 'create', path: 'big.js', file_text: 'x' }), stop_reason: 'max_tokens' });
  const { adapter, execute } = setup(Array.from({ length: 20 }, cut));
  let gated = 0;
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE, maxContinues: 3, onDone: async () => { gated += 1; return {}; } });
  assert.strictEqual(r.stop, 'truncated');
  assert.strictEqual(r.toolCalls, 0);
  assert.strictEqual(r.turns, 4);
  assert.strictEqual(gated, 1, 'the done gate ran once');
});

test('A53: a step that gives up without DONE meets its done gate, and a refusal sends it back', async () => {
  const { adapter, execute } = setup([fake.say('I cannot go on.'), fake.bash('echo fixed'), fake.say('DONE')]);
  const seen = [];
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE, maxAutoReplies: 0, onDone: async (text) => { seen.push(text); return seen.length === 1 ? { message: 'Not done: the earlier check fails.' } : {}; } });
  assert.strictEqual(r.stop, 'done');
  assert.match(seen[0], /the step ended: quit/);
  assert.strictEqual(r.toolCalls, 1);
});

test('A53: past the soft budget the wrap-up note is added once, then every 10 calls', async () => {
  const { adapter, execute } = setup([...Array.from({ length: 14 }, () => fake.bash('true')), fake.say('DONE')]);
  const r = await runTask({ adapter, system: 's', task: 't', execute, fuse: FUSE, softCalls: 2 });
  assert.strictEqual(r.stop, 'done');
  const notes = adapter.requests.at(-1).messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === 'tool_result' && /Step budget/.test(b.content));
  assert.strictEqual(notes.length, 2);
});

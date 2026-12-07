'use strict';
// ccrouter: Claude Code's Anthropic requests -> chat completions, with the ledger's ceilings (A87).
// Every test talks to a local fake chat server: no model, no tokens.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const router = require('../lib/ccrouter');
const sandbox = require('../lib/sandbox');

/** A fake OpenAI-format server: answers each POST with the next scripted reply, records requests. */
async function fakeChat(script) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; }).on('end', () => {
      const body = JSON.parse(raw || '{}');
      seen.push({ url: req.url, headers: req.headers, body });
      const next = script.shift() || { status: 500, error: 'script ended' };
      if (next.status && next.status !== 200) { res.writeHead(next.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: next.error } })); }
      // Streamed, as the adapter asks for (stream: true, include_usage).
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const chunk = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      const delta = {};
      if (next.reasoning) delta.reasoning = next.reasoning;
      if (next.details) delta.reasoning_details = next.details;
      if (next.text) delta.content = next.text;
      if (next.calls) delta.tool_calls = next.calls.map((c, i) => ({ index: i, id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } }));
      chunk({ model: body.model, provider: 'FakeServer', choices: [{ index: 0, delta }] });
      chunk({ choices: [{ index: 0, delta: {}, finish_reason: next.calls ? 'tool_calls' : 'stop' }] });
      chunk({ choices: [], usage: { prompt_tokens: next.inTok || 100, completion_tokens: next.outTok || 10, prompt_tokens_details: { cached_tokens: next.cached || 0 }, ...(next.cost !== undefined ? { cost: next.cost } : {}) } });
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { seen, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((r) => server.close(r)) };
}

function dirs() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ccr-'));
  return { d, file: path.join(d, 'ledger.jsonl'), log: path.join(d, 'router.jsonl'), stop: path.join(d, 'STOP') };
}

async function startRouter(fake, t, extra = {}) {
  const r = await router.start({
    upstream: { provider: 'openrouter', baseUrl: fake.url, model: 'z-ai/glm-5.3-flash', prices: { input: 0.15, output: 0.5 }, extraBody: { provider: { quantizations: ['fp8', 'bf16'] } }, ...(extra.upstream || {}) },
    ledger: { file: t.file, run: 'cc-test', config: 'cc-wb', ceilingUsd: 15, ceilingTokens: 0, runMaxTokens: 0, runMaxUsd: 0, ...(extra.ledger || {}) },
    logFile: t.log,
    stopFile: t.stop,
    adapterOptions: { sleep: async () => {}, maxRetries: 1, ...(extra.adapterOptions || {}) },
  });
  return r;
}

/** POST /v1/messages as Claude Code does (streamed), and rebuild the message from the events. */
async function ask(port, body, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${port}/v1/messages?beta=true`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'client-secret-value', authorization: 'Bearer client-oauth-token', ...headers }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!body.stream || !res.headers.get('content-type').includes('event-stream')) return { status: res.status, json: JSON.parse(text) };
  const evs = text.split('\n\n').filter(Boolean).map((chunk) => {
    const ev = (chunk.match(/^event: (.*)$/m) || [])[1];
    const data = JSON.parse((chunk.match(/^data: (.*)$/m) || [])[1]);
    return { ev, data };
  });
  let msg = null;
  for (const { ev, data } of evs) {
    if (ev === 'message_start') msg = { ...data.message, content: [] };
    if (ev === 'content_block_start') msg.content[data.index] = { ...data.content_block, _json: '' };
    if (ev === 'content_block_delta') {
      const b = msg.content[data.index];
      if (data.delta.type === 'text_delta') b.text += data.delta.text;
      if (data.delta.type === 'thinking_delta') b.thinking += data.delta.thinking;
      if (data.delta.type === 'signature_delta') b.signature = data.delta.signature;
      if (data.delta.type === 'input_json_delta') b._json += data.delta.partial_json;
    }
    if (ev === 'content_block_stop') { const b = msg.content[data.index]; if (b.type === 'tool_use') b.input = JSON.parse(b._json); delete b._json; }
    if (ev === 'message_delta') { msg.stop_reason = data.delta.stop_reason; msg.usage.output_tokens = data.usage.output_tokens; }
    if (ev === 'error') return { status: res.status, error: data.error, events: evs };
  }
  return { status: res.status, msg, events: evs.map((e) => e.ev) };
}

const TOOLS = [
  { name: 'Bash', description: 'Run a command', input_schema: { $schema: 'http://json-schema.org/draft-07/schema#', type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } },
  { type: 'web_search_20250305', name: 'web_search' },
];

test('a tool call and its result go through, with temperature 0, the model forced and no caller header', async () => {
  const t = dirs();
  const fake = await fakeChat([
    { reasoning: 'I should list files.', details: [{ type: 'reasoning.text', text: 'I should list files.' }], calls: [{ id: 'call_1', name: 'Bash', input: { command: 'ls' } }], inTok: 1000, outTok: 50, cached: 400, cost: 0.0002 },
    { text: 'Done: two files.', inTok: 1200, outTok: 20, cost: 0.0001 },
  ]);
  const r = await startRouter(fake, t);
  try {
    const first = await ask(r.port, { model: 'glm-weak', max_tokens: 32000, stream: true, temperature: 1, thinking: { type: 'adaptive' }, output_config: { effort: 'high' }, system: [{ type: 'text', text: 'You are Claude Code.' }, { type: 'text', text: 'Be brief.', cache_control: { type: 'ephemeral' } }], tools: TOOLS, messages: [{ role: 'user', content: [{ type: 'text', text: 'list the files', cache_control: { type: 'ephemeral' } }] }] });
    assert.strictEqual(first.status, 200);
    assert.deepStrictEqual(first.events.slice(0, 1).concat(first.events.slice(-2)), ['message_start', 'message_delta', 'message_stop']);
    assert.strictEqual(first.msg.stop_reason, 'tool_use');
    const [think, call] = first.msg.content;
    assert.strictEqual(think.type, 'thinking');
    assert.strictEqual(think.thinking, 'I should list files.');
    assert.deepStrictEqual(router.decodeSig(think.signature), [{ type: 'reasoning.text', text: 'I should list files.' }]);
    assert.deepStrictEqual({ type: call.type, id: call.id, name: call.name, input: call.input }, { type: 'tool_use', id: 'call_1', name: 'Bash', input: { command: 'ls' } });
    assert.deepStrictEqual(first.msg.usage, { input_tokens: 600, cache_read_input_tokens: 400, cache_creation_input_tokens: 0, output_tokens: 50 });

    const up = fake.seen[0];
    assert.strictEqual(up.body.model, 'z-ai/glm-5.3-flash', 'the model is forced');
    assert.strictEqual(up.body.temperature, 0, 'temperature 0 is forced');
    assert.strictEqual(up.body.stream, true);
    assert.deepStrictEqual(up.body.provider, { quantizations: ['fp8', 'bf16'] }, 'the provider preferences go out');
    assert.deepStrictEqual(up.body.usage, { include: true }, 'OpenRouter reports each charge');
    assert.strictEqual(up.body.messages[0].role, 'system');
    assert.strictEqual(up.body.messages[0].content, 'You are Claude Code.\n\nBe brief.');
    assert.strictEqual(up.body.tools.length, 1, 'server tools are left out');
    assert.strictEqual(up.body.tools[0].function.parameters.$schema, undefined);
    assert.ok(!('thinking' in up.body) && !('output_config' in up.body), 'Anthropic-only fields stay here');
    const sent = JSON.stringify(up.headers);
    assert.ok(!sent.includes('client-secret-value') && !sent.includes('client-oauth-token'), 'no caller header is forwarded');

    // Claude Code's next request: the thinking block, the call and its result.
    const second = await ask(r.port, { model: 'glm-weak', max_tokens: 32000, stream: true, thinking: { type: 'adaptive' }, system: 'You are Claude Code.', tools: TOOLS, messages: [
      { role: 'user', content: 'list the files' },
      { role: 'assistant', content: first.msg.content },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1', content: [{ type: 'text', text: 'a.js\nb.js' }] }, { type: 'text', text: '<system-reminder>x</system-reminder>' }] },
    ] });
    assert.strictEqual(second.msg.content[0].text, 'Done: two files.');
    const msgs = fake.seen[1].body.messages;
    const asst = msgs.find((m) => m.role === 'assistant');
    assert.deepStrictEqual(asst.tool_calls, [{ id: 'call_1', type: 'function', function: { name: 'Bash', arguments: '{"command":"ls"}' } }]);
    assert.deepStrictEqual(asst.reasoning_details, [{ type: 'reasoning.text', text: 'I should list files.' }], 'reasoning goes back to the model');
    const tool = msgs.find((m) => m.role === 'tool');
    assert.deepStrictEqual(tool, { role: 'tool', tool_call_id: 'call_1', content: 'a.js\nb.js' });
    assert.strictEqual(msgs[msgs.length - 1].content, '<system-reminder>x</system-reminder>');

    // The ledger holds this run's running totals; the log has one line per response.
    const rows = fs.readFileSync(t.file, 'utf8').trim().split('\n').map(JSON.parse);
    assert.strictEqual(rows.length, 2);
    assert.deepStrictEqual({ run: rows[1].run, tokens: rows[1].tokens, requests: rows[1].requests }, { run: 'cc-test', tokens: 1050 + 1220, requests: 2 });
    assert.ok(Math.abs(rows[1].costUsd - 0.0003) < 1e-12, 'the provider\'s own charge is counted');
    const log = fs.readFileSync(t.log, 'utf8').trim().split('\n').map(JSON.parse);
    assert.deepStrictEqual(log.map((l) => [l.served_by, l.tools]), [['FakeServer', ['Bash']], ['FakeServer', []]]);
  } finally { await r.close(); await fake.close(); }
});

test('without a thinking request, no thinking block; a non-streamed request gets one JSON message', async () => {
  const t = dirs();
  const fake = await fakeChat([{ reasoning: 'hmm', text: 'title: build' }]);
  const r = await startRouter(fake, t);
  try {
    const out = await ask(r.port, { model: 'glm-weak', max_tokens: 100, messages: [{ role: 'user', content: 'name this' }] });
    assert.strictEqual(out.status, 200);
    assert.deepStrictEqual(out.json.content, [{ type: 'text', text: 'title: build' }]);
    assert.strictEqual(fake.seen[0].body.tools, undefined, 'no empty tool list goes out');
    const count = await fetch(`http://127.0.0.1:${r.port}/v1/messages/count_tokens`, { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: 'x'.repeat(350) }] }) });
    assert.ok((await count.json()).input_tokens > 90);
    const other = await fetch(`http://127.0.0.1:${r.port}/v1/code/agent-proxy/ca-cert`);
    assert.strictEqual(other.status, 404);
  } finally { await r.close(); await fake.close(); }
});

test('a build past its ceiling is refused with a stop file, before any upstream call', async () => {
  const t = dirs();
  const fake = await fakeChat([{ text: 'one', inTok: 900, outTok: 100 }, { text: 'two' }]);
  const r = await startRouter(fake, t, { ledger: { runMaxTokens: 1000 } });
  try {
    const one = await ask(r.port, { model: 'm', max_tokens: 10, stream: true, messages: [{ role: 'user', content: 'a' }] });
    assert.strictEqual(one.msg.content[0].text, 'one');
    const two = await ask(r.port, { model: 'm', max_tokens: 10, stream: true, messages: [{ role: 'user', content: 'b' }] });
    assert.strictEqual(two.status, 400);
    assert.match(two.json.error.message, /this build's token ceiling \(1000 of 1000\)/);
    assert.strictEqual(fake.seen.length, 1, 'the refused request never reached the server');
    assert.match(fs.readFileSync(t.stop, 'utf8'), /^budget:/);
  } finally { await r.close(); await fake.close(); }
  // A restarted router continues the run's totals from the ledger, and the ledger-wide ceiling holds.
  const fake2 = await fakeChat([{ text: 'never' }]);
  const r2 = await startRouter(fake2, t, { ledger: { ceilingUsd: 0, ceilingTokens: 1000 } });
  try {
    assert.strictEqual(r2.stats().tokens, 1000);
    const three = await ask(r2.port, { model: 'm', max_tokens: 10, messages: [{ role: 'user', content: 'c' }] });
    assert.match(three.json.error.message, /the ledger's token ceiling/);
    assert.strictEqual(fake2.seen.length, 0);
  } finally { await r2.close(); await fake2.close(); }
});

test('no credit (402) stops the build; a failing server is reported as overloaded, so Claude Code retries', async () => {
  const t = dirs();
  const fake = await fakeChat([{ status: 402, error: 'Insufficient credits' }]);
  const r = await startRouter(fake, t);
  try {
    const out = await ask(r.port, { model: 'm', max_tokens: 10, stream: true, messages: [{ role: 'user', content: 'a' }] });
    assert.strictEqual(out.error.type, 'invalid_request_error');
    assert.match(out.error.message, /payment/);
    assert.match(fs.readFileSync(t.stop, 'utf8'), /^payment:/);
  } finally { await r.close(); await fake.close(); }
  const t2 = dirs();
  const bad = await fakeChat([{ status: 500, error: 'boom' }, { status: 500, error: 'boom' }, { status: 500, error: 'boom' }]);
  const r2 = await startRouter(bad, t2);
  try {
    const out = await ask(r2.port, { model: 'm', max_tokens: 10, messages: [{ role: 'user', content: 'a' }] });
    assert.strictEqual(out.status, 529);
    assert.strictEqual(out.json.error.type, 'overloaded_error');
    assert.ok(!fs.existsSync(t2.stop), 'a server failure is not a budget stop');
  } finally { await r2.close(); await bad.close(); }
});

test('a context overflow is named "prompt is too long", so Claude Code compacts; another refusal is a plain 400', async () => {
  const t = dirs();
  const fake = await fakeChat([
    { status: 400, error: "This endpoint's maximum context length is 131072 tokens. However, you requested about 140000 tokens." },
    { status: 400, error: 'tools[3].function.parameters: invalid schema' },
  ]);
  const r = await startRouter(fake, t);
  try {
    const a = await ask(r.port, { model: 'm', max_tokens: 10, messages: [{ role: 'user', content: 'a' }] });
    assert.strictEqual(a.status, 400);
    assert.strictEqual(a.json.error.type, 'invalid_request_error');
    assert.match(a.json.error.message, /^prompt is too long/);
    const b = await ask(r.port, { model: 'm', max_tokens: 10, stream: true, messages: [{ role: 'user', content: 'a' }] });
    assert.strictEqual(b.error.type, 'invalid_request_error');
    assert.match(b.error.message, /refused the request: 400/);
    assert.ok(!fs.existsSync(t.stop), 'neither is a budget stop');
  } finally { await r.close(); await fake.close(); }
});

test('A87 a system message inside the conversation is never sent as the model\'s own turn; the billing line is dropped', async () => {
  const { splitSystem, systemText } = router;
  assert.strictEqual(systemText([{ type: 'text', text: 'x-anthropic-billing-header: cc_version=1' }, { type: 'text', text: 'You are Claude Code.' }]), 'You are Claude Code.');
  const { extra, rest } = splitSystem([
    { role: 'user', content: 'hi' },
    { role: 'system', content: [{ type: 'text', text: '# Environment\ncwd /w' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
    { role: 'system', content: 'later note' },
    { role: 'user', content: 'go' },
  ]);
  assert.deepStrictEqual(extra, ['# Environment\ncwd /w']);
  assert.deepStrictEqual(rest.map((m) => m.role), ['user', 'assistant', 'user', 'user']);
  assert.match(rest[2].content[0].text, /^<system-reminder>\nlater note/);
  // Through the router: the environment joins the system prompt, and no assistant turn carries it.
  const t = dirs();
  const fake = await fakeChat([{ text: 'hello' }]);
  const r = await startRouter(fake, t);
  try {
    await ask(r.port, { model: 'm', max_tokens: 10, system: [{ type: 'text', text: 'x-anthropic-billing-header: cc' }, { type: 'text', text: 'SYS' }], messages: [{ role: 'user', content: 'hi' }, { role: 'system', content: [{ type: 'text', text: '# Environment' }] }] });
    const sent = fake.seen[0].body.messages;
    assert.strictEqual(sent[0].role, 'system');
    assert.strictEqual(sent[0].content, 'SYS\n\n# Environment');
    assert.deepStrictEqual(sent.map((m) => m.role), ['system', 'user']);
  } finally { await r.close(); await fake.close(); }
});

test('the agent shell drops secrets that the old filter missed, and keeps git config keys', () => {
  const env = sandbox.agentEnv({ PATH: '/usr/bin', AWS_ACCESS_KEY_ID: 'a', ECCODE_SEED_KEY: 'b', GH_TOKEN: 'c', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'credential.interactive', GIT_CONFIG_VALUE_0: 'never' }, { home: '/h' });
  assert.deepStrictEqual(Object.keys(env).sort(), ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0', 'HOME', 'PATH']);
});

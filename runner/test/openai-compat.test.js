'use strict';
// The OpenAI-format adapter (DeepSeek and others) against a local server that
// speaks the chat-completions format: no network beyond 127.0.0.1, no cost.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const oc = require('../lib/adapters/openai-compat');
const { runTask } = require('../lib/loop');
const { Shell, executor } = require('../lib/tools');

const PRICES = { input: 0.28, cacheRead: 0.028, output: 0.42 };

function serve(handler) {
  return new Promise((resolve) => {
    const requests = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const parsed = body ? JSON.parse(body) : null;
        requests.push({ path: req.url, auth: req.headers.authorization, body: parsed });
        const { status = 200, json } = handler(parsed, requests.length, req.url);
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(json));
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, requests, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

const completion = (message, finish_reason, usage = { prompt_tokens: 100, completion_tokens: 20, prompt_cache_hit_tokens: 60, prompt_cache_miss_tokens: 40 }) => ({ json: { model: 'deepseek-test', choices: [{ index: 0, message: { role: 'assistant', ...message }, finish_reason }], usage } });
const toolCall = (id, name, args) => ({ id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } });

function repo() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-oc-')));
  fs.writeFileSync(path.join(root, 'calc.py'), 'def add(a, b):\n    return a - b\n');
  return root;
}

test('translation: tool calls, tool results and reasoning cross the format both ways', () => {
  const blocks = oc.fromChat(completion({ content: 'Looking.', reasoning_content: 'think', tool_calls: [toolCall('c1', 'bash', { command: 'ls' })] }, 'tool_calls').json);
  assert.strictEqual(blocks.stop_reason, 'tool_use');
  assert.deepStrictEqual(blocks.content.map((b) => b.type), ['reasoning', 'text', 'tool_use']);
  assert.deepStrictEqual(blocks.usage, { input_tokens: 40, cache_read_input_tokens: 60, cache_creation_input_tokens: 0, output_tokens: 20 });
  const msgs = oc.toChat('sys', [
    { role: 'user', content: 'task' },
    { role: 'assistant', content: blocks.content },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: 'a.py' }] },
  ], true);
  assert.deepStrictEqual(msgs.map((m) => m.role), ['system', 'user', 'assistant', 'tool']);
  assert.strictEqual(msgs[2].tool_calls[0].function.arguments, '{"command":"ls"}', 'arguments go back exactly as received');
  assert.strictEqual(msgs[2].reasoning_content, 'think');
  assert.strictEqual(oc.toChat('s', [{ role: 'assistant', content: blocks.content }], false)[1].reasoning_content, undefined);
  assert.strictEqual(oc.fromChat(completion({ content: '' }, 'length').json).stop_reason, 'max_tokens');
  assert.strictEqual(oc.fromChat(completion({ content: '' }, 'content_filter').json).stop_reason, 'refusal');
});

test('a run through the adapter: real tools, malformed arguments recovered, DONE', async () => {
  const root = repo();
  const { server, requests, url } = await serve((body, n) => {
    if (n === 1) return completion({ content: null, tool_calls: [toolCall('c1', 'bash', '{"command": "cat calc.py"')] }, 'tool_calls'); // broken JSON
    if (n === 2) return completion({ content: null, tool_calls: [toolCall('c2', 'str_replace_based_edit_tool', { command: 'str_replace', path: 'calc.py', old_str: 'a - b', new_str: 'a + b' })] }, 'tool_calls');
    return completion({ content: 'DONE: fixed add.' }, 'stop');
  });
  try {
    const adapter = oc.create({ model: 'deepseek-test', provider: 'openai-compat', baseUrl: url, prices: PRICES, sleep: async () => {} });
    const r = await runTask({ adapter, system: 's', task: 'Fix add.', execute: executor({ root, shell: new Shell({ root, isolate: false }) }), fuse: { maxCalls: 10, maxMs: 60000 } });
    assert.strictEqual(r.stop, 'done');
    assert.strictEqual(r.malformedCalls, 1);
    assert.match(fs.readFileSync(path.join(root, 'calc.py'), 'utf8'), /a \+ b/);
    // The malformed call got an error result the model could read, on the tool channel,
    // and went back as valid JSON (a provider rejects a request whose history holds broken JSON).
    const second = requests[1].body.messages;
    const sentBack = second.find((m) => m.role === 'assistant').tool_calls[0].function.arguments;
    assert.doesNotThrow(() => JSON.parse(sentBack));
    assert.match(JSON.parse(sentBack).malformed_arguments, /cat calc\.py/);
    assert.strictEqual(second.at(-1).role, 'tool');
    assert.match(second.at(-1).content, /^Error: a bash call needs/);
    assert.deepStrictEqual(requests[0].body.tools.map((t) => t.function.name), ['bash', 'str_replace_based_edit_tool']);
    assert.ok(r.costUsd > 0);
    assert.ok(Math.abs(r.costUsd - 3 * (40 * 0.28 + 60 * 0.028 + 20 * 0.42) / 1e6) < 1e-12);
  } finally {
    server.close();
  }
});

test('without a key variable the request carries a placeholder for the proxy to replace', async () => {
  const { server, requests, url } = await serve(() => completion({ content: 'DONE' }, 'stop'));
  try {
    delete process.env.HARNESS_TEST_KEY;
    const a = oc.create({ model: 'm', provider: 'openai-compat', baseUrl: url, apiKeyEnv: 'HARNESS_TEST_KEY', prices: PRICES });
    await a.send({ system: 's', messages: [{ role: 'user', content: 't' }], tools: a.tools });
    assert.strictEqual(requests[0].auth, 'Bearer proxy-injected');
    assert.strictEqual(a.state.keySource, 'network proxy');
  } finally {
    server.close();
  }
});

test('retries on 429/503 and on insufficient_system_resource, then gives up as api_error', async () => {
  const { server, requests, url } = await serve((body, n) => (n === 1 ? { status: 429, json: { error: 'busy' } } : n === 2 ? completion({ content: '' }, 'insufficient_system_resource') : completion({ content: 'DONE' }, 'stop')));
  try {
    const a = oc.create({ model: 'm', provider: 'openai-compat', baseUrl: url, prices: PRICES, sleep: async () => {} });
    const r = await a.send({ system: 's', messages: [{ role: 'user', content: 't' }], tools: a.tools });
    assert.strictEqual(r.stop_reason, 'end_turn');
    assert.strictEqual(requests.length, 3);
  } finally {
    server.close();
  }
  // A 503 without Retry-After ("no capacity"): growing waits until the wait budget is spent, then an error.
  const down = await serve(() => ({ status: 503, json: { error: { message: 'no escrow capacity' } } }));
  try {
    const waits = [];
    const a = oc.create({ model: 'm', provider: 'openai-compat', baseUrl: down.url, prices: PRICES, maxRetries: 2, maxWaitMs: 100000, sleep: async (ms) => { waits.push(ms); } });
    await assert.rejects(a.send({ system: 's', messages: [{ role: 'user', content: 't' }], tools: a.tools }), (err) => err.status === 503);
    assert.deepStrictEqual(waits.slice(0, 4), [10000, 20000, 30000, 40000]);
    assert.ok(waits.reduce((x, y) => x + y, 0) >= 100000, 'it waited the whole budget before giving up');
  } finally {
    down.server.close();
  }
});

test('402 "in-flight budget" waits and retries; any other 402 (no credit) ends the call at once', async () => {
  const busy = { status: 402, json: { error: { message: 'This request would exceed your available credits given your current in-flight requests.', code: 402, metadata: { reason: 'in_flight_budget_exhausted' } } } };
  const { server, requests, url } = await serve((b, n) => (n <= 2 ? busy : completion({ content: 'DONE' }, 'stop')));
  try {
    const waits = [];
    const a = oc.create({ model: 'm', provider: 'openrouter', baseUrl: url, prices: PRICES, sleep: async (ms) => { waits.push(ms); } });
    const r = await a.send({ system: 's', messages: [{ role: 'user', content: 't' }], tools: a.tools });
    assert.strictEqual(r.stop_reason, 'end_turn');
    assert.strictEqual(requests.length, 3);
    assert.deepStrictEqual(waits, [5000, 10000]);
  } finally {
    server.close();
  }
  const broke = await serve(() => ({ status: 402, json: { error: { message: 'Insufficient credits', code: 402 } } }));
  try {
    const a = oc.create({ model: 'm', provider: 'openrouter', baseUrl: broke.url, prices: PRICES, sleep: async () => {} });
    await assert.rejects(a.send({ system: 's', messages: [{ role: 'user', content: 't' }], tools: a.tools }), (err) => err.status === 402);
    assert.strictEqual(broke.requests.length, 1);
  } finally {
    broke.server.close();
  }
});

test('429 with Retry-After: waits as asked (beyond the retry count), reports the wait, and the loop does not count it against the model', async () => {
  let n = 0;
  const server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      n += 1;
      if (n <= 6) { res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '10' }); res.end('{"error":{"code":"model_concurrency"}}'); return; }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(completion({ content: 'DONE' }, 'stop').json));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    let clock = 0;
    const a = oc.create({ model: 'm', provider: 'openai-compat', baseUrl: `http://127.0.0.1:${server.address().port}`, prices: PRICES, maxRetries: 2, sleep: async (ms) => { clock += ms; } });
    const root = repo();
    const r = await runTask({ adapter: a, system: 's', task: 't', execute: executor({ root, shell: new Shell({ root, isolate: false }) }), fuse: { maxCalls: 5, maxMs: 30000 }, now: () => clock });
    assert.strictEqual(r.stop, 'done', 'six waits of 10 s (60 s) did not trip the 30 s fuse');
    assert.strictEqual(n, 7);
    assert.strictEqual(r.providerWaitMs, 60000);
  } finally {
    server.close();
  }
});

test('502 gateway pages and connection resets are waited out like capacity limits', async () => {
  let n = 0;
  const waits = [];
  const fetchImpl = async () => {
    n += 1;
    if (n === 1) { const e = new Error('fetch failed'); e.cause = { code: 'ECONNRESET' }; throw e; }
    if (n === 2) return { ok: false, status: 502, headers: { get: () => null }, text: async () => '<!DOCTYPE html><html>Bad gateway</html>' };
    if (n === 3) return { ok: true, status: 200, headers: { get: () => null }, text: async () => '<!DOCTYPE html>' };
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(completion({ content: 'DONE' }, 'stop').json) };
  };
  const a = oc.create({ model: 'm', provider: 'openai-compat', baseUrl: 'http://x', prices: PRICES, maxRetries: 0, fetchImpl, sleep: async (ms) => { waits.push(ms); } });
  const r = await a.send({ system: 's', messages: [{ role: 'user', content: 't' }], tools: a.tools });
  assert.strictEqual(r.stop_reason, 'end_turn');
  assert.deepStrictEqual(waits, [10000, 20000, 30000]);
  assert.strictEqual(r.waited_ms, 60000);
});

test('reasoning pass-back "auto": a provider that rejects it is retried without it, and the mode is recorded', async () => {
  const { server, requests, url } = await serve((body) => {
    if (body.messages.some((m) => m.reasoning_content)) return { status: 400, json: { error: { message: 'reasoning_content is not allowed in input messages' } } };
    return completion({ content: 'DONE' }, 'stop');
  });
  try {
    const a = oc.create({ model: 'm', provider: 'openai-compat', baseUrl: url, prices: PRICES, sleep: async () => {} });
    const history = [{ role: 'user', content: 't' }, { role: 'assistant', content: [{ type: 'reasoning', text: 'r' }, { type: 'text', text: 'x' }] }, { role: 'user', content: 'go on' }];
    const r = await a.send({ system: 's', messages: history, tools: a.tools });
    assert.strictEqual(r.stop_reason, 'end_turn');
    assert.strictEqual(a.state.reasoningPassback, 'auto(none)');
    assert.strictEqual(requests.length, 2);
  } finally {
    server.close();
  }
});

test('OpenAI-format usage: cached tokens from prompt_tokens_details, and a router-reported cost wins over the estimate', () => {
  const r = oc.fromChat({ choices: [{ message: { content: 'x' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 800 }, cost: 0.00042 } });
  assert.deepStrictEqual(r.usage, { input_tokens: 200, cache_read_input_tokens: 800, cache_creation_input_tokens: 0, output_tokens: 10, reported_cost_usd: 0.00042 });
  const a = oc.create({ model: 'm', provider: 'openai-compat', baseUrl: 'http://127.0.0.1:9', prices: PRICES });
  assert.strictEqual(a.costOf(r.usage), 0.00042);
  assert.ok(Math.abs(a.costOf({ input_tokens: 200, cache_read_input_tokens: 800, output_tokens: 10 }) - (200 * 0.28 + 800 * 0.028 + 10 * 0.42) / 1e6) < 1e-12);
});

test('OpenRouter: reasoning arrives as reasoning/reasoning_details and goes back as reasoning_details, unchanged', async () => {
  const details = [{ type: 'reasoning.text', text: 'plan', format: 'unknown', index: 0 }];
  const { server, requests, url } = await serve((body, n) => {
    if (n === 1) return { json: { model: 'deepseek/x', provider: 'DeepInfra', choices: [{ message: { role: 'assistant', content: null, reasoning: 'plan', reasoning_details: details, tool_calls: [toolCall('c1', 'bash', { command: 'true' })] }, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.000001 } } };
    return { json: { model: 'deepseek/x', provider: 'Parasail', choices: [{ message: { role: 'assistant', content: 'DONE' }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 1, cost: 0.000002 } } };
  });
  try {
    const root = repo();
    const a = oc.create({ model: 'deepseek/x', provider: 'openrouter', baseUrl: url, prices: PRICES, sleep: async () => {} });
    const r = await runTask({ adapter: a, system: 's', task: 't', execute: executor({ root, shell: new Shell({ root, isolate: false }) }), fuse: { maxCalls: 5, maxMs: 60000 } });
    assert.strictEqual(r.stop, 'done');
    assert.deepStrictEqual(requests[0].body.usage, { include: true }, 'each request asks OpenRouter to report its charge');
    const back = requests[1].body.messages.find((m) => m.role === 'assistant');
    assert.deepStrictEqual(back.reasoning_details, details);
    assert.strictEqual(back.reasoning_content, undefined);
    assert.ok(Math.abs(r.costUsd - 0.000003) < 1e-12, 'the reported charges are the cost');
    assert.deepStrictEqual(a.state.servedBy, { DeepInfra: 1, Parasail: 1 });
  } finally {
    server.close();
  }
});

test('inline <think> reasoning: a DONE inside it is not the answer, and it goes back to the model unchanged', async () => {
  assert.deepStrictEqual(oc.splitThink('<think>plan: reply DONE later\n'), { think: 'plan: reply DONE later\n', visible: '' });
  assert.deepStrictEqual(oc.splitThink('<think>x</think>\n\nShould I also fix y?'), { think: 'x', visible: 'Should I also fix y?' });
  assert.strictEqual(oc.splitThink('plain text'), null);
  // No closing tag: the answer after the reasoning's blank lines is the visible text (seen from MiniMax).
  assert.deepStrictEqual(oc.splitThink('<think>All tests pass. Let me summarize.\n\n\nDONE: built the service.'), { think: 'All tests pass. Let me summarize.', visible: 'DONE: built the service.' });
  const raw = '<think>I will say DONE once tests pass.</think>\n\nWhich Python version should I use?';
  const { server, requests, url } = await serve((b, n) => (n === 1 ? completion({ content: raw }, 'stop') : completion({ content: '<think>ok</think>\nDONE: fixed.' }, 'stop')));
  try {
    const root = repo();
    const a = oc.create({ model: 'MiniMaxAI/MiniMax-M2.7', provider: 'openai-compat', baseUrl: url, prices: { input: 0, output: 0 }, sleep: async () => {} });
    const r = await runTask({ adapter: a, system: 's', task: 't', execute: executor({ root, shell: new Shell({ root, isolate: false }) }), fuse: { maxCalls: 5, maxMs: 60000 } });
    assert.strictEqual(r.autoReplies, 1, 'the question got the fixed reply; the DONE in the reasoning did not end the run');
    assert.deepStrictEqual(r.questions, ['Which Python version should I use?']);
    assert.strictEqual(r.stop, 'done');
    assert.strictEqual(requests[1].body.messages.find((m) => m.role === 'assistant').content, raw);
  } finally {
    server.close();
  }
});

test('tool calls left in the text by the serving stack are recovered (MiniMax XML, <tool_call> JSON)', () => {
  const mm = '<think><minimax:tool_call>\n<invoke name="str_replace_based_edit_tool">\n<parameter name="command">view</parameter>\n<parameter name="path">/r/src/server.js</parameter>\n<parameter name="view_range">[250, 280]</parameter>\n</invoke>\n<invoke name="bash">\n<parameter name="command">npm start &amp; sleep 1</parameter>\n</invoke>\n</minimax:tool_call>';
  assert.deepStrictEqual(oc.textToolCalls(mm), [
    { name: 'str_replace_based_edit_tool', input: { command: 'view', path: '/r/src/server.js', view_range: [250, 280] } },
    { name: 'bash', input: { command: 'npm start &amp; sleep 1' } },
  ]);
  assert.deepStrictEqual(oc.textToolCalls('<tool_call>{"name": "bash", "arguments": {"command": "ls"}}</tool_call>'), [{ name: 'bash', input: { command: 'ls' } }]);
  assert.deepStrictEqual(oc.textToolCalls('just some <b>text</b>'), []);
  const r = oc.fromChat(completion({ content: mm }, 'stop').json);
  assert.strictEqual(r.stop_reason, 'tool_use');
  const uses = r.content.filter((b) => b.type === 'tool_use');
  assert.strictEqual(uses.length, 2);
  assert.ok(uses.every((b) => b.recovered));
  // Real structured tool calls are never doubled by text that mentions one.
  const both = oc.fromChat(completion({ content: mm, tool_calls: [toolCall('c1', 'bash', { command: 'ls' })] }, 'tool_calls').json);
  assert.strictEqual(both.content.filter((b) => b.type === 'tool_use').length, 1);
});

test('a non-Claude model with no price is refused: spending must be trackable', () => {
  assert.throws(() => oc.create({ model: 'deepseek-x', provider: 'deepseek' }), /no price is known/);
});

test('balance: read from the provider when it reports one', async () => {
  const { server, url } = await serve((b, n, p) => (p === '/user/balance' ? { json: { is_available: true, balance_infos: [{ currency: 'USD', total_balance: '9.87', granted_balance: '0', topped_up_balance: '9.87' }] } } : completion({ content: 'DONE' }, 'stop')));
  try {
    const a = oc.create({ model: 'deepseek-x', provider: 'deepseek', baseUrl: url, prices: PRICES });
    assert.deepStrictEqual(await a.balance(), { currency: 'USD', total: 9.87 });
  } finally {
    server.close();
  }
});

// A54: a slow model filling a large max_tokens times out the same way on every retry.
const timeoutError = () => { const e = new Error('The operation was aborted due to timeout'); e.name = 'TimeoutError'; return e; };

test('a request with no reply in time is retried with half the output, not waited on for hours', async () => {
  const asked = [];
  const fetchImpl = async (_, opts) => {
    const b = JSON.parse(opts.body);
    asked.push(b.max_tokens);
    if (b.max_tokens > 16000) throw timeoutError();
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(completion({ content: 'DONE' }, 'stop').json) };
  };
  const a = oc.create({ model: 'm', provider: 'openai-compat', baseUrl: 'http://x', prices: PRICES, maxTokens: 32000, fetchImpl, sleep: async () => {} });
  const r = await a.send({ system: 's', messages: [{ role: 'user', content: 't' }], tools: a.tools });
  assert.strictEqual(r.stop_reason, 'end_turn');
  assert.deepStrictEqual(asked, [32000, 16000]);
  assert.strictEqual(a.state.timeouts, 1);
});

test('a request that never replies fails after three timeouts', async () => {
  let n = 0;
  const fetchImpl = async () => { n += 1; throw timeoutError(); };
  const a = oc.create({ model: 'm', provider: 'openai-compat', baseUrl: 'http://x', prices: PRICES, maxTokens: 32000, fetchImpl, sleep: async () => {} });
  await assert.rejects(a.send({ system: 's', messages: [{ role: 'user', content: 't' }], tools: a.tools }), /no reply within 20 minutes, 3 times/);
  assert.strictEqual(n, 3);
});

test('reasoning effort: sent as reasoning_effort only when set', async () => {
  const { create } = require('../lib/adapters/openai-compat');
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push(JSON.parse(init.body)); return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'DONE' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }) }; };
  for (const reasoningEffort of [null, 'low']) {
    const a = create({ model: 'm', provider: 'openai-compat', baseUrl: 'http://x/v1', prices: { input: 0, output: 0 }, reasoningEffort, fetchImpl });
    await a.send({ system: 's', messages: [{ role: 'user', content: 'hi' }], tools: [] });
  }
  assert.strictEqual('reasoning_effort' in sent[0], false);
  assert.strictEqual(sent[1].reasoning_effort, 'low');
  // A61: a step's own effort, given with the request, wins.
  const a = create({ model: 'm', provider: 'openai-compat', baseUrl: 'http://x/v1', prices: { input: 0, output: 0 }, fetchImpl });
  await a.send({ system: 's', messages: [{ role: 'user', content: 'hi' }], tools: [], effort: 'low' });
  assert.strictEqual(sent[2].reasoning_effort, 'low');
});

test('A68 a provider wait says why on stderr', async () => {
  const { create } = require('../lib/adapters/openai-compat');
  let n = 0;
  const fetchImpl = async () => (++n === 1
    ? { ok: false, status: 429, headers: { get: () => '1' }, text: async () => '{"error":{"code":"model_concurrency"}}' }
    : { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'DONE' } }], usage: {} }) });
  const lines = [];
  const orig = process.stderr.write.bind(process.stderr);
  process.stderr.write = (s) => { lines.push(String(s)); return true; };
  try {
    const a = create({ model: 'm', provider: 'openai-compat', baseUrl: 'http://x/v1', prices: { input: 0, output: 0 }, fetchImpl, sleep: async () => {} });
    await a.send({ system: 's', messages: [{ role: 'user', content: 'hi' }], tools: [] });
  } finally { process.stderr.write = orig; }
  assert.match(lines.join(''), /provider wait 1: 429 \{"error":\{"code":"model_concurrency"\}\}/);
});

test('A69 a streamed reply is put back together: text, reasoning, tool calls in pieces, finish and usage', async () => {
  const { readStream } = require('../lib/adapters/openai-compat');
  const ev = (o) => `data: ${JSON.stringify(o)}\n\n`;
  const all = [
    ev({ model: 'm', choices: [{ index: 0, delta: { reasoning: 'Think ' } }] }),
    ev({ choices: [{ index: 0, delta: { reasoning: 'more.', content: 'Writing ' } }] }),
    ev({ choices: [{ index: 0, delta: { content: 'files.', tool_calls: [{ index: 0, id: 'c1', function: { name: 'bash', arguments: '{"comm' } }] } }] }),
    ev({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: 'and":"ls"}' } }, { index: 1, id: 'c2', function: { name: 'bash', arguments: '{"command":"pwd"}' } }] } }] }),
    ev({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }),
    ev({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }),
    'data: [DONE]\n\n',
  ].join('');
  // Cut the stream at odd places, as the network does.
  const enc = new TextEncoder();
  const pieces = [all.slice(0, 37), all.slice(37, 200), all.slice(200)].map((x) => enc.encode(x));
  const j = await readStream((async function* () { for (const p of pieces) yield p; })());
  const m = j.choices[0].message;
  assert.strictEqual(m.content, 'Writing files.');
  assert.strictEqual(m.reasoning_content, 'Think more.');
  assert.deepStrictEqual(m.tool_calls.map((t) => [t.id, t.function.name, JSON.parse(t.function.arguments).command]), [['c1', 'bash', 'ls'], ['c2', 'bash', 'pwd']]);
  assert.strictEqual(j.choices[0].finish_reason, 'tool_calls');
  assert.deepStrictEqual(j.usage, { prompt_tokens: 10, completion_tokens: 5 });
});

test('A87 a streamed reply keeps OpenRouter reasoning_details: pieces joined by index, other fields kept', async () => {
  const { readStream } = require('../lib/adapters/openai-compat');
  const ev = (o) => `data: ${JSON.stringify(o)}\n\n`;
  const all = [
    ev({ choices: [{ index: 0, delta: { reasoning: 'A', reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'A', format: 'unknown' }] } }] }),
    ev({ choices: [{ index: 0, delta: { reasoning: 'B', reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'B', signature: null }] } }] }),
    ev({ choices: [{ index: 0, delta: { reasoning_details: [{ type: 'reasoning.encrypted', index: 1, data: 'xx' }, { type: 'reasoning.encrypted', index: 1, data: 'yy', id: 'r1' }] } }] }),
    ev({ choices: [{ index: 0, delta: { content: 'ok', reasoning_details: [null, 'junk'] }, finish_reason: 'stop' }] }),
    'data: [DONE]\n\n',
  ].join('');
  const enc = new TextEncoder();
  const j = await readStream((async function* () { yield enc.encode(all); })());
  const m = j.choices[0].message;
  assert.strictEqual(m.reasoning_content, 'AB');
  assert.deepStrictEqual(m.reasoning_details, [
    { type: 'reasoning.text', index: 0, text: 'AB', format: 'unknown' },
    { type: 'reasoning.encrypted', index: 1, data: 'xxyy', id: 'r1' },
  ]);
});

test('A87 a streamed reply with no reasoning_details has none in the message', async () => {
  const { readStream } = require('../lib/adapters/openai-compat');
  const enc = new TextEncoder();
  const all = `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'hi' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`;
  const j = await readStream((async function* () { yield enc.encode(all); })());
  assert.strictEqual('reasoning_details' in j.choices[0].message, false);
});

test('A69 the adapter asks for a stream when told to, and tries again when the server ends a stream with "abort"', async () => {
  const { create } = require('../lib/adapters/openai-compat');
  const enc = new TextEncoder();
  const ev = (o) => enc.encode(`data: ${JSON.stringify(o)}\n\ndata: [DONE]\n\n`);
  const sent = [];
  let n = 0;
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    n += 1;
    const chunk = n === 1 ? ev({ choices: [{ index: 0, delta: {}, finish_reason: 'abort' }] }) : ev({ choices: [{ index: 0, delta: { content: 'DONE' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 1 } });
    return { ok: true, status: 200, headers: { get: () => null }, body: (async function* () { yield chunk; })(), text: async () => { throw new Error('a stream is not read as text'); } };
  };
  const orig = process.stderr.write.bind(process.stderr);
  const lines = [];
  process.stderr.write = (s) => { lines.push(String(s)); return true; };
  let r;
  try {
    const a = create({ model: 'm', provider: 'openai-compat', baseUrl: 'http://x/v1', prices: { input: 0, output: 0 }, stream: true, fetchImpl, sleep: async () => {} });
    r = await a.send({ system: 's', messages: [{ role: 'user', content: 'hi' }], tools: [] });
  } finally { process.stderr.write = orig; }
  assert.strictEqual(sent[0].stream, true);
  assert.deepStrictEqual(sent[0].stream_options, { include_usage: true });
  assert.strictEqual(n, 2);
  assert.match(lines.join(''), /stream ended by the server: abort/);
  assert.ok(r.content.some((b) => b.type === 'text' && /DONE/.test(b.text)), JSON.stringify(r.content));
  assert.strictEqual(r.stop_reason, 'end_turn');
});

test('A74 temperature: sent only when set', async () => {
  const { create } = require('../lib/adapters/openai-compat');
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push(JSON.parse(init.body)); return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'DONE' } }], usage: {} }) }; };
  for (const temperature of [null, 0]) {
    const a = create({ model: 'm', provider: 'openai-compat', baseUrl: 'http://x/v1', prices: { input: 0, output: 0 }, temperature, fetchImpl });
    await a.send({ system: 's', messages: [{ role: 'user', content: 'hi' }], tools: [] });
  }
  assert.strictEqual('temperature' in sent[0], false);
  assert.strictEqual(sent[1].temperature, 0);
});

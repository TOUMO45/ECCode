'use strict';
// ccrouter's Anthropic pass-through (A88): Claude Code's request goes to the Anthropic API unchanged except the
// model (forced), the sampling parameters (dropped) and the key (the router's own). Every test talks to a local
// fake Anthropic server: no model, no tokens, no money.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const router = require('../lib/ccrouter');
const { costOf } = require('../lib/pricing');

const KEY_ENV = 'ECCODE_TEST_ANTHROPIC_KEY';
const KEY = 'test-key-not-real';

/** A streamed Anthropic message, as the API sends it; written in uneven pieces to exercise line buffering. */
function sse(usage, text = 'ok', outTok = 7) {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  return [
    ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } }),
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }),
    ev('content_block_stop', { index: 0 }),
    ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: outTok } }),
    ev('message_stop', {}),
  ].join('');
}

/** A fake Anthropic API: answers each POST with the next scripted reply and records what it was sent. */
async function fakeAnthropic(script) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; }).on('end', async () => {
      const body = JSON.parse(raw || '{}');
      seen.push({ url: req.url, headers: req.headers, body });
      const next = script.shift() || { status: 500, json: { type: 'error', error: { type: 'api_error', message: 'script ended' } } };
      if (next.status && next.status !== 200) {
        res.writeHead(next.status, { 'content-type': 'application/json', ...(next.headers || {}) });
        return res.end(JSON.stringify(next.json));
      }
      if (next.json) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(next.json)); }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const all = next.sse;
      for (let i = 0; i < all.length; i += 37) { res.write(all.slice(i, i + 37)); await new Promise((r) => setImmediate(r)); }
      return res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { seen, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

function dirs() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ccra-'));
  return { d, file: path.join(d, 'ledger.jsonl'), log: path.join(d, 'router.jsonl'), stop: path.join(d, 'STOP') };
}

async function startRouter(fake, t, ledger = {}) {
  process.env[KEY_ENV] = KEY;
  return router.start({
    upstream: { provider: 'anthropic', baseUrl: fake.url, model: 'claude-haiku-5-5', keyEnv: KEY_ENV },
    ledger: { file: t.file, run: 'cc-haiku-test', config: 'cc-wb', ceilingUsd: 18, runMaxUsd: 4.5, ...ledger },
    logFile: t.log,
    stopFile: t.stop,
    maxParallel: 4,
  });
}

const CALLER = { 'content-type': 'application/json', 'x-api-key': 'router-local', 'anthropic-version': '2023-06-01', 'anthropic-beta': 'claude-code-20250219,oauth-2025-04-20, interleaved-thinking-2025-05-14' };
const post = (port, url, body, headers = CALLER) => fetch(`http://127.0.0.1:${port}${url}`, { method: 'POST', headers, body: JSON.stringify(body) });
const logLines = (t) => fs.readFileSync(t.log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

test('A88 a streamed request goes through unchanged but for the model, sampling and key; its usage is billed at Haiku prices', async () => {
  const usage = { input_tokens: 1000, cache_read_input_tokens: 50000, cache_creation_input_tokens: 10000, cache_creation: { ephemeral_5m_input_tokens: 6000, ephemeral_1h_input_tokens: 4000 } };
  const stream = sse(usage, 'hello from the fake', 500);
  const fake = await fakeAnthropic([{ sse: stream }]);
  const t = dirs();
  const r = await startRouter(fake, t);
  try {
    const body = { model: 'claude-opus-5-5', max_tokens: 64000, stream: true, temperature: 1, top_p: 0.9, top_k: 5, thinking: { type: 'adaptive' }, output_config: { effort: 'high' }, system: [{ type: 'text', text: 'x-anthropic-billing-header: cc' }, { type: 'text', text: 'sys' }], messages: [{ role: 'user', content: 'hi' }], tools: [{ name: 'Bash', description: 'd', input_schema: { type: 'object' } }] };
    const res = await post(r.port, '/v1/messages?beta=true', body);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(await res.text(), stream, 'the stream reaches Claude Code byte for byte');
    const sent = fake.seen[0];
    assert.strictEqual(sent.url, '/v1/messages');
    assert.strictEqual(sent.body.model, 'claude-haiku-5-5', 'a request for a larger model still goes to Haiku');
    for (const k of ['temperature', 'top_p', 'top_k']) assert.ok(!(k in sent.body), `${k} dropped`);
    assert.deepStrictEqual(sent.body.thinking, { type: 'adaptive' });
    assert.deepStrictEqual(sent.body.output_config, { effort: 'high' });
    assert.deepStrictEqual(sent.body.system, body.system, 'the rest of the request is unchanged');
    assert.deepStrictEqual(sent.body.tools, body.tools);
    assert.strictEqual(sent.headers['x-api-key'], KEY, "the router's key, never the caller's");
    assert.ok(!sent.headers.authorization);
    assert.strictEqual(sent.headers['anthropic-version'], '2023-06-01');
    assert.strictEqual(sent.headers['anthropic-beta'], 'claude-code-20250219,interleaved-thinking-2025-05-14', 'the sign-in beta is dropped');
    const want = costOf('claude-haiku-5-5', { ...usage, output_tokens: 500 });
    assert.ok(Math.abs(want - 0.0024) < 1e-12, `cost ${want}: one-hour cache writes at 2x`);
    const s = r.stats();
    assert.strictEqual(s.tokens, 1000 + 50000 + 10000 + 500);
    assert.ok(Math.abs(s.usd - want) < 1e-12);
    const line = logLines(t).pop();
    assert.strictEqual(line.model, 'claude-opus-5-5', 'the log keeps what was asked');
    assert.strictEqual(line.served_by, 'claude-haiku-5-5');
    assert.strictEqual(line.effort, 'high');
    assert.strictEqual(line.cache_write, 10000);
    assert.strictEqual(line.output, 500);
    assert.strictEqual(line.stop_reason, 'end_turn');
    const led = fs.readFileSync(t.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).pop();
    assert.strictEqual(led.model, 'claude-haiku-5-5');
    assert.ok(Math.abs(led.costUsd - want) < 1e-12);
  } finally { await r.close(); await fake.close(); }
});

test('A88 a non-streamed reply passes through as JSON and is billed; a long prompt is billed at the higher rate', async () => {
  const json = { id: 'msg_2', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 120000, output_tokens: 1000 } };
  const fake = await fakeAnthropic([{ json }]);
  const t = dirs();
  const r = await startRouter(fake, t);
  try {
    const res = await post(r.port, '/v1/messages', { model: 'claude-haiku-5-5', max_tokens: 100, messages: [{ role: 'user', content: 'hi' }] });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), json);
    assert.ok(Math.abs(r.stats().usd - 0.0625) < 1e-12, `above 100K tokens: $0.50/$2.50 (${r.stats().usd})`);
  } finally { await r.close(); await fake.close(); }
});

test('A88 a refused key stops the build; the error reaches Claude Code and nothing more is sent', async () => {
  const fake = await fakeAnthropic([{ status: 401, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } }]);
  const t = dirs();
  const r = await startRouter(fake, t);
  try {
    const first = await post(r.port, '/v1/messages', { model: 'claude-haiku-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] });
    assert.strictEqual(first.status, 401);
    assert.strictEqual((await first.json()).error.type, 'authentication_error');
    assert.match(fs.readFileSync(t.stop, 'utf8'), /^auth: /);
    const second = await post(r.port, '/v1/messages', { model: 'claude-haiku-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] });
    assert.strictEqual(second.status, 400);
    assert.match((await second.json()).error.message, /The build stops here/);
    assert.strictEqual(fake.seen.length, 1, 'no request after the stop');
  } finally { await r.close(); await fake.close(); }
});

test('A88 a credit or spend-limit refusal stops the build; a rate limit passes through with its retry-after and does not', async () => {
  const fake = await fakeAnthropic([
    { status: 429, headers: { 'retry-after': '7' }, json: { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } } },
    { status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } } },
  ]);
  const t = dirs();
  const r = await startRouter(fake, t);
  try {
    const limited = await post(r.port, '/v1/messages', { model: 'claude-haiku-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] });
    assert.strictEqual(limited.status, 429);
    assert.strictEqual(limited.headers.get('retry-after'), '7');
    assert.ok(!fs.existsSync(t.stop), 'a rate limit is not a stop');
    const broke = await post(r.port, '/v1/messages', { model: 'claude-haiku-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] });
    assert.strictEqual(broke.status, 400);
    assert.match(fs.readFileSync(t.stop, 'utf8'), /^payment: /);
  } finally { await r.close(); await fake.close(); }
});

test('A88 a build at its USD ceiling is refused before any call to Anthropic', async () => {
  const fake = await fakeAnthropic([]);
  const t = dirs();
  fs.writeFileSync(t.file, `${JSON.stringify({ run: 'cc-haiku-test', costUsd: 4.5, tokens: 1, requests: 1 })}\n`);
  const r = await startRouter(fake, t);
  try {
    const res = await post(r.port, '/v1/messages', { model: 'claude-haiku-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] });
    assert.strictEqual(res.status, 400);
    assert.match((await res.json()).error.message, /this build's USD ceiling/);
    assert.strictEqual(fake.seen.length, 0);
    assert.match(fs.readFileSync(t.stop, 'utf8'), /budget/);
  } finally { await r.close(); await fake.close(); }
});

test('A88 token counting is asked of Anthropic with the forced model, and estimated when that fails', async () => {
  const fake = await fakeAnthropic([{ json: { input_tokens: 4242 } }, { status: 500, json: { type: 'error', error: { type: 'api_error', message: 'down' } } }]);
  const t = dirs();
  const r = await startRouter(fake, t);
  try {
    const body = { model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'count me' }] };
    assert.deepStrictEqual(await (await post(r.port, '/v1/messages/count_tokens?beta=true', body)).json(), { input_tokens: 4242 });
    assert.strictEqual(fake.seen[0].url, '/v1/messages/count_tokens');
    assert.strictEqual(fake.seen[0].body.model, 'claude-haiku-5-5');
    const est = await (await post(r.port, '/v1/messages/count_tokens', body)).json();
    assert.ok(est.input_tokens > 0);
    assert.strictEqual(r.stats().requests, 0, 'counting is free and not billed');
  } finally { await r.close(); await fake.close(); }
});

test('A88 the router does not start without its key, or for a model with no known price', async () => {
  const t = dirs();
  delete process.env.ECCODE_TEST_NO_KEY;
  await assert.rejects(router.start({ upstream: { provider: 'anthropic', model: 'claude-haiku-5-5', keyEnv: 'ECCODE_TEST_NO_KEY' }, ledger: { file: t.file, run: 'x' } }), /no Anthropic key/);
  process.env[KEY_ENV] = KEY;
  await assert.rejects(router.start({ upstream: { provider: 'anthropic', model: 'claude-fable-9', keyEnv: KEY_ENV }, ledger: { file: t.file, run: 'x' } }), /no price is known/);
});

test('A88 helpers: the sign-in beta is dropped; usage folds message_start and message_delta', () => {
  assert.strictEqual(router.betaHeader('oauth-2025-04-20'), null);
  assert.strictEqual(router.betaHeader(null), null);
  const acc = { usage: {}, stop_reason: null, model: null, error: null };
  router.usageFromEvent(acc, { type: 'message_start', message: { model: 'm', usage: { input_tokens: 3, output_tokens: 1 } } });
  router.usageFromEvent(acc, { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 9, input_tokens: null } });
  assert.deepStrictEqual(acc, { usage: { input_tokens: 3, output_tokens: 9 }, stop_reason: 'tool_use', model: 'm', error: null });
});

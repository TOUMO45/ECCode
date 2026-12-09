'use strict';
// A local endpoint in the Anthropic Messages format, for Claude Code run on a weak model (A87).
// Claude Code sends its requests here (ANTHROPIC_BASE_URL); each one is turned into a chat completion
// for an OpenAI-format server (OpenRouter, dahl) with the runner's tested adapter (waits, retries,
// reasoning sent back), and the reply is turned back into Anthropic events.
//
// What it enforces, whatever the caller asks:
// - the model and temperature 0;
// - the ceilings: every response's tokens and cost go to the ledger, and a request past a ceiling is
//   refused with a clear error (and a stop file, so the build script does not retry);
// - nothing of the caller's is forwarded: no header, no key. The upstream key comes from this
//   process's environment or the network proxy.
//
// Reasoning: a reply's reasoning goes back to Claude Code as a thinking block whose signature holds
// the provider's reasoning details; Claude Code sends thinking blocks back, and they become the
// reasoning the adapter passes back to the model, as in the harness.
//
// With upstream.provider 'anthropic' (A88) nothing is translated: the request goes to the Anthropic
// Messages API as Claude Code wrote it, except three things. The model is forced (a plugin agent that asks
// for a larger model still gets the one under test, so no request is billed at a larger model's price);
// the sampling parameters are dropped (current models refuse them); and the key is this process's
// (upstream.keyEnv), never the caller's. The reply streams back unchanged while its usage is read for the
// ledger, at the list prices of lib/pricing.js. A refused key or a credit or spend-limit refusal stops the build.

const http = require('http');
const fs = require('fs');
const path = require('path');
const ledger = require('./ledger');
const openai = require('./adapters/openai-compat');
const pricing = require('./pricing');

// --- The Anthropic pass-through (A88) ---
const SAMPLING = ['temperature', 'top_p', 'top_k'];
const PAYMENT_ERROR = /credit balance|spend limit|spending limit|billing|insufficient (funds|credit)/i;

/** The request as it goes to Anthropic: the model forced, the sampling parameters dropped. */
function forAnthropic(body, model) {
  const out = { ...body, model };
  for (const k of SAMPLING) delete out[k];
  return out;
}

/** Claude Code's beta list, less the ones that need its own sign-in (an API key is used here). */
function betaHeader(value) {
  if (!value) return null;
  const keep = String(value).split(',').map((s) => s.trim()).filter((s) => s && !/^oauth-/.test(s));
  return keep.length ? keep.join(',') : null;
}

/** Folds one streamed event into the message's usage: message_start has the input side, message_delta the output. */
function usageFromEvent(acc, data) {
  if (!data || typeof data !== 'object') return acc;
  if (data.type === 'message_start' && data.message) {
    Object.assign(acc.usage, data.message.usage || {});
    acc.model = data.message.model || acc.model;
  } else if (data.type === 'message_delta') {
    for (const [k, v] of Object.entries(data.usage || {})) if (v !== null && v !== undefined) acc.usage[k] = v;
    if (data.delta && data.delta.stop_reason) acc.stop_reason = data.delta.stop_reason;
  } else if (data.type === 'error') acc.error = data.error || data;
  return acc;
}

const SIG = 'eccode1:';

/** Thinking-block signature <-> reasoning details. */
const encodeSig = (details) => SIG + Buffer.from(JSON.stringify(details || null)).toString('base64');
function decodeSig(sig) {
  if (typeof sig !== 'string' || !sig.startsWith(SIG)) return null;
  try { return JSON.parse(Buffer.from(sig.slice(SIG.length), 'base64').toString('utf8')); } catch { return null; }
}

const textOf = (content) => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return content == null ? '' : JSON.stringify(content);
  return content.map((b) => {
    if (!b || typeof b !== 'object') return String(b);
    if (b.type === 'text') return b.text;
    if (b.type === 'image' || b.type === 'document') return `[${b.type} omitted: this model reads text only]`;
    if (b.type === 'tool_reference') return `[tool: ${b.tool_name || b.name || ''}]`;
    return JSON.stringify(b);
  }).join('\n');
};

/** Claude Code's system field (a string or text blocks) -> one string. */
// Claude Code's billing line ("x-anthropic-billing-header: ...") is for Anthropic's servers, not for the model.
const BILLING = /^x-anthropic-billing-header:/;
const systemText = (system) => (typeof system === 'string' ? system : Array.isArray(system) ? system.map((b) => (b && b.type === 'text' && !BILLING.test(b.text) ? b.text : '')).filter(Boolean).join('\n\n') : '');

/**
 * Claude Code (2.1.3xx) also sends "system" messages inside the conversation (its "# Environment" section,
 * reminders). A chat model reads only user and assistant turns there: one before the first assistant turn joins
 * the system prompt; a later one becomes a user turn, marked as a system reminder. Never an assistant turn.
 */
function splitSystem(messages) {
  const extra = [];
  const rest = [];
  let seenAssistant = false;
  for (const m of messages || []) {
    if (m && m.role === 'system') {
      const t = typeof m.content === 'string' ? m.content : systemText(m.content);
      if (!t) continue;
      if (!seenAssistant) extra.push(t);
      else rest.push({ role: 'user', content: [{ type: 'text', text: `<system-reminder>\n${t}\n</system-reminder>` }] });
      continue;
    }
    if (m && m.role === 'assistant') seenAssistant = true;
    rest.push(m);
  }
  return { extra, rest };
}

/** Anthropic request messages -> the adapter's conversation (Anthropic blocks plus 'reasoning'). */
function toLoop(messages) {
  const out = [];
  for (const m of messages || []) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue; // system messages: splitSystem, before this
    if (typeof m.content === 'string') { out.push({ role: m.role, content: m.role === 'user' ? m.content : [{ type: 'text', text: m.content }] }); continue; }
    const blocks = [];
    for (const b of m.content || []) {
      if (!b || typeof b !== 'object') continue;
      if (b.type === 'text') blocks.push({ type: 'text', text: b.text });
      else if (b.type === 'tool_use') blocks.push({ type: 'tool_use', id: b.id, name: b.name, input: b.input || {} });
      else if (b.type === 'tool_result') {
        const t = textOf(b.content);
        blocks.push({ type: 'tool_result', tool_use_id: b.tool_use_id, content: b.is_error && !/^error/i.test(t) ? `Error: ${t}` : t });
      } else if (b.type === 'thinking') {
        const details = decodeSig(b.signature);
        blocks.push({ type: 'reasoning', text: b.thinking || '', ...(Array.isArray(details) ? { details } : {}) });
      } else if (b.type === 'image' || b.type === 'document') blocks.push({ type: 'text', text: textOf([b]) });
      // redacted_thinking, server tool blocks: nothing this model can use.
    }
    if (m.role === 'user' && !blocks.length) blocks.push({ type: 'text', text: ' ' });
    out.push({ role: m.role, content: blocks });
  }
  return out;
}

/** Claude Code's tool definitions -> chat functions. Server tools (no input_schema) are left out. */
function toFunctions(tools) {
  const out = [];
  for (const t of tools || []) {
    if (!t || !t.name || !t.input_schema) continue;
    const { $schema, ...parameters } = t.input_schema; // eslint-disable-line no-unused-vars
    out.push({ type: 'function', function: { name: t.name, description: t.description || '', parameters } });
  }
  return out;
}

/** The adapter's reply -> Anthropic content blocks (thinking only when the caller asked for it). */
function toAnthropic(reply, { thinking }) {
  const content = [];
  let n = 0;
  for (const b of reply.content) {
    if (b.type === 'reasoning') {
      if (thinking && (b.text || (b.details && b.details.length))) content.push({ type: 'thinking', thinking: b.text || '', signature: encodeSig(b.details || null) });
    } else if (b.type === 'text') {
      if (b.text) content.push({ type: 'text', text: b.text });
    } else if (b.type === 'tool_use') {
      content.push({ type: 'tool_use', id: b.id || `call_${Date.now().toString(36)}_${n++}`, name: b.name, input: b.input || {} });
    }
  }
  if (!content.some((b) => b.type !== 'thinking')) content.push({ type: 'text', text: '' });
  return content;
}

function anthropicUsage(u) {
  return { input_tokens: u.input_tokens || 0, cache_read_input_tokens: u.cache_read_input_tokens || 0, cache_creation_input_tokens: 0, output_tokens: u.output_tokens || 0 };
}

/** A whole message as server-sent events, in the order the Anthropic API sends them. */
function* events(msg) {
  yield ['message_start', { type: 'message_start', message: { ...msg, content: [], stop_reason: null, stop_sequence: null, usage: { ...msg.usage, output_tokens: 0 } } }];
  for (const [index, b] of msg.content.entries()) {
    if (b.type === 'text') {
      yield ['content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }];
      if (b.text) yield ['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } }];
    } else if (b.type === 'thinking') {
      yield ['content_block_start', { type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '', signature: '' } }];
      if (b.thinking) yield ['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking: b.thinking } }];
      yield ['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: b.signature } }];
    } else if (b.type === 'tool_use') {
      yield ['content_block_start', { type: 'content_block_start', index, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } }];
      yield ['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }];
    }
    yield ['content_block_stop', { type: 'content_block_stop', index }];
  }
  yield ['message_delta', { type: 'message_delta', delta: { stop_reason: msg.stop_reason, stop_sequence: null }, usage: { output_tokens: msg.usage.output_tokens } }];
  yield ['message_stop', { type: 'message_stop' }];
}

/** At most `n` upstream calls at once (the free key allowed about two per model, A64). */
// How providers word a request longer than the model's context window.
const CONTEXT_ERROR = /context[_ ]length|context window|maximum context|too many tokens|prompt is too long|input is too long|reduce the length/i;

function semaphore(n) {
  let active = 0;
  const queue = [];
  const release = () => { active -= 1; if (queue.length) { active += 1; queue.shift()(); } };
  return async () => {
    if (active < n) { active += 1; return release; }
    await new Promise((r) => queue.push(r));
    return release;
  };
}

/**
 * Start the router. Options:
 *   upstream: {provider ('openrouter'|'openai-compat'), baseUrl, model, prices {input, output, cacheRead}, extraBody, maxTokens}
 *   ledger: {file, run, config, ceilingUsd, ceilingTokens, runMaxUsd, runMaxTokens}
 *   logFile, stopFile, port (0: any), socket (a Unix socket path instead of a port: a build's sandbox has no
 *   network, A87), maxParallel, adapterOptions (tests: fetchImpl, sleep, maxRetries...)
 * Returns {port (null on a socket), socket, close(), stats()}.
 */
function start({ upstream, ledger: lg, logFile = null, stopFile = null, port = 0, socket = null, maxParallel = 2, adapterOptions = {} }) {
  const direct = upstream.provider === 'anthropic';
  const key = direct ? process.env[upstream.keyEnv || 'ECCODE_ANTHROPIC_KEY'] : null;
  if (direct && !key) return Promise.reject(new Error(`no Anthropic key: ${upstream.keyEnv || 'ECCODE_ANTHROPIC_KEY'} is not set`));
  if (direct && !pricing.priceOf(upstream.model, upstream.prices || null)) return Promise.reject(new Error(`no price is known for ${upstream.model}; spending cannot be tracked`));
  const base = String(upstream.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
  const fetchImpl = adapterOptions.fetchImpl || fetch;
  const adapter = direct ? { costOf: (u) => pricing.costOf(upstream.model, u, upstream.prices || null), state: null } : openai.create({
    model: upstream.model,
    provider: upstream.provider || 'openai-compat',
    baseUrl: upstream.baseUrl || null,
    prices: upstream.prices || { input: 0, output: 0, cacheRead: 0 },
    maxTokens: upstream.maxTokens || 32000,
    temperature: 0,
    stream: true,
    extraBody: upstream.extraBody || null,
    ...adapterOptions,
  });
  // This run's totals so far: from the ledger when the run is resumed after a restart.
  const mine = ledger.entries(lg.file).filter((e) => e.run === lg.run);
  const last = mine[mine.length - 1] || {};
  const run = { tokens: Number(last.tokens || 0), usd: Number(last.costUsd || 0), requests: Number(last.requests || 0), stopped: null };
  const gate = semaphore(maxParallel);
  let n = 0;

  const log = (entry) => { if (logFile) { try { fs.appendFileSync(logFile, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`); } catch { /* no log */ } } };
  const stop = (reason) => {
    run.stopped = reason;
    if (stopFile) { try { fs.mkdirSync(path.dirname(stopFile), { recursive: true }); fs.writeFileSync(stopFile, `${reason}\n`); } catch { /* no stop file */ } }
  };
  /** Why a new request may not go out, or null. The whole ledger (every run) and this run. */
  const overCeiling = () => {
    if (run.stopped) return run.stopped;
    const allTokens = ledger.spentTokens(lg.file);
    const allUsd = ledger.spent(lg.file);
    if (lg.ceilingTokens > 0 && allTokens >= lg.ceilingTokens) return `budget: the ledger's token ceiling (${allTokens} of ${lg.ceilingTokens})`;
    if (lg.ceilingUsd > 0 && allUsd >= lg.ceilingUsd) return `budget: the ledger's USD ceiling ($${allUsd.toFixed(4)} of $${lg.ceilingUsd})`;
    if (lg.runMaxTokens > 0 && run.tokens >= lg.runMaxTokens) return `budget: this build's token ceiling (${run.tokens} of ${lg.runMaxTokens})`;
    if (lg.runMaxUsd > 0 && run.usd >= lg.runMaxUsd) return `budget: this build's USD ceiling ($${run.usd.toFixed(4)} of $${lg.runMaxUsd})`;
    return null;
  };
  const sendJson = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const apiError = (type, message) => ({ type: 'error', error: { type, message } });

  /** A served request's usage into this run's totals and the ledger. Returns its cost. */
  function account(u) {
    const tokens = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0);
    const usd = adapter.costOf(u) || 0;
    run.tokens += tokens;
    run.usd += usd;
    run.requests += 1;
    ledger.record(lg.file, { run: lg.run, model: upstream.model, config: lg.config || 'cc', costUsd: run.usd, tokens: run.tokens, requests: run.requests, final: false });
    return usd;
  }

  const anthropicHeaders = (req) => {
    const h = { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': req.headers['anthropic-version'] || '2023-06-01' };
    const beta = betaHeader(req.headers['anthropic-beta']);
    if (beta) h['anthropic-beta'] = beta;
    return h;
  };

  /** Token counting is free on the Anthropic API: asked of it with the forced model, estimated if it fails. */
  async function countTokens(req, res, body) {
    const estimate = { input_tokens: Math.ceil(JSON.stringify(body).length / 3.5) };
    if (!direct) return sendJson(res, 200, estimate);
    try {
      const up = await fetchImpl(`${base}/v1/messages/count_tokens`, { method: 'POST', headers: anthropicHeaders(req), body: JSON.stringify(forAnthropic(body, upstream.model)), signal: AbortSignal.timeout(60000) });
      const text = await up.text();
      if (up.status === 200) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(text); }
    } catch { /* estimated below */ }
    return sendJson(res, 200, estimate);
  }

  /** The Anthropic pass-through: the request out (model forced), the reply back unchanged, its usage to the ledger. */
  async function passThrough(req, res, body, id, t0) {
    const release = await gate();
    const abort = new AbortController();
    res.on('close', () => { if (!res.writableFinished) abort.abort(); });
    let up;
    try {
      up = await fetchImpl(`${base}/v1/messages`, { method: 'POST', headers: anthropicHeaders(req), body: JSON.stringify(forAnthropic(body, upstream.model)), signal: abort.signal });
    } catch (err) {
      release();
      const why = (err && err.cause && err.cause.code) || (err && err.message) || String(err);
      log({ n: id, ms: Date.now() - t0, error: `no answer: ${String(why).slice(0, 200)}` });
      return sendJson(res, 529, apiError('overloaded_error', `ECCode router: Anthropic did not answer (${why})`));
    }
    const asked = { model: body.model || null, effort: (body.output_config && body.output_config.effort) || null, thinking: (body.thinking && body.thinking.type) || null, max_tokens: body.max_tokens || null, beta: betaHeader(req.headers['anthropic-beta']) };
    if (up.status !== 200) {
      const text = await up.text().catch(() => '');
      release();
      if (up.status === 401 || up.status === 403) stop(`auth: Anthropic refused the key (${up.status}: ${text.slice(0, 160)})`);
      else if (PAYMENT_ERROR.test(text)) stop(`payment: Anthropic refused for lack of credit or a spend limit (${text.slice(0, 160)})`);
      log({ n: id, ms: Date.now() - t0, status: up.status, error: text.slice(0, 300), ...asked });
      const headers = { 'content-type': up.headers.get('content-type') || 'application/json' };
      if (up.headers.get('retry-after')) headers['retry-after'] = up.headers.get('retry-after');
      res.writeHead(up.status, headers);
      return res.end(text);
    }
    const acc = { usage: {}, stop_reason: null, model: null, error: null };
    if (String(up.headers.get('content-type') || '').includes('text/event-stream')) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      const dec = new TextDecoder();
      let buf = '';
      try {
        for await (const chunk of up.body) {
          res.write(chunk);
          buf += dec.decode(chunk, { stream: true });
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (line.startsWith('data:')) { try { usageFromEvent(acc, JSON.parse(line.slice(5))); } catch { /* not JSON */ } }
          }
        }
      } catch (err) { acc.error = acc.error || { message: `stream cut: ${err && err.message}` }; }
      res.end();
    } else {
      const text = await up.text();
      try { const j = JSON.parse(text); Object.assign(acc.usage, j.usage || {}); acc.stop_reason = j.stop_reason || null; acc.model = j.model || null; } catch { /* not JSON */ }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(text);
    }
    release();
    const u = acc.usage;
    const usd = account(u);
    log({ n: id, ms: Date.now() - t0, served_by: acc.model, ...asked, input: u.input_tokens || 0, cache_read: u.cache_read_input_tokens || 0, cache_write: u.cache_creation_input_tokens || 0, output: u.output_tokens || 0, usd, stop_reason: acc.stop_reason, error: acc.error ? String(acc.error.message || acc.error.type || 'error').slice(0, 200) : undefined, run_tokens: run.tokens, run_usd: run.usd });
    return undefined;
  }

  async function messages(req, res, body) {
    const id = ++n;
    const t0 = Date.now();
    const refused = overCeiling();
    if (refused) {
      stop(refused);
      log({ n: id, refused });
      return sendJson(res, 400, apiError('invalid_request_error', `ECCode router: ${refused}. The build stops here.`));
    }
    if (direct) return passThrough(req, res, body, id, t0);
    const wantsThinking = Boolean(body.thinking && body.thinking.type && body.thinking.type !== 'disabled');
    const streaming = Boolean(body.stream);
    let ping = null;
    if (streaming) {
      // The headers and pings go out at once: the provider may make us wait (capacity, rate limits).
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      ping = setInterval(() => { try { res.write('event: ping\ndata: {"type": "ping"}\n\n'); } catch { /* closed */ } }, 15000);
    }
    const release = await gate();
    let reply;
    try {
      const fns = toFunctions(body.tools);
      const { extra, rest } = splitSystem(body.messages);
      reply = await adapter.send({ system: [systemText(body.system), ...extra].filter(Boolean).join('\n\n'), messages: toLoop(rest), tools: fns.length ? fns : undefined });
    } catch (err) {
      release();
      if (ping) clearInterval(ping);
      const payment = err.status === 402 && !/in_flight_budget/.test(err.message);
      if (payment) stop(`payment: the provider refused for lack of credit (${String(err.message).slice(0, 160)})`);
      log({ n: id, ms: Date.now() - t0, error: String(err.message).slice(0, 300), status: err.status || null });
      // A context overflow is named as Anthropic names it, so Claude Code compacts the conversation; another
      // refusal of the request itself is a 400 (no retry of the same request); anything else is "overloaded",
      // which Claude Code retries with backoff.
      const tooLong = !payment && CONTEXT_ERROR.test(String(err.message));
      const refused = !payment && !tooLong && err.status >= 400 && err.status < 500 && ![402, 408, 409, 429].includes(err.status);
      const type = payment || tooLong || refused ? 'invalid_request_error' : 'overloaded_error';
      const message = payment ? `ECCode router: ${run.stopped}. The build stops here.`
        : tooLong ? `prompt is too long: the provider's context window was exceeded (${String(err.message).slice(0, 200)})`
          : refused ? `ECCode router: the provider refused the request: ${String(err.message).slice(0, 300)}`
            : `ECCode router: the provider failed after its retries: ${String(err.message).slice(0, 300)}`;
      if (streaming) { res.write(`event: error\ndata: ${JSON.stringify(apiError(type, message))}\n\n`); return res.end(); }
      return sendJson(res, type === 'overloaded_error' ? 529 : 400, apiError(type, message));
    }
    release();
    if (ping) clearInterval(ping);
    const u = reply.usage || {};
    const tokens = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.output_tokens || 0);
    const usd = adapter.costOf(u);
    run.tokens += tokens;
    run.usd += usd;
    run.requests += 1;
    ledger.record(lg.file, { run: lg.run, model: upstream.model, config: lg.config || 'cc', costUsd: run.usd, tokens: run.tokens, requests: run.requests, final: false });
    const msg = { id: `msg_eccode_${Date.now().toString(36)}_${id}`, type: 'message', role: 'assistant', model: body.model || upstream.model, content: toAnthropic(reply, { thinking: wantsThinking }), stop_reason: reply.stop_reason || 'end_turn', stop_sequence: null, usage: anthropicUsage(u) };
    log({ n: id, ms: Date.now() - t0, waited_ms: reply.waited_ms || 0, served_by: reply.served_by || null, input: u.input_tokens || 0, cache_read: u.cache_read_input_tokens || 0, output: u.output_tokens || 0, usd, stop_reason: msg.stop_reason, finish_reason: reply.finish_reason || null, tools: msg.content.filter((b) => b.type === 'tool_use').map((b) => b.name), run_tokens: run.tokens, run_usd: run.usd });
    if (!streaming) return sendJson(res, 200, msg);
    for (const [event, data] of events(msg)) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return res.end();
  }

  const server = http.createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { raw += d; });
    req.on('end', async () => {
      const url = String(req.url || '').split('?')[0];
      try {
        if (req.method === 'GET' && (url === '/' || url === '/health')) return sendJson(res, 200, { ok: true, model: upstream.model, run: lg.run, tokens: run.tokens, usd: run.usd, stopped: run.stopped });
        if (req.method !== 'POST') return sendJson(res, 404, apiError('not_found_error', `not served: ${req.method} ${url}`));
        let body;
        try { body = JSON.parse(raw || '{}'); } catch { return sendJson(res, 400, apiError('invalid_request_error', 'body is not JSON')); }
        if (url === '/v1/messages/count_tokens') return await countTokens(req, res, body);
        if (url === '/v1/messages') return await messages(req, res, body);
        return sendJson(res, 404, apiError('not_found_error', `not served: POST ${url}`));
      } catch (err) {
        log({ error: `router: ${err && err.stack ? err.stack.slice(0, 400) : err}` });
        if (!res.headersSent) sendJson(res, 500, apiError('api_error', `ECCode router failed: ${err && err.message}`));
        else res.end();
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    const done = () => resolve({
      port: socket ? null : server.address().port,
      socket,
      close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); }),
      stats: () => ({ ...run }),
      state: adapter.state,
    });
    if (socket) { try { fs.unlinkSync(socket); } catch { /* none */ } server.listen(socket, done); } else server.listen(port, '127.0.0.1', done);
  });
}

module.exports = { start, toLoop, toFunctions, toAnthropic, systemText, splitSystem, encodeSig, decodeSig, events, forAnthropic, betaHeader, usageFromEvent };

// CLI: node ccrouter.js --config <file.json> [--port-file <file>]: runs until killed, prints the port (or the
// socket, when the config names one).
if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const cfg = JSON.parse(fs.readFileSync(get('--config'), 'utf8'));
  start(cfg).then((r) => {
    if (get('--port-file')) fs.writeFileSync(get('--port-file'), `${r.port}\n`);
    process.stdout.write(`ccrouter listening on ${r.socket || `127.0.0.1:${r.port}`} for ${cfg.upstream.model}\n`);
  }).catch((e) => { process.stderr.write(`ccrouter: ${e.message}\n`); process.exit(1); });
}

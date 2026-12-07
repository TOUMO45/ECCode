'use strict';
// An adapter for chat-completions APIs in the OpenAI format (DeepSeek and
// others). Capabilities it needs from the model: function calling. The loop's
// conversation (Anthropic content blocks) is translated to chat messages on
// the way out and back on the way in, so the loop and the tools are the same
// for every provider.
//
// The two tools are declared as plain functions with the same commands as the
// Anthropic-defined bash and text-editor tools, described by what they do and
// nothing more: that description is all a FREE run tells the model about them.
//
// Reasoning ("reasoning_content", thinking mode): providers differ on whether
// it must be sent back. "auto" sends it back and, if the API rejects that,
// stops sending it for the rest of the run; the mode used is recorded.

const { UnsupportedError } = require('../configs');

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'bash',
      description: 'Run a shell command with bash in the repository and return its combined stdout and stderr. The working directory carries over from one command to the next; commands get no input (stdin is closed). A process started in the background (&) is stopped when its command ends: to try a server, start it and send it requests in the same command. Pass restart: true to reset the shell to the repository root.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'The shell command to run.' },
          restart: { type: 'boolean', description: 'Set to true to restart the shell instead of running a command.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'str_replace_based_edit_tool',
      description: 'View, create and edit files. view: show a file with line numbers (optionally only view_range [start, end], end -1 for the end of the file) or list a directory. create: write file_text to path. str_replace: replace old_str, which must occur exactly once in the file, with new_str. insert: insert insert_text after line insert_line (0 inserts at the start).',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', enum: ['view', 'create', 'str_replace', 'insert'] },
          path: { type: 'string', description: 'Path of the file or directory.' },
          file_text: { type: 'string' },
          old_str: { type: 'string' },
          new_str: { type: 'string' },
          insert_line: { type: 'integer' },
          insert_text: { type: 'string' },
          view_range: { type: 'array', items: { type: 'integer' } },
        },
        required: ['command', 'path'],
      },
    },
  },
];

// passback: the field the provider expects reasoning sent back in.
// extraBody: fields every request carries (OpenRouter: report each call's charge).
const PROVIDERS = {
  deepseek: { baseUrl: 'https://api.deepseek.com', keyEnv: 'DEEPSEEK_API_KEY', balance: 'deepseek', passback: 'reasoning_content', extraBody: {} },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY', balance: 'openrouter', passback: 'reasoning_details', extraBody: { usage: { include: true } } },
  'openai-compat': { baseUrl: null, keyEnv: 'OPENAI_API_KEY', balance: null, passback: 'reasoning_content', extraBody: {} },
};

// Statuses that say "busy or briefly down": waited out patiently (see post()).
const TRANSIENT = new Set([408, 429, 502, 503, 504, 520, 521, 522, 523, 524]);
// Statuses retried a few times only: a 500 can be a request the server will never accept.
const RETRYABLE = new Set([409, 500]);

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Anthropic-format conversation -> chat messages. `passback` is false (no
 * reasoning sent back), true or 'reasoning_content' (the text, DeepSeek's
 * field), or 'reasoning_details' (the structured blocks, unchanged: OpenRouter).
 */
function toChat(system, messages, passback) {
  const field = passback === true ? 'reasoning_content' : passback;
  const out = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'user') {
      if (typeof m.content === 'string') { out.push({ role: 'user', content: m.content }); continue; }
      for (const b of m.content) {
        if (b.type === 'tool_result') out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: typeof b.content === 'string' ? b.content : JSON.stringify(b.content) });
        else if (b.type === 'text') out.push({ role: 'user', content: b.text });
      }
      continue;
    }
    const text = m.content.filter((b) => b.type === 'text').map((b) => (b.raw !== undefined ? b.raw : b.text)).join('\n');
    // Arguments go back exactly as the model wrote them when they are valid JSON; malformed ones
    // (already answered with an error) go back re-encoded, or the provider rejects the whole request.
    const argsOf = (b) => {
      if (typeof b.raw_arguments === 'string') {
        try { JSON.parse(b.raw_arguments); return b.raw_arguments; } catch { /* re-encode below */ }
      }
      return JSON.stringify(b.input);
    };
    const calls = m.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: argsOf(b) } }));
    const blocks = m.content.filter((b) => b.type === 'reasoning');
    const reasoning = blocks.map((b) => b.text || '').join('');
    const details = blocks.flatMap((b) => b.details || []);
    const msg = { role: 'assistant', content: text || (calls.length ? '' : ' ') };
    if (calls.length) msg.tool_calls = calls;
    if (field === 'reasoning_content' && reasoning) msg.reasoning_content = reasoning;
    if (field === 'reasoning_details' && details.length) msg.reasoning_details = details;
    out.push(msg);
  }
  return out;
}

const FINISH = { stop: 'end_turn', tool_calls: 'tool_use', length: 'max_tokens', content_filter: 'refusal' };

/**
 * Some models (MiniMax) put their reasoning inline: content starts with
 * <think>...</think>, the closing tag missing when a tool call follows. The
 * visible text is what the loop reads (a DONE inside the reasoning is not the
 * answer); the raw content goes back to the model unchanged.
 */
function splitThink(content) {
  const s = content || '';
  const open = /^\s*<think>/.exec(s);
  if (!open) return null;
  const rest = s.slice(open[0].length);
  const close = rest.indexOf('</think>');
  if (close >= 0) return { think: rest.slice(0, close), visible: rest.slice(close + '</think>'.length).trim() };
  // No closing tag (a serving stack may drop it): the reasoning ends at the first blank lines;
  // without them it is all reasoning (as before a tool call).
  const gap = rest.search(/\n[ \t]*\n[ \t]*\n/);
  if (gap >= 0) return { think: rest.slice(0, gap), visible: rest.slice(gap).trim() };
  return { think: rest, visible: '' };
}

/**
 * Tool calls a serving stack failed to convert, left in the text: MiniMax's own
 * format (<minimax:tool_call><invoke name="..."><parameter name="k">v</parameter>...)
 * and the common <tool_call>{"name": ..., "arguments": {...}}</tool_call>. Returns
 * [{name, input}] in order, or [] when there are none.
 */
const NON_STRING_PARAMS = new Set(['view_range', 'insert_line', 'restart']);
function textToolCalls(text) {
  const calls = [];
  if (!text) return calls;
  for (const inv of text.matchAll(/<invoke name="([^"]+)">([\s\S]*?)<\/invoke>/g)) {
    const input = {};
    for (const p of inv[2].matchAll(/<parameter name="([^"]+)">([\s\S]*?)<\/parameter>/g)) {
      let v = p[2].replace(/^\n/, '').replace(/\n$/, '');
      if (NON_STRING_PARAMS.has(p[1])) { try { v = JSON.parse(v); } catch { /* keep the text */ } }
      input[p[1]] = v;
    }
    calls.push({ name: inv[1], input });
  }
  for (const tc of text.matchAll(/<tool_call>\s*(\{[\s\S]*?\})\s*<\/tool_call>/g)) {
    try {
      const j = JSON.parse(tc[1]);
      const args = typeof j.arguments === 'string' ? JSON.parse(j.arguments) : j.arguments || j.parameters || {};
      if (j.name) calls.push({ name: j.name, input: args });
    } catch { /* not a tool call */ }
  }
  return calls;
}

/** One chat completion -> {content (Anthropic blocks), stop_reason, usage}. */
function fromChat(body) {
  const choice = (body.choices || [])[0];
  if (!choice || !choice.message) throw new ApiError(null, `response without a message: ${JSON.stringify(body).slice(0, 300)}`);
  const msg = choice.message;
  const content = [];
  // DeepSeek names it reasoning_content; OpenRouter reasoning, with reasoning_details to send back.
  const reasoningText = msg.reasoning_content || msg.reasoning || '';
  if (reasoningText || (Array.isArray(msg.reasoning_details) && msg.reasoning_details.length)) {
    content.push({ type: 'reasoning', text: reasoningText, ...(Array.isArray(msg.reasoning_details) ? { details: msg.reasoning_details } : {}) });
  }
  if (msg.content) {
    const split = splitThink(msg.content);
    content.push(split ? { type: 'text', text: split.visible, raw: msg.content } : { type: 'text', text: msg.content });
  }
  for (const tc of msg.tool_calls || []) {
    const raw = tc.function && tc.function.arguments;
    let input;
    try {
      input = raw ? JSON.parse(raw) : {};
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('not an object');
    } catch {
      // Malformed arguments reach the executor as such, which answers with an error the model can read.
      input = { malformed_arguments: String(raw).slice(0, 2000) };
    }
    content.push({ type: 'tool_use', id: tc.id, name: tc.function && tc.function.name, input, raw_arguments: raw });
  }
  // No structured tool call, but tool calls in the text: the serving stack did not convert
  // them. They are the model's calls all the same; recovered, and counted (recovered: true).
  if (!content.some((b) => b.type === 'tool_use') && msg.content) {
    textToolCalls(msg.content).forEach((c, i) => {
      content.push({ type: 'tool_use', id: `text_call_${Date.now().toString(36)}_${i}`, name: c.name, input: c.input, recovered: true });
    });
  }
  const u = body.usage || {};
  // Cached prompt tokens: DeepSeek's own field, else the OpenAI-format one routers use.
  const hit = Number(u.prompt_cache_hit_tokens !== undefined ? u.prompt_cache_hit_tokens : (u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) || 0);
  const miss = u.prompt_cache_miss_tokens !== undefined ? Number(u.prompt_cache_miss_tokens) : Math.max(0, Number(u.prompt_tokens || 0) - hit);
  const usage = { input_tokens: miss, cache_read_input_tokens: hit, cache_creation_input_tokens: 0, output_tokens: Number(u.completion_tokens || 0) };
  // A router that bills per request may report the charge itself: kept as measured cost.
  if (typeof u.cost === 'number') usage.reported_cost_usd = u.cost;
  const recovered = content.some((b) => b.recovered);
  const stop = recovered ? 'tool_use' : FINISH[choice.finish_reason] || (content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn');
  return { content, stop_reason: stop, stop_details: stop === 'refusal' ? { type: 'refusal', category: choice.finish_reason } : null, usage, model: body.model, finish_reason: choice.finish_reason, served_by: body.provider || null };
}

/**
 * A streamed reply (server-sent events) put back together in the shape of a non-streamed one (A69).
 * The server's gateway cuts a non-streamed reply at about 120 s with a 502; a stream keeps sending.
 */
async function readStream(stream) {
  const dec = new TextDecoder();
  let buf = '';
  let content = '';
  let reasoning = '';
  const details = [];
  const calls = [];
  let finish = null;
  let usage = null;
  let model = null;
  let provider = null;
  let error = null;
  const take = (line) => {
    const t = line.trim();
    if (!t.startsWith('data:')) return;
    const data = t.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let j;
    try { j = JSON.parse(data); } catch { return; }
    if (j.error) error = j.error;
    if (j.usage) usage = j.usage;
    if (j.model) model = j.model;
    if (j.provider) provider = j.provider;
    const c = (j.choices || [])[0];
    if (!c) return;
    const d = c.delta || {};
    if (typeof d.content === 'string') content += d.content;
    const r = d.reasoning_content !== undefined && d.reasoning_content !== null ? d.reasoning_content : d.reasoning;
    if (typeof r === 'string') reasoning += r;
    // OpenRouter's structured reasoning arrives in pieces too: the pieces of one block share its index
    // (A87: without this, streamed replies lost it and it was never sent back).
    for (const rd of Array.isArray(d.reasoning_details) ? d.reasoning_details : []) {
      if (!rd || typeof rd !== 'object') continue;
      const k = Number.isInteger(rd.index) ? rd.index : details.length;
      const cur = details[k];
      if (!cur) { details[k] = { ...rd }; continue; }
      for (const f of ['text', 'summary', 'data']) if (typeof rd[f] === 'string') cur[f] = (cur[f] || '') + rd[f];
      for (const [f, v] of Object.entries(rd)) if (!['text', 'summary', 'data'].includes(f) && v !== undefined && v !== null) cur[f] = v;
    }
    for (const tc of d.tool_calls || []) {
      const k = Number.isInteger(tc.index) ? tc.index : calls.length;
      const cur = calls[k] || (calls[k] = { id: '', type: 'function', function: { name: '', arguments: '' } });
      if (tc.id) cur.id = tc.id;
      if (tc.function && tc.function.name) cur.function.name += tc.function.name;
      if (tc.function && typeof tc.function.arguments === 'string') cur.function.arguments += tc.function.arguments;
    }
    if (c.finish_reason) finish = c.finish_reason;
  };
  for await (const chunk of stream) {
    buf += typeof chunk === 'string' ? chunk : dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { take(buf.slice(0, i)); buf = buf.slice(i + 1); }
  }
  if (buf) take(buf);
  const message = { role: 'assistant', content: content || null };
  if (reasoning) message.reasoning_content = reasoning;
  if (details.some(Boolean)) message.reasoning_details = details.filter(Boolean);
  const tool = calls.filter(Boolean);
  if (tool.length) message.tool_calls = tool;
  return { ...(error ? { error } : {}), choices: [{ index: 0, finish_reason: finish, message }], usage: usage || {}, model, provider };
}

function create({ model, provider = 'deepseek', baseUrl = null, apiKeyEnv = null, prices = null, maxTokens = null, reasoningPassback = 'auto', reasoningEffort = null, stream = false, temperature = null, extraBody = null, fetchImpl = globalThis.fetch, maxRetries = 4, maxInFlightWaits = 12, maxWaitMs = 2 * 60 * 60 * 1000, timeoutMs = 20 * 60 * 1000, maxTimeouts = 3, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const p = PROVIDERS[provider];
  if (!p) throw new UnsupportedError(`unknown provider ${provider}`);
  const base = (baseUrl || p.baseUrl || '').replace(/\/$/, '');
  if (!base) throw new UnsupportedError(`provider ${provider} needs --base-url`);
  if (!prices || !(prices.input >= 0) || !(prices.output >= 0)) throw new UnsupportedError(`no price is known for ${model}; pass --price-input, --price-output (and --price-cache-read) in USD per million tokens so spending can be tracked`);
  const keyName = apiKeyEnv || p.keyEnv;
  // Without the variable, the request carries a placeholder that the network proxy replaces with the saved key.
  const key = process.env[keyName] || 'proxy-injected';
  const outLimit = maxTokens || (/reasoner/.test(model) ? 32768 : 8192);
  let passback = reasoningPassback === 'none' ? false : p.passback;
  const state = { reasoningPassback: reasoningPassback === 'auto' ? `auto(${p.passback})` : reasoningPassback, keySource: process.env[keyName] ? `env ${keyName}` : 'network proxy', servedBy: {} };

  // Time spent waiting on the provider (rate limits, capacity) for the last request.
  let waitedMs = 0;
  const wait = async (ms) => { waitedMs += ms; await sleep(ms); };

  async function post(path, body) {
    let attempt = 0;
    let inFlightWaits = 0;
    let transientWaits = 0;
    let timeouts = 0;
    waitedMs = 0;
    // A provider that is busy, rate-limited or briefly unreachable: wait as it asks
    // (Retry-After) or with growing pauses up to two minutes, for up to maxWaitMs per
    // request, however many times. The loop does not count this time against the model.
    // Every wait is said on stderr (the run's .err file): a stall must explain itself (A68: a probe sat
    // 90 minutes in silent retries).
    const say = (why) => { try { process.stderr.write(`[${new Date().toISOString()}] provider wait ${transientWaits + 1}: ${why}\n`); } catch { /* no stderr */ } };
    const transient = async (retryAfter, why = '') => {
      if (waitedMs >= maxWaitMs) return false;
      say(why || 'transient');
      transientWaits += 1;
      await wait(1000 * Math.min(120, retryAfter > 0 ? retryAfter : 10 * transientWaits));
      return true;
    };
    while (true) {
      let res;
      let text;
      let streamed = null;
      try {
        res = await fetchImpl(`${base}${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
        // A61/A69: a streamed reply is read as it comes; an error status is read as text either way.
        if (res.ok && body && body.stream && res.body) streamed = await readStream(res.body);
        else text = await res.text();
      } catch (err) {
        // No reply within timeoutMs. A slow model filling a large max_tokens hits this
        // the same way on every retry (A54: about 35 tokens/s, so 32000 tokens take over
        // 15 minutes), so the retry asks for half the output, and the request fails after
        // maxTimeouts of these instead of retrying for hours.
        if (err && (err.name === 'TimeoutError' || (err.cause && err.cause.name === 'TimeoutError'))) {
          timeouts += 1;
          try { process.stderr.write(`[${new Date().toISOString()}] request timeout ${timeouts} of ${maxTimeouts} (no reply in ${Math.round(timeoutMs / 60000)} min)\n`); } catch { /* no stderr */ }
          if (timeouts >= maxTimeouts) throw new ApiError(null, `no reply within ${Math.round(timeoutMs / 60000)} minutes, ${timeouts} times`);
          if (body && body.max_tokens > 4096) body = { ...body, max_tokens: Math.max(4096, Math.floor(body.max_tokens / 2)) };
          state.timeouts = (state.timeouts || 0) + 1;
          continue;
        }
        // Connection reset, DNS: transient.
        if (await transient(0, `network: ${err && (err.cause && err.cause.code || err.message)}`)) continue;
        throw new ApiError(null, `network error: ${err.cause && err.cause.code || err.message}`);
      }
      if (res.ok && streamed) {
        const sc = (streamed.choices || [])[0] || {};
        // The server may end a stream itself ("abort", seen on the free tier at capacity): try again.
        if ((sc.finish_reason === 'abort' || streamed.error) && (await transient(0, `stream ended by the server: ${sc.finish_reason || JSON.stringify(streamed.error).slice(0, 120)}`))) continue;
        if (streamed.error) throw new ApiError(res.status, `stream error: ${JSON.stringify(streamed.error).slice(0, 200)}`);
        return streamed;
      }
      if (res.ok) {
        let json;
        try {
          json = JSON.parse(text);
        } catch {
          // A gateway's HTML error page with status 200: transient.
          if (await transient(0, `unreadable 200: ${String(text).slice(0, 120)}`)) continue;
          throw new ApiError(res.status, `unreadable response: ${text.slice(0, 200)}`);
        }
        const choice = (json.choices || [])[0];
        if (choice && choice.finish_reason === 'insufficient_system_resource' && (await transient(0, 'insufficient_system_resource'))) continue;
        return json;
      }
      const retryAfter = Number(res.headers && res.headers.get && res.headers.get('retry-after'));
      if (TRANSIENT.has(res.status) && (await transient(retryAfter, `${res.status} ${String(text).slice(0, 160)}`))) continue;
      // OpenRouter refuses with 402 while other requests are in flight on a low balance:
      // temporary by its own account ("retry after in-flight requests settle").
      const inFlight = res.status === 402 && /in_flight_budget/.test(text);
      if (inFlight && inFlightWaits++ < maxInFlightWaits) {
        await wait(1000 * Math.min(60, retryAfter > 0 ? retryAfter : 5 * inFlightWaits));
        continue;
      }
      if (RETRYABLE.has(res.status) && attempt++ < maxRetries) {
        await wait(1000 * 2 ** attempt);
        continue;
      }
      throw new ApiError(res.status, `${res.status}: ${text.slice(0, 400)}`);
    }
  }

  return {
    name: provider,
    model,
    tools: TOOLS,
    capabilities: { nativeToolUse: true, tools: ['function:bash', 'function:str_replace_based_edit_tool'] },
    state,
    costOf: (usage) => {
      // The provider's own charge when it reports one; otherwise tokens x the given prices.
      if (typeof usage.reported_cost_usd === 'number') return usage.reported_cost_usd;
      const read = prices.cacheRead !== undefined ? prices.cacheRead : prices.input;
      return ((usage.input_tokens || 0) * prices.input + (usage.cache_read_input_tokens || 0) * read + (usage.output_tokens || 0) * prices.output) / 1e6;
    },
    async send({ system, messages, tools, effort = null }) {
      const body = () => ({ model, messages: toChat(system, messages, passback), tools, max_tokens: outLimit, stream: false, ...p.extraBody, ...(extraBody || {}), ...((effort || reasoningEffort) ? { reasoning_effort: effort || reasoningEffort } : {}), ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}), ...(temperature !== null && temperature !== undefined ? { temperature } : {}) });
      const tally = (r) => {
        // Which upstream served each response (a router may spread one run over several).
        if (r.served_by) state.servedBy[r.served_by] = (state.servedBy[r.served_by] || 0) + 1;
        r.waited_ms = waitedMs;
        return r;
      };
      try {
        return tally(fromChat(await post('/chat/completions', body())));
      } catch (err) {
        // A provider that refuses reasoning sent back: stop sending it, once, and say so.
        if (reasoningPassback === 'auto' && passback && err.status === 400 && /reasoning/i.test(err.message)) {
          passback = false;
          state.reasoningPassback = 'auto(none)';
          return tally(fromChat(await post('/chat/completions', body())));
        }
        throw err;
      }
    },
    /** The account balance, when the provider reports one: {currency, total} or null. */
    async balance() {
      if (!p.balance) return null;
      try {
        const res = await fetchImpl(`${base}${p.balance === 'openrouter' ? '/credits' : '/user/balance'}`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30000) });
        if (!res.ok) return null;
        const j = await res.json();
        if (p.balance === 'openrouter') {
          const d = j.data || {};
          return { currency: 'USD', total: Number(d.total_credits || 0) - Number(d.total_usage || 0) };
        }
        const info = (j.balance_infos || [])[0];
        return info ? { currency: info.currency, total: Number(info.total_balance) } : null;
      } catch {
        return null;
      }
    },
  };
}

module.exports = { readStream, create, toChat, fromChat, splitThink, textToolCalls, TOOLS, PROVIDERS, ApiError };

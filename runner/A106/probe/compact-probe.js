'use strict';
// Compaction-threshold probe (adapted from runner/A104/dry/fake-ollama.js).
// Stands in for the model API. Each main-loop turn: reports usage.input_tokens = BASE + STEP * (tool results
// in the conversation) and calls the read-only Glob tool, so the conversation grows one turn at a time.
// A compaction request (Claude Code asking for a summary) is answered with a short summary and logged, so
// the reported size just before it gives Claude Code's auto-compact trigger point.
const http = require('http');
const fs = require('fs');
const zlib = require('zlib');
const LOG = process.argv[2];
const PORT = Number(process.argv[3]);
const BASE = Number(process.env.PROBE_BASE || 9000);
const STEP = Number(process.env.PROBE_STEP || 500);
const MAX_TURNS = Number(process.env.PROBE_MAX_TURNS || 70);
let mainTurns = 0;

const textOf = (c) => (typeof c === 'string' ? c : JSON.stringify(c || ''));

http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    let raw = Buffer.concat(chunks);
    if (/gzip/.test(req.headers['content-encoding'] || '')) raw = zlib.gunzipSync(raw);
    let body = {};
    try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch { /* not JSON */ }
    if (req.url.startsWith('/v1/messages/count_tokens')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ input_tokens: 1000 }));
    }
    if (!req.url.startsWith('/v1/messages')) { res.writeHead(200); return res.end('Ollama is running'); }
    const msgs = body.messages || [];
    const all = JSON.stringify(msgs);
    const last = msgs.length ? textOf(msgs[msgs.length - 1].content) : '';
    const sys = textOf(body.system);
    const results = (all.match(/"type":"tool_result"/g) || []).length;
    const isCompact = /detailed summary|summary of the conversation|summarize the conversation|<summary>/i.test(last) && !/^\[\{"type":"text","text":"# Environment/.test(last);
    const reported = BASE + STEP * results;
    const rec = { t: Date.now(), max_tokens: body.max_tokens, nMessages: msgs.length, nTools: (body.tools || []).length,
      toolResults: results, isCompact, reported: isCompact ? null : reported, lastHead: last.slice(0, 160), lastTail: last.slice(-200) };
    fs.appendFileSync(LOG, JSON.stringify(rec) + '\n');
    const id = 'msg_probe_' + Date.now();
    const sse = () => {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      return (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    };
    const model = body.model || 'probe';
    const start = (ev, inTok) => ev('message_start', { message: { id, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: inTok, output_tokens: 0 } } });
    const sendText = (text, inTok) => {
      if (!body.stream) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ id, type: 'message', role: 'assistant', model, content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: inTok, output_tokens: 50 } }));
      }
      const ev = sse(); start(ev, inTok);
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } });
      ev('content_block_stop', { index: 0 });
      ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 50 } });
      ev('message_stop', {}); return res.end();
    };
    if (isCompact) return sendText('<summary>1. The user asked to list files repeatedly. 2. Glob was called each turn. 3. Continue listing files.</summary>', 2000);
    if (!(body.tools || []).length) return sendText('OK', 500);           // side queries (titles etc.)
    mainTurns += 1;
    if (mainTurns > MAX_TURNS || !body.stream) return sendText('DONE', reported);
    const ev = sse(); start(ev, reported);
    ev('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 'toolu_probe_' + mainTurns, name: 'Glob', input: {} } });
    ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ pattern: '*.txt' }) } });
    ev('content_block_stop', { index: 0 });
    ev('message_delta', { delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 20 } });
    ev('message_stop', {});
    res.end();
  });
}).listen(PORT, '127.0.0.1', () => console.log(`probe on ${PORT} base ${BASE} step ${STEP}`));

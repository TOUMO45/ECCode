'use strict';
// A110 first-message guard: a fake model API on a localhost port. For every main request (one that offers tools)
// it logs the text of the first user message as Claude Code sends it (slash command expanded, stdin read), then
// answers DONE. Other requests get OK. It never forwards anything.
const http = require('http');
const fs = require('fs');
const zlib = require('zlib');
const LOG = process.argv[2];
const PORT = Number(process.argv[3]);
const textOf = (c) => (typeof c === 'string' ? c
  : Array.isArray(c) ? c.map((b) => (b && b.type === 'text' ? b.text : '')).join('\n') : '');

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
    const tools = (body.tools || []).length;
    if (tools) {
      const first = msgs.find((m) => m.role === 'user');
      fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), tools, nMessages: msgs.length,
        firstUserText: first ? textOf(first.content) : '' }) + '\n');
    }
    const text = tools ? 'DONE' : 'OK';
    const id = 'msg_probe_' + Date.now();
    const model = body.model || 'probe';
    if (!body.stream) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id, type: 'message', role: 'assistant', model, content: [{ type: 'text', text }],
        stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 } }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    ev('message_start', { message: { id, type: 'message', role: 'assistant', model, content: [], stop_reason: null,
      stop_sequence: null, usage: { input_tokens: 100, output_tokens: 0 } } });
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } });
    ev('content_block_stop', { index: 0 });
    ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } });
    ev('message_stop', {});
    return res.end();
  });
}).listen(PORT, '127.0.0.1', () => console.log(`message probe on ${PORT}`));

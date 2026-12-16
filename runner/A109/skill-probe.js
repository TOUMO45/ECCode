'use strict';
// A109 skill-call guard: a fake model API. Its first main turn calls the Skill tool with $SKILL (and $ARGS).
// Logs every request (size, last message head) so the next request shows what the skill call put into context.
// After that it answers DONE.
const http = require('http');
const fs = require('fs');
const zlib = require('zlib');
const LOG = process.argv[2];
const PORT = Number(process.argv[3]);
const SKILL = process.env.SKILL || 'update-config';
const ARGS = process.env.ARGS || '';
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
    const tail = msgs.slice(-2).map((m) => textOf(m.content)).join(' || ');
    const toolNames = (body.tools || []).map((t) => t.name);
    fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), nTools: toolNames.length, hasSkillTool: toolNames.includes('Skill'),
      messagesChars: all.length, systemChars: textOf(body.system).length, nMessages: msgs.length,
      tailHead: tail.slice(0, 600) }) + '\n');
    const id = 'msg_skill_' + Date.now();
    const model = body.model || 'probe';
    const sse = () => {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      return (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    };
    const start = (ev) => ev('message_start', { message: { id, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: Math.round(all.length / 4), output_tokens: 0 } } });
    const sendText = (text) => {
      if (!body.stream) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ id, type: 'message', role: 'assistant', model, content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 100, output_tokens: 5 } }));
      }
      const ev = sse(); start(ev);
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } });
      ev('content_block_stop', { index: 0 });
      ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } });
      ev('message_stop', {}); return res.end();
    };
    if (!toolNames.length) return sendText('OK');
    mainTurns += 1;
    if (mainTurns > 1 || !body.stream) return sendText('DONE');
    const ev = sse(); start(ev);
    const input = ARGS ? { skill: SKILL, args: ARGS } : { skill: SKILL };
    ev('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 'toolu_skill_1', name: 'Skill', input: {} } });
    ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } });
    ev('content_block_stop', { index: 0 });
    ev('message_delta', { delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 20 } });
    ev('message_stop', {});
    res.end();
  });
}).listen(PORT, '127.0.0.1', () => console.log(`skill probe on ${PORT}, skill ${SKILL}`));

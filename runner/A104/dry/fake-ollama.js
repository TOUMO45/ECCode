'use strict';
// Fake model server for the Step 3 dry check. Stands in for Ollama's Anthropic-compatible API on
// localhost:11434. It records every request (no auth values) to requests.jsonl and answers "OK".
// It never forwards anything.
const http = require('http');
const fs = require('fs');
const zlib = require('zlib');
const LOG = process.argv[2] || 'requests.jsonl';
const PORT = Number(process.argv[3] || 11434);

const est = (s) => Math.ceil(s.length / 4); // rough tokens: 4 chars per token

http
  .createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let raw = Buffer.concat(chunks);
      if (/gzip/.test(req.headers['content-encoding'] || '')) raw = zlib.gunzipSync(raw);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch { /* not JSON */ }
      const sys = typeof body.system === 'string' ? body.system : JSON.stringify(body.system || '');
      const tools = (body.tools || []).map((t) => t.name);
      const toolsChars = JSON.stringify(body.tools || []).length;
      const msgs = body.messages || [];
      const first = msgs[0] ? (typeof msgs[0].content === 'string' ? msgs[0].content : JSON.stringify(msgs[0].content)) : '';
      const rec = {
        t: new Date().toISOString(), method: req.method, path: req.url, model: body.model || null,
        stream: !!body.stream, max_tokens: body.max_tokens, bodyChars: raw.length,
        systemChars: sys.length, toolsChars, tools, nMessages: msgs.length,
        firstUserMsgHead: first.slice(0, 300), firstUserMsgChars: first.length,
        estInputTokens: est(sys) + est(JSON.stringify(body.tools || [])) + est(JSON.stringify(msgs)),
        thinking: body.thinking || null,
        firstUserMsgBlocks: msgs[0] && Array.isArray(msgs[0].content) ? msgs[0].content.map((b) => (b.text || "").slice(-1200)) : [first.slice(-1200)],
      };
      fs.appendFileSync(LOG, JSON.stringify(rec) + '\n');

      if (req.url.startsWith('/v1/messages/count_tokens')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ input_tokens: rec.estInputTokens }));
      }
      if (!req.url.startsWith('/v1/messages')) {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end('Ollama is running');
      }
      const model = body.model || 'unknown';
      const usage = { input_tokens: rec.estInputTokens, output_tokens: 1 };
      const id = 'msg_fake_' + Date.now();
      // SPAWN_TEST: the main session asks for an opus agent, then a sonnet agent, then ends.
      const allText = JSON.stringify(msgs);
      if (allText.includes('SPAWN_TEST')) {
        const results = (allText.match(/"type":"tool_result"/g) || []).length;
        const plan = [
          { subagent_type: 'eccode:architecture-reviewer', description: 'alias check opus', prompt: 'Reply with the single word OK. Do nothing else.' },
          { subagent_type: 'eccode:backend-engineer', description: 'alias check sonnet', prompt: 'Reply with the single word OK. Do nothing else.' },
        ];
        if (results < plan.length && body.stream) {
          const input = plan[results];
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
          const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
          ev('message_start', { message: { id, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: usage.input_tokens, output_tokens: 0 } } });
          ev('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 'toolu_fake_' + results, name: 'Agent', input: {} } });
          ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } });
          ev('content_block_stop', { index: 0 });
          ev('message_delta', { delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 20 } });
          ev('message_stop', {});
          return res.end();
        }
      }
      if (!body.stream) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ id, type: 'message', role: 'assistant', model, content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn', stop_sequence: null, usage }));
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      ev('message_start', { message: { id, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: usage.input_tokens, output_tokens: 0 } } });
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'OK' } });
      ev('content_block_stop', { index: 0 });
      ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } });
      ev('message_stop', {});
      res.end();
    });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`fake ollama on 127.0.0.1:${PORT}, log ${LOG}`));

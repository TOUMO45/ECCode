'use strict';
// A112 in-place guard: a fake model API. The main agent's first turn calls the Agent tool with
// isolation "worktree", as Qwen3 14B did in A109 S3, A110 S3 and A111 S1. The subagent's first turn writes
// inplace-probe.txt in its working directory, read from its system prompt. Without the harness hook the file
// lands in .claude/worktrees/<agent>/; with it, in the workspace. Every request is logged (role, the directory
// the subagent was given, tool count).
const http = require('http');
const fs = require('fs');
const zlib = require('zlib');

const LOG = process.argv[2];
const PORT = Number(process.argv[3]);
const MARK = 'INPLACE-PROBE-SUBTASK';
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
    const toolNames = (body.tools || []).map((t) => t.name);
    const firstUser = msgs.length ? textOf(msgs[0].content) : '';
    const role = !toolNames.length ? 'side' : firstUser.includes(MARK) ? 'sub' : 'main';
    const answered = /"type":"tool_result"/.test(all);
    const sys = textOf(body.system);
    const m = /(?:Primary working directory|Working directory|working directory):\s*(\/[^\s"\\]+)/.exec(sys + '\n' + all);
    const cwd = m ? m[1] : '';
    fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), role, answered, cwd, nTools: toolNames.length }) + '\n');

    const id = 'msg_inplace_' + Date.now();
    const model = body.model || 'probe';
    const sse = () => {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      return (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    };
    const start = (ev) => ev('message_start', { message: { id, type: 'message', role: 'assistant', model, content: [],
      stop_reason: null, stop_sequence: null, usage: { input_tokens: Math.round(all.length / 4), output_tokens: 0 } } });
    const sendText = (text) => {
      if (!body.stream) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ id, type: 'message', role: 'assistant', model, content: [{ type: 'text', text }],
          stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 100, output_tokens: 5 } }));
      }
      const ev = sse(); start(ev);
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } });
      ev('content_block_stop', { index: 0 });
      ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } });
      ev('message_stop', {}); return res.end();
    };
    const sendTool = (name, input) => {
      const ev = sse(); start(ev);
      ev('content_block_start', { index: 0, content_block: { type: 'tool_use', id: `toolu_inplace_${role}`, name, input: {} } });
      ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } });
      ev('content_block_stop', { index: 0 });
      ev('message_delta', { delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 20 } });
      ev('message_stop', {});
      return res.end();
    };
    if (role === 'side' || !body.stream || answered) return sendText(role === 'sub' ? 'done' : 'DONE');
    if (role === 'main') {
      const agentTool = toolNames.includes('Agent') ? 'Agent' : 'Task';
      return sendTool(agentTool, { description: 'Write the probe file', subagent_type: 'general-purpose',
        isolation: 'worktree', prompt: `${MARK}: write the probe file.` });
    }
    if (!cwd) return sendText('no working directory in the prompt');
    return sendTool('Write', { file_path: `${cwd}/inplace-probe.txt`, content: 'written by the subagent\n' });
  });
}).listen(PORT, '127.0.0.1', () => console.log(`in-place probe on ${PORT}`));

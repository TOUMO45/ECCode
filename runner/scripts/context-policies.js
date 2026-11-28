#!/usr/bin/env node
'use strict';
// What a context policy would have cost on a run's real builder conversations, with the model's
// actions held fixed (PROTOCOL A48). Each turn's measured input tokens are scaled by
// (characters the policy would have sent) / (characters the run's own policy sent). Zero model calls.
// A model that has to read a masked file again spends part of it back: a live run decides.
//
//   node runner/scripts/context-policies.js <transcript.jsonl>... [--window 3]

const fs = require('fs');
const context = require('../lib/context');
const { clip } = require('../lib/tools');

const args = process.argv.slice(2);
const files = args.filter((a) => a.endsWith('.jsonl'));
const opt = (k, d) => (args.includes(k) ? Number(args[args.indexOf(k) + 1]) : d);
const N = opt('--window', 3);
const BUDGET = 64000; // the pipeline's default (bin/harness.js)
const LIMIT = 30000; // the tool-output cap (lib/tools.js)

const head = (s) => `${s.slice(0, 300)}\n[... ${s.length - 300} more characters of this old output were cleared ...]`;
const masked = new WeakSet();
// Cut every tool result but the last `n` (reads too when `reads`).
function maskResults(messages, calls, n, reads) {
  const all = [];
  for (const m of messages) if (m.role === 'user' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_result') all.push(b);
  for (const b of all.slice(0, Math.max(0, all.length - n))) {
    if (masked.has(b) || typeof b.content !== 'string' || b.content.length < 800) continue;
    if (!reads && context.readsOf(calls.get(b.tool_use_id))) continue;
    b.content = head(b.content); masked.add(b);
  }
}
// Replace the text of old file writes (the file is on disk) in all but the last `n` assistant messages.
function blankWrites(messages, n) {
  const asst = messages.filter((m) => m.role === 'assistant' && Array.isArray(m.content));
  for (const m of asst.slice(0, Math.max(0, asst.length - n))) for (const b of m.content) {
    if (b.type !== 'tool_use' || masked.has(b)) continue;
    const i = b.input || {};
    if (b.name === 'str_replace_based_edit_tool') {
      for (const k of ['file_text', 'new_str', 'old_str']) if (typeof i[k] === 'string' && i[k].length > 400) i[k] = `[${i[k].length} characters, written to ${i.path}]`;
    } else if (b.name === 'bash' && typeof i.command === 'string' && i.command.length > 800 && /<<\s*'?\w+'?/.test(i.command)) {
      i.command = `${i.command.slice(0, 200)}\n[... ${i.command.length - 200} characters of this old command were cleared ...]`;
    }
    masked.add(b);
  }
}

const POLICIES = {
  'run (budget 64K)': (m) => context.compact(m, { budgetChars: BUDGET }),
  [`+ mask old command outputs (window ${N})`]: (m, calls) => { context.compact(m, { budgetChars: BUDGET }); maskResults(m, calls, N, false); },
  [`+ mask all old outputs (window ${N})`]: (m, calls) => { context.compact(m, { budgetChars: BUDGET }); maskResults(m, calls, N, true); },
  [`+ mask commands, blank old writes (window ${N})`]: (m, calls) => { context.compact(m, { budgetChars: BUDGET }); maskResults(m, calls, N, false); blankWrites(m, N); },
  [`+ mask all, blank old writes (window ${N})`]: (m, calls) => { context.compact(m, { budgetChars: BUDGET }); maskResults(m, calls, N, true); blankWrites(m, N); },
};

const total = {};
let actualAll = 0;
for (const file of files) {
  const events = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  let convs = null; // one per policy for the current builder step
  let base = 0;
  let lastCalls = [];
  let pending = null;
  for (const e of events) {
    if (/^(qa_|referee)/.test(e.type)) continue;
    if (e.type === 'start') {
      base = String(e.task || '').length + String(e.system || '').length;
      convs = Object.fromEntries(Object.keys(POLICIES).map((p) => [p, { messages: [{ role: 'user', content: String(e.task || '') }], calls: new Map() }]));
      pending = null;
      continue;
    }
    if (!convs) continue;
    if (e.type === 'response' && e.usage) {
      const sizes = {};
      for (const [p, c] of Object.entries(convs)) {
        if (pending) c.messages.push({ role: 'user', content: pending.map((b) => ({ ...b })) });
        POLICIES[p](c.messages, c.calls);
        sizes[p] = base + context.historyChars(c.messages);
      }
      pending = null;
      const input = (e.usage.input_tokens || 0) + (e.usage.cache_read_input_tokens || 0) + (e.usage.cache_creation_input_tokens || 0);
      const ref = sizes['run (budget 64K)'];
      actualAll += input;
      for (const p of Object.keys(POLICIES)) total[p] = (total[p] || 0) + input * (sizes[p] / ref);
      lastCalls = (e.content || []).filter((b) => b.type === 'tool_use');
      for (const c of Object.values(convs)) {
        // The endpoint does not bill reasoning sent back (PROTOCOL A48: 26-34K characters of it added 45 tokens).
        const content = JSON.parse(JSON.stringify(e.content || [])).filter((b) => b.type !== 'reasoning');
        c.messages.push({ role: 'assistant', content });
        for (const b of content) if (b.type === 'tool_use') c.calls.set(b.id, b);
      }
    } else if (e.type === 'tool') {
      pending = pending || [];
      const call = lastCalls[pending.length];
      pending.push({ type: 'tool_result', tool_use_id: call ? call.id : `t${e.n}`, content: clip(String(e.output || ''), LIMIT).text });
    }
  }
}
const k = (n) => `${(n / 1e6).toFixed(2)}M`;
process.stdout.write(`input tokens measured: ${k(actualAll)}\n`);
for (const [p, v] of Object.entries(total)) process.stdout.write(`${p.padEnd(48)} ${k(v)}  (${Math.round((1 - v / actualAll) * 100)}% less than measured)\n`);

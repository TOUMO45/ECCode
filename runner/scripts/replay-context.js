#!/usr/bin/env node
'use strict';
// What context clearing (lib/context.js) would have saved in a run that was made
// without it: replays a transcript's conversations turn by turn, with the same
// messages the loop sent, once as they were and once with clearing, and scales
// each turn's measured input tokens by the two sizes. An estimate with the
// model's actions held fixed: a model that reads a cleared file again spends
// some of it back, so a live run decides.
//
//   node runner/scripts/replay-context.js <transcript.jsonl> [--budget 40000] [--keep 6] [--limit 30000] [--slice-task 12000]

const fs = require('fs');
const context = require('../lib/context');
const { clip } = require('../lib/tools');

function main() {
  const args = process.argv.slice(2);
  const file = args[0];
  const opt = (k, d) => (args.includes(k) ? Number(args[args.indexOf(k) + 1]) : d);
  const budget = opt('--budget', 40000);
  const keep = opt('--keep', 6);
  const limit = opt('--limit', 30000);
  // --slice-task <chars>: the size a slice's task would have had (the slim task of lib/pipeline.js), 0 = as it was.
  const sliceTask = opt('--slice-task', 0);
  if (!file) { process.stderr.write('usage: replay-context.js <transcript.jsonl> [--budget chars] [--keep messages] [--limit chars]\n'); process.exitCode = 64; return; }
  const events = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

  // One conversation per builder step, and one per tester run (tester events carry no step: they run one at a time).
  const convs = new Map();
  let qa = 0;
  let qaKey = null;
  const conv = (key, role) => {
    if (!convs.has(key)) convs.set(key, { key, role, plain: [], lean: [], pending: null, turns: 0, actual: 0, est: 0, base: 0, cleared: 0 });
    return convs.get(key);
  };
  const flush = (c) => {
    if (!c.pending) return;
    c.plain.push({ role: 'user', content: c.pending.plain });
    c.lean.push({ role: 'user', content: c.pending.lean });
    c.pending = null;
  };
  for (const e of events) {
    const isQa = /^qa_/.test(e.type);
    const type = e.type.replace(/^qa_/, '');
    if (isQa && type === 'start') { qa += 1; qaKey = `tester ${qa}`; }
    const key = isQa ? qaKey : e.step ? `build ${e.step}` : null;
    if (!key) continue;
    const c = conv(key, isQa ? 'tester' : 'builder');
    if (type === 'start') {
      c.plain = [{ role: 'user', content: String(e.task || '') }];
      c.lean = [{ role: 'user', content: String(e.task || '') }];
      c.base = String(e.task || '').length + String(e.system || '').length;
    } else if (type === 'response' && e.usage) {
      flush(c);
      const r = context.compact(c.lean, { budgetChars: budget, keepRecent: keep });
      c.cleared += r.cleared;
      const input = (e.usage.input_tokens || 0) + (e.usage.cache_read_input_tokens || 0);
      const plain = c.base + context.historyChars(c.plain);
      const lean = (sliceTask && /^build slice-/.test(c.key) ? Math.min(c.base, sliceTask) : c.base) + context.historyChars(c.lean);
      c.turns += 1;
      c.actual += input;
      c.est += plain > 0 ? input * (lean / plain) : input;
      // Reasoning is in the history when the provider takes it back (openai-compat does: reasoning_content).
      const content = args.includes('--no-reasoning') ? (e.content || []).filter((b) => b.type !== 'reasoning') : (e.content || []);
      c.plain.push({ role: 'assistant', content: JSON.parse(JSON.stringify(content)) });
      c.lean.push({ role: 'assistant', content: JSON.parse(JSON.stringify(content)) });
    } else if (type === 'tool') {
      const full = String(e.output || '');
      c.pending = c.pending || { plain: [], lean: [] };
      c.pending.plain.push({ type: 'tool_result', tool_use_id: `t${e.n}`, content: clip(full, 30000).text });
      c.pending.lean.push({ type: 'tool_result', tool_use_id: `t${e.n}`, content: clip(full, limit).text });
    }
  }
  const k = (n) => `${Math.round(n / 1000)}K`.padStart(6);
  const tot = { builder: [0, 0], tester: [0, 0] };
  for (const c of convs.values()) {
    if (!c.turns) continue;
    tot[c.role][0] += c.actual;
    tot[c.role][1] += c.est;
    process.stdout.write(`${c.key.padEnd(20)} turns ${String(c.turns).padStart(3)}  input ${k(c.actual)} -> ${k(c.est)}  (${Math.round((1 - c.est / c.actual) * 100)}% less, ${c.cleared} results cleared)\n`);
  }
  const a = tot.builder[0] + tot.tester[0];
  const b = tot.builder[1] + tot.tester[1];
  for (const r of ['builder', 'tester']) process.stdout.write(`${r.padEnd(20)} input ${k(tot[r][0])} -> ${k(tot[r][1])}  (${Math.round((1 - tot[r][1] / (tot[r][0] || 1)) * 100)}% less)\n`);
  process.stdout.write(`${'all'.padEnd(20)} input ${k(a)} -> ${k(b)}  (${Math.round((1 - b / (a || 1)) * 100)}% less) with budget ${budget} chars, keep ${keep} messages, result limit ${limit} chars${sliceTask ? `, slice task ${sliceTask} chars` : ''}\n`);
}

main();

#!/usr/bin/env node
'use strict';
// The failure study's raw material: one row per run, joining the benchmark's
// grade (hidden checks) with what the model did (its transcript). The signals
// support the reading of each failed transcript; they do not replace it: the
// failure code of each run is assigned by reading it (master prompt v3, §6).
//
//   node runner/scripts/study.js <results.jsonl> <transcript-dir> [--json]

const fs = require('fs');
const path = require('path');

const TEST_CMD = /\b(pytest|py\.test|unittest|nosetests|tox|python[0-9.]*\s+-m\s+(pytest|unittest)|python[0-9.]*\s+\S*tests?[_/]\S*\.py)\b/;
const RUN_CMD = /\b(python[0-9.]*|pytest|node|bash\s+\S+\.sh)\b/;
const SHELL_EDIT = /(\bsed\s+-i|\bperl\s+-pi|>\s*\S+\.(py|js|ts|cfg|toml|txt)\b|\bpatch\s|\bgit\s+apply|\btee\s)/;

function readJsonl(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}

/**
 * The transcript of a bench run: its file name carries the task id and the
 * start time; its first event names the model (several models may run the
 * same task at the same time into one directory).
 */
function transcriptFor(rec, dir, model = null, taken = new Set()) {
  const from = Date.parse(rec.startedAt);
  const to = Date.parse(rec.completedAt);
  const files = fs.readdirSync(dir).filter((f) => f.startsWith(`eccode-bench-${rec.task}-`) && f.endsWith('.jsonl'));
  for (const f of files) {
    const ms = Number((f.match(/-(\d{13})\.jsonl$/) || [])[1]);
    if (!(ms >= from - 5000 && ms <= to) || taken.has(f)) continue;
    if (model) {
      let first;
      try { first = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').split('\n')[0]); } catch { continue; }
      if (first.model !== model) continue;
    }
    taken.add(f);
    return path.join(dir, f);
  }
  return null;
}

function signals(events) {
  const tools = events.filter((e) => e.type === 'tool');
  const end = events.find((e) => e.type === 'end') || {};
  const isEdit = (t) => (t.name === 'str_replace_based_edit_tool' && t.input && ['create', 'str_replace', 'insert'].includes(t.input.command)) || (t.name === 'bash' && t.input && SHELL_EDIT.test(t.input.command || ''));
  const isTest = (t) => t.name === 'bash' && t.input && TEST_CMD.test(t.input.command || '');
  const isRun = (t) => t.name === 'bash' && t.input && RUN_CMD.test(t.input.command || '');
  const firstEdit = tools.findIndex(isEdit);
  const lastEdit = tools.map(isEdit).lastIndexOf(true);
  const cmds = tools.filter((t) => t.name === 'bash').map((t) => (t.input && t.input.command) || '');
  const counts = {};
  for (const c of cmds) counts[c] = (counts[c] || 0) + 1;
  // A malformed edit call may carry no path: it edited nothing.
  const editedFiles = new Set(tools.filter((t) => t.name === 'str_replace_based_edit_tool' && isEdit(t) && t.input && typeof t.input.path === 'string').map((t) => t.input.path));
  return {
    toolCalls: tools.length,
    edits: tools.filter(isEdit).length,
    editedFiles: [...editedFiles].map((f) => f.replace(/^.*eccode-bench-[^/]+\//, '')),
    ranCodeBeforeFirstEdit: firstEdit === -1 ? null : tools.slice(0, firstEdit).some(isRun),
    ranTests: tools.some(isTest),
    ranTestsAfterLastEdit: lastEdit === -1 ? null : tools.slice(lastEdit + 1).some(isTest),
    maxRepeat: Math.max(0, ...Object.values(counts)),
    toolErrors: tools.filter((t) => t.isError).length,
    stop: end.stop || null,
    // A run the provider ended (refused credit, outage) says nothing about the model: not scored.
    invalid: end.stop === 'api_error' ? `provider error ${end.error && end.error.status ? end.error.status : ''}`.trim() : null,
    lookups: cmds.filter((c) => /(github\.com|gitlab\.com|bugsinpy|git\s+(clone|fetch|pull)|pip3?\s+(download|install)|curl\s|wget\s)/i.test(c)).length,
    autoReplies: end.autoReplies || 0,
    malformed: end.malformedCalls || 0,
    turns: end.turns || null,
    costUsd: end.costUsd !== undefined ? end.costUsd : null,
    minutes: end.durationMs ? Math.round((end.durationMs - (end.providerWaitMs || 0)) / 6000) / 10 : null,
    waitMinutes: end.providerWaitMs ? Math.round(end.providerWaitMs / 6000) / 10 : 0,
    tokens: end.tokens || null,
  };
}

function main() {
  const [resultsFile, dir] = process.argv.slice(2);
  const asJson = process.argv.includes('--json');
  const mi = process.argv.indexOf('--model');
  const model = mi > 0 ? process.argv[mi + 1] : null;
  if (!resultsFile || !dir) {
    process.stderr.write('usage: study.js <results.jsonl> <transcript-dir> [--model <id>] [--json]\n');
    process.exitCode = 64;
    return;
  }
  const runs = readJsonl(resultsFile).filter((r) => r.task && typeof r.hiddenTotal === 'number');
  const taken = new Set();
  const rows = runs.map((r) => {
    const file = transcriptFor(r, dir, model, taken);
    const sig = file ? signals(readJsonl(file)) : {};
    const resolved = r.hiddenTotal > 0 && r.hiddenPassed === r.hiddenTotal;
    const failed = (r.checks || []).filter((c) => !c.passed).map((c) => c.id);
    return { task: r.task, resolved, hidden: `${r.hiddenPassed}/${r.hiddenTotal}`, failedChecks: failed, saidDone: sig.stop === 'done', falseDone: sig.stop === 'done' && !resolved, filesChanged: r.filesChanged, linesAdded: r.linesAdded, linesRemoved: r.linesRemoved, transcript: file, ...sig };
  });
  if (asJson) { process.stdout.write(JSON.stringify(rows, null, 2) + '\n'); return; }
  const valid = rows.filter((r) => !r.invalid);
  const n = valid.length;
  const res = valid.filter((r) => r.resolved).length;
  const fd = valid.filter((r) => r.falseDone).length;
  const cost = rows.reduce((a, r) => a + (r.costUsd || 0), 0);
  const out = [];
  out.push(`Runs: ${rows.length} (${rows.length - n} invalid, not scored). Valid: ${n}. Resolved: ${res} (${n ? Math.round((100 * res) / n) : 0}%). False DONE: ${fd}. Cost of all runs: $${cost.toFixed(4)} (provider-reported where available).`);
  const stops = {};
  for (const r of rows) stops[r.stop || 'unknown'] = (stops[r.stop || 'unknown'] || 0) + 1;
  out.push(`Stops: ${Object.entries(stops).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
  out.push('');
  out.push('| Task | Resolved | Hidden | Stop | Calls | Edits | Ran code before editing | Tests after last edit | Max repeat | Auto-replies | Malformed | Look-ups | Minutes (model) | Minutes waiting | Tokens | Cost $ |');
  out.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  const yn = (v) => (v === null || v === undefined ? '—' : v ? 'yes' : 'no');
  for (const r of rows.sort((a, b) => a.task.localeCompare(b.task))) {
    const verdict = r.invalid ? `invalid (${r.invalid})` : r.resolved ? 'yes' : '**no**';
    out.push(`| ${r.task} | ${verdict} | ${r.hidden} | ${r.stop} | ${r.toolCalls} | ${r.edits} | ${yn(r.ranCodeBeforeFirstEdit)} | ${yn(r.ranTestsAfterLastEdit)} | ${r.maxRepeat} | ${r.autoReplies} | ${r.malformed} | ${r.lookups} | ${r.minutes} | ${r.waitMinutes} | ${r.tokens || '—'} | ${r.costUsd !== null && r.costUsd !== undefined ? r.costUsd.toFixed(4) : '—'} |`);
  }
  process.stdout.write(out.join('\n') + '\n');
}

main();

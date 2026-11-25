#!/usr/bin/env node
'use strict';
// The project study's raw material: one row per chain item, joining the
// regrade (the grade of record, PROTOCOL A8), the benchmark record and what
// the model did (its transcript). The behaviour columns are read from the
// commands the model ran; they support the reading of each transcript, they
// do not replace it.
//
//   node runner/scripts/projects.js <results-dir> <transcript-dir> <model-key> <model-id> [--json]
//
// model-key names the files (proj-free-<key>-<suite>.jsonl, regrade-<key>-<suite>.jsonl);
// model-id is the id the transcripts carry in their first event.
// --workspace <suite>=<id> names the chain of record when the latest is not it.

const fs = require('fs');
const path = require('path');

const SUITES = ['pantry', 'planner'];
// The service started the way a user starts it, or its entry file run directly.
const STARTED_SERVER = /(\bnpm\s+(run\s+)?start\b|\bnode\s+(\.\/)?(src\/)?(server|index|app|main)\.m?js\b)/;
const PROBED_HTTP = /(\bcurl\s|\bwget\s|https?:\/\/(127\.0\.0\.1|localhost)|http\.(get|request)\(|\bfetch\()/;
const RAN_TESTS = /(\bnpm\s+(run\s+)?test\b|\bnode\s+--test\b|\bnpx\s+(jest|vitest|mocha)\b)/;

function readJsonl(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}

function firstEvent(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').split('\n')[0]); } catch { return {}; }
}

/**
 * The transcripts of the chain of record: one workspace per chain, one file
 * per item, the item known by its prompt. Bench records carry no workspace
 * or timestamps, so the chain of record is the latest workspace of this
 * model for the suite (a rerun supersedes the run before it, PROTOCOL A10),
 * unless --workspace <suite>=<id> names it.
 */
function chainTranscripts(dir, modelId, suiteDir, workspace) {
  const prompts = new Map();
  for (const d of fs.readdirSync(suiteDir)) {
    const f = path.join(suiteDir, d, 'task.json');
    if (fs.existsSync(f)) { const t = JSON.parse(fs.readFileSync(f, 'utf8')); prompts.set(t.id, t.prompt); }
  }
  const byWs = new Map();
  for (const f of fs.readdirSync(dir).filter((x) => x.startsWith('eccode-chain-without-') && x.endsWith('.jsonl'))) {
    const start = firstEvent(path.join(dir, f));
    if (start.model !== modelId) continue;
    const item = [...prompts].find(([, p]) => typeof start.task === 'string' && start.task.trim() === p.trim());
    if (!item) continue;
    const ws = f.slice('eccode-chain-without-'.length).split('-')[0];
    const ms = Number((f.match(/-(\d{13})\.jsonl$/) || [])[1]);
    if (!byWs.has(ws)) byWs.set(ws, { ws, last: 0, items: new Map() });
    const w = byWs.get(ws);
    w.last = Math.max(w.last, ms);
    // A retried item keeps its latest transcript.
    if (!w.items.has(item[0]) || w.items.get(item[0]).ms < ms) w.items.set(item[0], { file: path.join(dir, f), ms });
  }
  const chosen = workspace ? byWs.get(workspace) : [...byWs.values()].sort((a, b) => b.last - a.last)[0];
  return { workspace: chosen ? chosen.ws : null, items: chosen ? new Map([...chosen.items].map(([k, v]) => [k, v.file])) : new Map() };
}

function behaviour(events) {
  const end = events.find((e) => e.type === 'end') || {};
  const cmds = events.filter((e) => e.type === 'tool' && e.name === 'bash').map((e) => (e.input && e.input.command) || '');
  return {
    stop: end.stop || null,
    calls: end.toolCalls ?? null,
    tokens: end.tokens ?? null,
    modelMinutes: end.durationMs ? Math.round((end.durationMs - (end.providerWaitMs || 0)) / 60000) : null,
    waitMinutes: end.providerWaitMs ? Math.round(end.providerWaitMs / 60000) : 0,
    autoReplies: end.autoReplies || 0,
    cutOff: end.truncations || 0,
    empty: end.emptyReplies || 0,
    recovered: end.recoveredCalls || 0,
    malformed: end.malformedCalls || 0,
    startedServer: cmds.some((c) => STARTED_SERVER.test(c)),
    probedHttp: cmds.some((c) => PROBED_HTTP.test(c)),
    ranTests: cmds.some((c) => RAN_TESTS.test(c)),
    finalText: (end.finalText || '').slice(0, 300),
  };
}

function checkText(c) {
  if (!c) return '—';
  if (c.tests) return `${c.pass}/${c.tests}`;
  return c.passed ? 'pass' : 'FAIL';
}

function rows(resultsDir, dir, key, modelId, suitesDir, workspaces) {
  const out = [];
  for (const suite of SUITES) {
    const bench = readJsonl(path.join(resultsDir, `proj-free-${key}-${suite}.jsonl`)).filter((r) => typeof r.hiddenTotal === 'number');
    const regrade = new Map(readJsonl(path.join(resultsDir, `regrade-${key}-${suite}.jsonl`)).map((r) => [r.task, r]));
    const chain = chainTranscripts(dir, modelId, path.join(suitesDir, suite), workspaces[suite]);
    for (const b of bench) {
      const g = regrade.get(b.task);
      const checks = g ? g.checks : b.checks;
      const target = (checks || []).find((c) => c.id === 'target');
      const regression = (checks || []).find((c) => c.id === 'regression');
      const failing = (checks || []).flatMap((c) => (c.lines || []).filter((l) => /^FAIL/.test(l)));
      const file = chain.items.get(b.task) || null;
      out.push({
        item: b.task,
        workspace: chain.workspace,
        graded: g ? (g.source ? `regrade (${String(g.source).split(' ')[0] === 'reconstructed' ? 'reconstructed' : g.source})` : 'regrade') : 'bench only',
        newTests: checkText(target),
        regression: checkText(regression),
        bench: `${b.hiddenPassed}/${b.hiddenTotal}`,
        failing,
        linesAdded: b.linesAdded,
        filesChanged: b.filesChanged,
        newDeps: b.newDeps || [],
        transcript: file ? path.basename(file) : null,
        ...(file ? behaviour(readJsonl(file)) : {}),
      });
    }
  }
  return out;
}

function main() {
  const [resultsDir, dir, key, modelId] = process.argv.slice(2);
  if (!resultsDir || !dir || !key || !modelId) {
    process.stderr.write('usage: projects.js <results-dir> <transcript-dir> <model-key> <model-id> [--json]\n');
    process.exitCode = 64;
    return;
  }
  const workspaces = {};
  process.argv.forEach((a, i) => {
    if (a === '--workspace') { const [s, w] = String(process.argv[i + 1] || '').split('='); workspaces[s] = w; }
  });
  const suitesDir = path.resolve(__dirname, '..', '..', 'bench', 'suites');
  const rs = rows(resultsDir, dir, key, modelId, suitesDir, workspaces);
  if (process.argv.includes('--json')) { process.stdout.write(JSON.stringify(rs, null, 2) + '\n'); return; }
  const yn = (v) => (v === undefined || v === null ? '—' : v ? 'yes' : 'no');
  const lines = [
    '| Item | New tests | Old tests | Graded by | Stop | Calls | Tokens | Model min | Wait min | Cut-offs | Empty | Recovered | Started server | Probed HTTP | Ran tests |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of rs) {
    lines.push(`| ${r.item} | ${r.newTests} | ${r.regression} | ${r.graded} | ${r.stop ?? '—'} | ${r.calls ?? '—'} | ${r.tokens ?? '—'} | ${r.modelMinutes ?? '—'} | ${r.waitMinutes ?? '—'} | ${r.cutOff ?? '—'} | ${r.empty ?? '—'} | ${r.recovered ?? '—'} | ${yn(r.startedServer)} | ${yn(r.probedHttp)} | ${yn(r.ranTests)} |`);
  }
  const fails = rs.filter((r) => r.failing.length);
  if (fails.length) {
    lines.push('', 'Failing hidden tests:');
    for (const r of fails) for (const f of r.failing) lines.push(`- ${r.item}: ${f}`);
  }
  process.stdout.write(lines.join('\n') + '\n');
}

main();

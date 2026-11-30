#!/usr/bin/env node
'use strict';
/**
 * The side report of a replay-tail run with frozen checks (PROTOCOL A53, A55), from its transcripts.
 *
 *   tail-report.js <label> [--transcripts <dir>] [--workspace <dir>] [--prefix full-]   (full-: a whole build by full-build.sh)
 *
 * Reads every transcript of the label (a resumed run has more than one) and prints: tokens and
 * turns per step; flows and steps per check; names refused; criteria skipped; disputes and
 * fast-path ends; fuse ends; gates left failing. Numbers are the transcript's own; nothing is estimated.
 */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const label = args[0];
if (!label) { console.error('usage: tail-report.js <label> [--transcripts <dir>] [--workspace <dir>]'); process.exit(2); }
const opt = (name, dflt) => { const i = args.indexOf(name); return i > 0 ? args[i + 1] : dflt; };
const dir = opt('--transcripts', process.env.HARNESS_TRANSCRIPT_DIR || '/home/user/harness/transcripts-wbx');
const ws = opt('--workspace', `/tmp/rb/${opt('--prefix', 'replay-tail-')}${label}`);

const TOKENS = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'];
const tokensOf = (u) => TOKENS.reduce((n, k) => n + Number((u && u[k]) || 0), 0);

function read(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
}

function report(files) {
  const steps = [];            // one entry per step run, in order
  const gates = { check: [], smoke: [] };
  const disputes = [];
  const planned = [];
  const finals = [];
  const activity = {};
  let cur = null;
  for (const file of files) {
    for (const e of read(file)) {
      if (e.type === 'step') { cur = { label: e.label, turns: 0, tokens: 0, output: 0, file: path.basename(file) }; steps.push(cur); continue; }
      if (e.type === 'response' && cur) {
        cur.turns += 1; cur.tokens += tokensOf(e.usage); cur.output += Number((e.usage && e.usage.output_tokens) || 0);
        const cmds = (e.content || []).filter((b) => b.type === 'tool_use').map((b) => JSON.stringify(b.input)).join(' ');
        const kind = !cmds ? 'text only' : /"command":"(create|str_replace|insert)"|cat >>?|tee /.test(cmds) ? 'write or edit' : /\/tmp\/check|with-app|curl|node index|npm (test|start)/.test(cmds) ? 'run app or check' : /check-run\.js/.test(cmds) ? 'read the runner' : 'read code';
        activity[kind] = (activity[kind] || 0) + tokensOf(e.usage);
        if (/check-run\.js/.test(cmds) && /(sed -n|cat |head|less|view)/.test(cmds)) cur.runnerReads = (cur.runnerReads || 0) + 1;
        const text = (e.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
        const m = text.match(/^.*CHECK DISPUTE:.*$/m);
        if (m) disputes.push({ step: cur.label, line: m[0].trim().slice(0, 240) });
      }
      if (e.type === 'check_gate') gates.check.push({ ...e, step: cur && cur.label });
      if (e.type === 'plancheck_gate' || e.type === 'plan_checks' || e.type === 'plan_check_used') planned.push(e);
      if (e.type === 'final_check') finals.push(e);
      if (e.type === 'smoke_gate') gates.smoke.push({ ...e, step: cur && cur.label });
    }
  }
  return { steps, gates, disputes, planned, activity, finals };
}

const prefix = opt('--prefix', 'replay-tail-');
const files = fs.readdirSync(dir).filter((f) => f.startsWith(`${prefix}${label}-`) && f.endsWith('.jsonl')).sort().map((f) => path.join(dir, f));
if (!files.length) { console.error(`no transcript of ${label} in ${dir}`); process.exit(1); }
const r = report(files);
const kindOf = (l) => (/^checks-/.test(l) ? 'checks' : /^checkfix-/.test(l) ? 'checkfix' : /^check-/.test(l) ? 'check' : /^slice-/.test(l) ? 'slice' : 'other');
const M = (n) => `${(n / 1e6).toFixed(2)}M`;

console.log(`# ${label}: ${files.length} transcript(s)`);
console.log('\n## Steps (in order)');
for (const s of r.steps) console.log(`${s.label.padEnd(16)} turns ${String(s.turns).padStart(4)}  tokens ${M(s.tokens).padStart(7)}  output ${String(s.output).padStart(7)}  runner reads ${s.runnerReads || 0}`);
console.log('\n## Per kind');
const kinds = {};
for (const s of r.steps) { const k = kindOf(s.label); kinds[k] = kinds[k] || { turns: 0, tokens: 0, steps: 0 }; kinds[k].turns += s.turns; kinds[k].tokens += s.tokens; kinds[k].steps += 1; }
let total = 0; let turns = 0;
for (const [k, v] of Object.entries(kinds)) { total += v.tokens; turns += v.turns; console.log(`${k.padEnd(9)} steps ${v.steps}  turns ${String(v.turns).padStart(4)}  tokens ${M(v.tokens)}`); }
console.log(`total     turns ${turns}  tokens ${M(total)}  (${turns ? Math.round(total / turns / 1000) : 0}K a turn)`);
console.log('\n## Tokens by what the turn did');
for (const [k, v] of Object.entries(r.activity).sort((a, b) => b[1] - a[1])) console.log(`${k.padEnd(17)} ${M(v)}  ${total ? Math.round((100 * v) / total) : 0}%`);

console.log('\n## Plan-time checks (A57)');
if (!r.planned.length) console.log('none');
for (const e of r.planned) {
  if (e.type === 'plancheck_gate') console.log(`gate ${e.accepted ? `ended: ${e.accepted}` : `round ${e.round}`}  written ${(e.written || []).join(' ') || '-'}  valid ${(e.valid || []).join(' ') || '-'}  problems: ${Array.isArray(e.problems) ? (e.problems.length ? e.problems.join(' | ') : 'none') : e.problems}`);
  if (e.type === 'plan_checks') console.log(`${e.label}: valid ${e.valid.join(' ') || 'none'} of ${e.ids.join(' ')}; flows ${JSON.stringify((e.gate && e.gate.flows) || {})} steps ${JSON.stringify((e.gate && e.gate.steps) || {})} skipped ${JSON.stringify((e.gate && e.gate.skipped) || {})}`);
  if (e.type === 'plan_check_used') console.log(`used for ${e.id}`);
}

console.log('\n## Checks (check gate)');
const lastCheck = {};
const refused = {};
for (const g of r.gates.check) {
  if (g.invented) { (refused[g.id] = refused[g.id] || []).push(...g.invented); continue; }
  lastCheck[g.id] = { ...(lastCheck[g.id] || {}), ...g };
}
for (const [id, g] of Object.entries(lastCheck)) {
  let skipped = [];
  try { skipped = Object.keys(JSON.parse(fs.readFileSync(path.join(ws, '.eccode/smoke', `${id}.json`), 'utf8')).skip || {}); } catch (e) { /* no JSON check */ }
  console.log(`${id}: flows ${g.flows ?? '-'}  steps ${g.steps ?? '-'}  fails before the build: ${g.failsBefore}  gate rounds ${g.round ?? '-'}${g.accepted ? `  ended: ${g.accepted}` : ''}  criteria skipped: ${skipped.length ? skipped.join(' ') : 'none'}`);
}
const refusedIds = Object.keys(refused);
console.log(`names refused: ${refusedIds.length ? refusedIds.map((id) => `${id}: ${[...new Set(refused[id])].join(' ')}`).join('; ') : 'none'}`);

console.log('\n## Done gates (smoke gate)');
for (const g of r.gates.smoke) {
  const what = g.accepted ? `ended: ${g.accepted}` : `ran ${g.ran}, round ${g.round}`;
  console.log(`${String(g.step).padEnd(16)} ${g.id}: ${what}  failed: ${(g.failed || []).join(' ') || 'none'}${g.flows !== undefined ? `  failing flows ${g.flows}` : ''}`);
}
const ended = (how) => r.gates.smoke.filter((g) => g.accepted === how).map((g) => g.id);
console.log(`fast-path ends (dispute): ${ended('dispute').join(' ') || 'none'}`);
console.log(`fuse ends (no progress): ${ended('no_progress').join(' ') || 'none'}`);
console.log(`ends by rounds: ${ended('rounds').join(' ') || 'none'}`);

console.log('\n## Final verification (every check on the finished product)');
if (!r.finals.length) console.log('not run');
for (const f of r.finals) console.log(`${f.ran.length} ran (${f.ran.join(' ')}): ${f.failed.length ? `still failing ${f.failed.join(' ')}` : 'all pass'}${f.first.failed.length ? `; failing at first ${f.first.failed.join(' ')}, fix step ${f.fix}` : ''}`);

console.log('\n## CHECK DISPUTE lines');
if (!r.disputes.length) console.log('none');
for (const d of r.disputes) console.log(`${d.step}: ${d.line}`);

// The gate's last word per slice: failing checks after the checkfix step, if any.
console.log('\n## Gates left failing (last gate event per slice)');
const last = {};
for (const g of r.gates.smoke) last[g.id] = g;
const left = Object.values(last).filter((g) => (g.failed || []).length);
console.log(left.length ? left.map((g) => `${g.id} (${g.step}): ${g.failed.join(' ')}`).join('\n') : 'none');

#!/usr/bin/env node
'use strict';
// How a probe worked, from its transcript (A92): node probe-profile.js <transcript.jsonl> [more ...]
// Each tool call gets the kinds it does (one shell command can write and test):
//   X explore (read, list, search)   W write code (Write, Edit, heredoc, sed -i, edit scripts)
//   T run tests (npm test, node --test, a test or diff or fuzz script)
//   C check by hand (node -e, running the program on an example input, python3 -c)
//   G git   O other
// It prints counts, the share of calls that verify (T or C), where the first verification comes, how many
// writes were followed by a verification before the next write, and whether the last write was verified
// before the end. The sequence line shows the order, one letter per call (V: wrote and verified at once).
const fs = require('fs');

function calls(file) {
  const out = [];
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach(walk);
    if (v.type === 'tool_use' && typeof v.name === 'string') out.push({ name: v.name, input: v.input || {} });
    for (const k of Object.keys(v)) if (v[k] && typeof v[k] === 'object') walk(v[k]);
  };
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { walk(JSON.parse(line)); } catch { /* skip */ }
  }
  return out;
}

// The kinds one call does (a shell command can write a file and run the tests in one go).
function kinds(c) {
  if (['Read', 'Grep', 'Glob'].includes(c.name)) return new Set(['X']);
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(c.name)) return new Set(['W']);
  if (c.name !== 'Bash') return new Set(['O']);
  const cmd = String(c.input.command || '').replace(/^\s*cd\s+\S+\s*&&\s*/, '');
  // Heredoc bodies are file contents or scripts, not commands: judge the command lines around them.
  const lines = [];
  let skip = null;
  for (const l of cmd.split('\n')) {
    if (skip) { if (l.trim() === skip) skip = null; continue; }
    lines.push(l);
    const m = /<<-?\s*'?"?(\w+)'?"?/.exec(l);
    if (m) skip = m[1];
  }
  const shell = lines.join('\n');
  const k = new Set();
  if (/(^|[;&|]\s*)(cat|tee)\s+(-a\s+)?>{0,2}\s*\S+\.\w+\s*<</m.test(shell) || /(^|[;&|]\s*)cat\s*>{1,2}\s*\S+/m.test(shell)) k.add('W');
  if (/\bsed\s+-i\b|\bperl\s+-pi\b|\bpython3?\s+(-\s*<<|\S*edit\S*\.py)|\bpython3?\s+-\s*$/m.test(shell) || /\bpython3?\s+-\s*<</.test(cmd)) k.add('W');
  if (/\b(npm (run )?test|node --test|pytest|make test)\b/.test(shell) || /\b(node|python3?|bash|sh)\s+(\S*\/)?\S*(test|diff|fuzz|spec|check)\S*\.(js|mjs|py|sh)\b/.test(shell)) k.add('T');
  if (/\bnode\s+-e\b|\bpython3?\s+-c\b|\|\s*(\(.*\)\s*)?node\b|\bnode\s+(?!--test)\S+\.(js|mjs)\b|\bmake\b|\bbash\s+\S+\.sh\b/.test(shell) && !k.has('T')) k.add('C');
  if (/(^|[;&|]\s*)git\s/m.test(shell)) k.add('G');
  if (!k.size && /^\s*(ls|cat|head|tail|sed -n|grep|rg|find|wc|tree|file|stat|nl|awk|echo)\b/m.test(shell)) k.add('X');
  if (!k.size) k.add('O');
  return k;
}

// One letter per call: V = wrote and verified in the same call, else W, T, C, G, X, O.
function letter(k) {
  if (k.has('W') && (k.has('T') || k.has('C'))) return 'V';
  for (const x of ['W', 'T', 'C', 'G', 'X']) if (k.has(x)) return x;
  return 'O';
}

function profile(file) {
  const ks = calls(file).map(kinds);
  const n = (x) => ks.filter((k) => k.has(x)).length;
  const verifies = (k) => k.has('T') || k.has('C');
  const firstV = ks.findIndex(verifies);
  let writes = 0;
  let verifiedWrites = 0;
  for (let i = 0; i < ks.length; i++) {
    if (!ks[i].has('W')) continue;
    writes++;
    if (verifies(ks[i])) { verifiedWrites++; continue; }
    for (let j = i + 1; j < ks.length && !(ks[j].has('W') && !verifies(ks[j])); j++) if (verifies(ks[j])) { verifiedWrites++; break; }
  }
  let lastW = -1;
  ks.forEach((k, i) => { if (k.has('W')) lastW = i; });
  const lastVerified = lastW < 0 || verifies(ks[lastW]) || ks.slice(lastW + 1).some(verifies);
  return { file, calls: ks.length, explore: n('X'), write: n('W'), test: n('T'), check: n('C'), git: n('G'), other: n('O'), verifyShare: ks.length ? +(ks.filter(verifies).length / ks.length).toFixed(2) : 0, firstVerifyAt: firstV, writesFollowedByVerify: `${verifiedWrites}/${writes}`, lastWriteVerified: lastVerified, sequence: ks.map(letter).join('') };
}

for (const f of process.argv.slice(2)) {
  const p = profile(f);
  console.log(`${f}\n  calls ${p.calls}: explore ${p.explore}, write ${p.write}, test ${p.test}, check ${p.check}, git ${p.git}, other ${p.other}; verify share ${p.verifyShare}; first verify at call ${p.firstVerifyAt}; writes followed by a verify ${p.writesFollowedByVerify}; last write verified ${p.lastWriteVerified}\n  ${p.sequence}`);
}

module.exports = { kinds, letter, profile };

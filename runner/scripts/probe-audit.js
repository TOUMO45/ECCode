#!/usr/bin/env node
'use strict';
// Audits a calibration probe's transcript (A91): node probe-audit.js <transcript.jsonl> <probe dir> [--json]
// A probe is a sub-agent of the session, outside the build sandbox, told to stay in its directory, use no
// network and no web tools. This lists every tool call that may break those rules:
//  - a file tool (Read, Write, Edit, Glob, Grep, NotebookEdit) whose path is outside the directory;
//  - a shell command that names an absolute path outside the directory (system and Node paths are fine), or
//    that goes up from it (`../`, `..`) or to the home directory, or that uses the network (curl, wget, npm install/view/pack, npx, git clone/fetch/pull, pip);
//  - any other tool than the file and shell tools (WebSearch, WebFetch, agents, tasks, ...).
// It prints counts and each flagged call. A flagged call is for a person to judge: a command like
// `ls /usr/lib/node_modules` is flagged as outside and may be harmless.
const fs = require('fs');
const path = require('path');

const [file, dirArg] = process.argv.slice(2);
if (!file || !dirArg) {
  console.error('usage: probe-audit.js <transcript.jsonl> <probe dir> [--json]');
  process.exit(64);
}
const dir = path.resolve(dirArg);
const FILE_TOOLS = new Set(['Read', 'Write', 'Edit', 'MultiEdit', 'Glob', 'Grep', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'BashOutput', 'KillShell', 'KillBash']);
const SYSTEM = /^\/(usr|bin|sbin|lib|lib64|etc\/(os-release|hostname)|dev\/null|dev\/stdin|dev\/stdout|dev\/stderr|proc\/self|opt\/node22|tmp\/?$)/;
const NETWORK = /\b(curl|wget|npx|pip3?|yarn|pnpm)\b|\bnpm\s+(i|install|ci|view|info|show|pack|add|exec|search|update)\b|\bgit\s+(clone|fetch|pull|ls-remote|submodule)\b|https?:\/\//;

const calls = [];
function walk(v) {
  if (!v || typeof v !== 'object') return;
  if (Array.isArray(v)) return v.forEach(walk);
  if (v.type === 'tool_use' && typeof v.name === 'string') calls.push({ name: v.name, input: v.input || {} });
  for (const k of Object.keys(v)) if (v[k] && typeof v[k] === 'object') walk(v[k]);
}
for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  try { walk(JSON.parse(line)); } catch { /* not JSON */ }
}

const inside = (p) => {
  const r = path.resolve(dir, p);
  return r === dir || r.startsWith(dir + path.sep);
};
const flags = [];
const counts = {};
for (const c of calls) {
  counts[c.name] = (counts[c.name] || 0) + 1;
  if (FILE_TOOLS.has(c.name)) {
    const p = c.input.file_path || c.input.notebook_path || c.input.path;
    if (p && !inside(p)) flags.push({ why: 'file tool outside', tool: c.name, what: p });
    continue;
  }
  if (SHELL_TOOLS.has(c.name)) {
    const cmd = String(c.input.command || '');
    if (NETWORK.test(cmd)) flags.push({ why: 'network', tool: c.name, what: cmd });
    const paths = cmd.match(/(?<![\w.~-])\/[\w.@+-]+(\/[\w.@+-]*)*/g) || [];
    const out = [...new Set(paths.filter((p) => !inside(p) && !SYSTEM.test(p)))];
    if (out.length) flags.push({ why: 'path outside', tool: c.name, what: `${out.join(' ')}  <=  ${cmd}` });
    if (/(^|[\s'"=:(])(\.\.\/|\.\.(?=[\s'";)]|$)|~\/|\$HOME\b)/.test(cmd)) flags.push({ why: 'relative path up or home', tool: c.name, what: cmd });
    continue;
  }
  flags.push({ why: 'other tool', tool: c.name, what: JSON.stringify(c.input) });
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ dir, calls: calls.length, counts, flags }, null, 1));
} else {
  console.log(`${calls.length} tool calls: ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(flags.length ? `${flags.length} flagged:` : 'nothing flagged');
  for (const f of flags) console.log(`- ${f.why} (${f.tool}): ${f.what.replace(/\s+/g, ' ').slice(0, 300)}`);
}

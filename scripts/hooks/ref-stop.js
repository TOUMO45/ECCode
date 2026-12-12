#!/usr/bin/env node
'use strict';
// Stop hook: the stop gate of the reference-match path (/eccode:ref-build, PROTOCOL A96, A97).
// Until the build is over, the lead is sent back to work: to `eccode ref next`, which names the
// agents to start. The build is over when `eccode ref next` said so, or asked for the report
// and the report is written (lib/refnext.js): the gate passed and the second round ran, or
// no agent is left to try and the report says what is left.
// Why: A95's build wrote a whole product and 6,623 cases, then its lead ended its turn to wait
// for a background command; the fix rounds never ran. Its own instructions said not to stop.
// A rule in code holds where a rule in text did not.
//
// It acts only in a session that ran the reference-match path (the transcript names the command
// or the skill) and only when the project has .eccode/ref/. It refuses at most MAX stops per
// session, so a build that cannot pass still ends. A sub-agent's stop is another event
// (SubagentStop) and is never refused. Disable with ECCODE_HOOKS=off or ECCODE_REF_STOP=off.
// Any internal error lets the session stop.

const fs = require('fs');
const path = require('path');

const MAX = 12;
const MARKS = ['eccode:ref-build', 'ref-build-method'];
const STATE = '.stop-gate.json';

/** Did this session run the reference-match path? Its transcript names the command or the skill. */
function isRefSession(transcriptPath) {
  if (!transcriptPath) return false;
  let fd = null;
  try {
    fd = fs.openSync(transcriptPath, 'r');
    const size = Math.min(fs.fstatSync(fd).size, 64 * 1024 * 1024);
    const buf = Buffer.alloc(1024 * 1024);
    let carry = '';
    for (let pos = 0; pos < size;) {
      const n = fs.readSync(fd, buf, 0, Math.min(buf.length, size - pos), pos);
      if (n <= 0) break;
      const text = carry + buf.toString('latin1', 0, n);
      if (MARKS.some((m) => text.includes(m))) return true;
      carry = text.slice(-32);
      pos += n;
    }
  } catch (e) { /* no transcript: not ours */ } finally { if (fd !== null) { try { fs.closeSync(fd); } catch (e) { /* closed */ } } }
  return false;
}

/** {block, reason} or {block: false, note?}. opts: root, sessionId, transcriptPath, env, max. */
function decide(opts) {
  const env = opts.env || process.env;
  const off = (v) => String(v || '').toLowerCase() === 'off';
  if (off(env.ECCODE_HOOKS) || off(env.ECCODE_REF_STOP)) return { block: false };
  const root = opts.root;
  const dir = path.join(root, '.eccode', 'ref');
  if (!fs.existsSync(dir)) return { block: false };
  if (!isRefSession(opts.transcriptPath)) return { block: false };
  if (require(path.join(__dirname, '..', '..', 'lib', 'refnext')).finished(root)) return { block: false };
  const st = require(path.join(__dirname, '..', '..', 'lib', 'refmatch')).status(root);
  const max = opts.max || MAX;
  const file = path.join(dir, STATE);
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { state = {}; }
  const id = String(opts.sessionId || 'session');
  const used = Number(state[id]) || 0;
  if (used >= max) return { block: false, note: `ECCode reference build: the build is not over after ${max} refused stops; eccode ref status shows what is left.` };
  state = { [id]: used + 1 };
  try { fs.writeFileSync(file, JSON.stringify(state) + '\n'); } catch (e) { return { block: false }; }
  const reason = [
    `ECCode reference build: the work is not finished. Step ${st.step} of 6: ${st.name}${st.passed ? ' (the second round and the report are still to do)' : ''}.`,
    ...st.lines.map((l) => `  ${l}`),
    'Next: run `eccode ref next` (Bash tool, timeout 600000) and do exactly what it prints.',
    'Do it now, in this turn. Wait for nothing: run each command in the foreground (never in the background) and start each agent in the foreground. Write the report only when eccode ref next asks for it.',
    'Only if something no agent can fix blocks the build: `eccode ref stop \'<what blocks it>\'`. ECCode accepts it when the fix rounds have stalled, then asks for the report.',
    `(Stop ${used + 1} of ${max} refused. eccode ref next shows what to do.)`,
  ].join('\n');
  return { block: true, reason };
}

function main() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { raw += d; });
  process.stdin.on('end', () => {
    try {
      const input = JSON.parse(raw || '{}');
      const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
      const d = decide({ root, sessionId: input.session_id, transcriptPath: input.transcript_path });
      if (d.block) process.stdout.write(JSON.stringify({ decision: 'block', reason: d.reason }) + '\n');
      else if (d.note) process.stdout.write(JSON.stringify({ systemMessage: d.note }) + '\n');
    } catch (err) {
      // A broken check must never trap the session: report and let it stop.
      process.stderr.write(`eccode ref stop gate: ${err.message}\n`);
    }
    process.exit(0);
  });
}

if (require.main === module) main();
module.exports = { decide, isRefSession, MAX };

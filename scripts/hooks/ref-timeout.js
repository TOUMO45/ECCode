#!/usr/bin/env node
'use strict';
// PreToolUse hook for the Bash tool: a command that runs the reference-match cases
// (`eccode ref next`, `eccode ref run`, `eccode ref check`) gets the Bash tool's longest time
// limit, 10 minutes, when the caller gave none or a shorter one.
// Why (PROTOCOL A97): one whole run of a 10,000-case suite takes about 110 seconds, and the
// Bash tool stops a command after 120 seconds by default. A run that is stopped writes no
// record, so the same command would be stopped again on the next try.
// Other commands are left alone. Disable with ECCODE_HOOKS=off. Any internal error leaves
// the call unchanged.

const LIMIT = 600000;
const RUNS = /(^|[;&|(])\s*(eccode|node\s+\S*eccode\.js)\s+ref\s+(next|run|check)\b/;

function decide(input) {
  if (!input || typeof input !== 'object' || input.tool_name !== 'Bash') return null;
  const ti = input.tool_input;
  if (!ti || typeof ti !== 'object' || typeof ti.command !== 'string') return null;
  if (!RUNS.test(ti.command)) return null;
  if (/--map-only|--no-run/.test(ti.command)) return null;        // these run no case
  if (ti.run_in_background === true) return null;                  // not ours to change
  if (Number(ti.timeout) >= LIMIT) return null;
  // No permission decision: the command is asked for, or allowed, exactly as it would be without this hook.
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput: { ...ti, timeout: LIMIT } } };
}

function main() {
  if (String(process.env.ECCODE_HOOKS || '').toLowerCase() === 'off') return;
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { raw += d; });
  process.stdin.on('end', () => {
    try {
      const out = decide(JSON.parse(raw || '{}'));
      if (out) process.stdout.write(JSON.stringify(out));
    } catch (e) {
      process.stderr.write(`eccode ref-timeout: ${e.message}\n`);
    }
    process.exit(0);
  });
}

if (require.main === module) main();
module.exports = { decide, LIMIT };

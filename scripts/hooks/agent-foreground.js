#!/usr/bin/env node
'use strict';
// PreToolUse hook for the Agent tool (named Task in older Claude Code). An ECCode agent
// (subagent_type "eccode:...") always runs in the foreground: the hook sets
// run_in_background to false before the call runs.
// Why: in a headless session (`claude -p`) the session ends with the lead's turn. Claude Code
// then waits 10 minutes for background agents and stops them. A94's build lost its whole
// product this way: the lead started the builder in the background, ended its turn to wait,
// and the builder was stopped half-way. Several foreground agents still run at once when
// they are started in one message.
// Other agent types are left alone. Disable with ECCODE_HOOKS=off. Any internal error
// leaves the call unchanged.

function decide(input) {
  if (!input || typeof input !== 'object') return null;
  if (input.tool_name !== 'Agent' && input.tool_name !== 'Task') return null;
  const ti = input.tool_input;
  if (!ti || typeof ti !== 'object') return null;
  if (typeof ti.subagent_type !== 'string' || !ti.subagent_type.startsWith('eccode:')) return null;
  if (ti.run_in_background === false) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: 'ECCode runs its agents in the foreground (run_in_background: false), so a headless session cannot stop them when your turn ends. Start several in one message to run them at once.',
      updatedInput: { ...ti, run_in_background: false },
    },
  };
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
      process.stderr.write(`eccode agent-foreground: ${e.message}\n`);
    }
    process.exit(0);
  });
}

if (require.main === module) main();
module.exports = { decide };

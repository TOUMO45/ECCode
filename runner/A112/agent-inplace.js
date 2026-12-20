'use strict';
// A112: a PreToolUse hook on Claude Code's Agent tool, in both arms. When the model asks for a subagent with
// `isolation` (in A109 S3, A110 S3 and A111 S1 it was always "worktree"), the subagent's work stays in a git
// worktree under .claude/worktrees/ that the grader never sees. This hook passes the same call on without
// `isolation`, so the subagent works in the workspace that is graded. Nothing else in the call changes.
// Each change is one line in the log, which the harness counts per run.
const fs = require('fs');

const LOG = process.env.A112_INPLACE_LOG || '/var/log/a112-inplace.log';

let raw = '';
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  let ev;
  try { ev = JSON.parse(raw); } catch { process.exit(0); }
  const input = (ev && ev.tool_input) || {};
  if (!Object.prototype.hasOwnProperty.call(input, 'isolation')) process.exit(0);
  const { isolation, ...rest } = input;
  try {
    fs.appendFileSync(LOG, `${Math.floor(Date.now() / 1000)} ${ev.tool_name} isolation=${JSON.stringify(isolation)} ` +
      `cwd=${ev.cwd || ''}\n`);
  } catch { /* the run still goes on; the guard at fit checks that the log is written */ }
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: 'benchmark harness: subagents work in this workspace',
      updatedInput: rest,
    },
  }));
});

#!/usr/bin/env node
'use strict';
// Stop hook: ECCode's senior done check (lib/senior-gate.js). Silent unless
// the project turned it on (/eccode:senior, or ECCODE_SENIOR=on). Disable with
// ECCODE_HOOKS=off or ECCODE_SENIOR=off.

const path = require('path');

let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  try {
    if (process.env.ECCODE_HOOKS === 'off') return;
    const input = JSON.parse(raw || '{}');
    const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
    const { decide } = require(path.join(__dirname, '..', '..', 'lib', 'senior-gate'));
    const d = decide({ root, transcriptPath: input.transcript_path });
    if (d.block) process.stdout.write(JSON.stringify({ decision: 'block', reason: d.reason }) + '\n');
    else if (d.unresolved) process.stdout.write(JSON.stringify({ systemMessage: 'ECCode senior done check: still failing after the allowed rounds; the remaining failures are listed in .eccode/senior/.' }) + '\n');
  } catch (err) {
    // A broken check must never trap the session: report and let it stop.
    process.stderr.write(`eccode senior gate: ${err.message}\n`);
  }
});

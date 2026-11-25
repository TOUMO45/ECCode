#!/usr/bin/env node
'use strict';
// The real-bugs suite through the runner, with no model: a scripted agent
// applies each task's real fix (reference/fix.patch) from inside its isolated
// shell, then says DONE; the benchmark grades it with the hidden checks. A
// second, do-nothing agent must fail. This checks the runner, the isolation
// (the task's Python 3.8 environment bound read-only) and the grading on every
// real task before a paid run is made.
//
//   ECCODE_REALBUGS_VENVS=... TMPDIR=/tmp/rb node runner/scripts/smoke-realbugs.js [task ...]

const fs = require('fs');
const os = require('os');
const path = require('path');
const bench = require('../../lib/bench');

const SUITE = path.resolve(__dirname, '..', '..', 'bench', 'suites', 'realbugs');
const HARNESS = path.resolve(__dirname, '..', 'bin', 'harness.js');

function fixScript(patch) {
  const marker = 'EOF_HARNESS_PATCH';
  if (patch.includes(marker)) throw new Error('patch contains the heredoc marker');
  return [
    { content: [{ type: 'tool_use', id: 'toolu_s1', name: 'bash', input: { command: `cat > /tmp/fix.patch <<'${marker}'\n${patch}${patch.endsWith('\n') ? '' : '\n'}${marker}\ngit apply /tmp/fix.patch && echo APPLIED && python --version` } }], stop_reason: 'tool_use' },
    { content: [{ type: 'text', text: 'DONE: applied the fix.' }], stop_reason: 'end_turn' },
  ];
}
const NOOP = [{ content: [{ type: 'text', text: 'DONE: nothing to change.' }], stop_reason: 'end_turn' }];

const only = process.argv.slice(2);
const tasks = bench.listTasks(SUITE).filter((t) => !only.length || only.includes(t.id));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'));
const rows = [];
for (const task of tasks) {
  const patch = fs.readFileSync(path.join(task.dir, 'reference', 'fix.patch'), 'utf8');
  const fixFile = path.join(work, `${task.id}.fix.json`);
  fs.writeFileSync(fixFile, JSON.stringify(fixScript(patch)));
  const fixed = bench.runOnce(task, { agentCmd: `node ${HARNESS} --fake ${fixFile}`, variant: 'free', timeoutMs: 600000 });
  const row = { task: task.id, fixPassed: `${fixed.hiddenPassed}/${fixed.hiddenTotal}`, fixOk: fixed.hiddenPassed === fixed.hiddenTotal && fixed.hiddenTotal > 0, applied: /APPLIED/.test(JSON.stringify(fixed)) || fixed.filesChanged > 0 };
  if (only.length || rows.length < 2) {
    const noopFile = path.join(work, 'noop.json');
    fs.writeFileSync(noopFile, JSON.stringify(NOOP));
    const noop = bench.runOnce(task, { agentCmd: `node ${HARNESS} --fake ${noopFile}`, variant: 'free', timeoutMs: 600000 });
    row.noopPassed = `${noop.hiddenPassed}/${noop.hiddenTotal}`;
    row.noopFails = noop.hiddenPassed < noop.hiddenTotal;
  }
  if (!row.fixOk) row.checks = fixed.checks.map((c) => ({ id: c.id, passed: c.passed, tail: c.tail }));
  rows.push(row);
  process.stdout.write(JSON.stringify(row) + '\n');
}
const bad = rows.filter((r) => !r.fixOk || r.noopFails === false);
process.stdout.write(`\n${rows.length - bad.length}/${rows.length} tasks behave as expected\n`);
process.exitCode = bad.length ? 1 : 0;

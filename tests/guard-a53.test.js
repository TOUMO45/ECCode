'use strict';
// Review findings fixed in A53: shell tools other than Bash, and links inside the project.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { tmpProject } = require('./helpers');

const GUARD = path.join(__dirname, '..', 'scripts/hooks/guard.js');
const decide = (dir, tool, input) => {
  const r = spawnSync(process.execPath, [GUARD], { input: JSON.stringify({ cwd: dir, tool_name: tool, tool_input: input }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ECCODE_ACTOR: '' } });
  const m = /"permissionDecision"\s*:\s*"(\w+)"/.exec(r.stdout);
  return m ? m[1] : 'allow';
};

test('A53: Monitor is checked like Bash: a record write is denied', () => {
  const { dir } = tmpProject();
  assert.strictEqual(decide(dir, 'Bash', { command: 'echo x > .eccode/events.jsonl' }), 'deny');
  assert.strictEqual(decide(dir, 'Monitor', { command: 'echo x > .eccode/events.jsonl', description: 'w' }), 'deny');
  assert.strictEqual(decide(dir, 'Monitor', { command: 'tail -f .eccode/events.jsonl', description: 'watch' }), 'allow');
});

test('A53: a PowerShell write under .eccode is denied; a read passes', () => {
  const { dir } = tmpProject();
  assert.strictEqual(decide(dir, 'PowerShell', { command: 'Set-Content .eccode/events.jsonl x' }), 'deny');
  assert.strictEqual(decide(dir, 'PowerShell', { command: 'Get-Content .eccode/events.jsonl' }), 'allow');
});

test('A53: a link inside the project to a record file is judged as the record', () => {
  const { dir } = tmpProject();
  fs.symlinkSync('.eccode/events.jsonl', path.join(dir, 'ev'));
  assert.strictEqual(decide(dir, 'Write', { file_path: path.join(dir, 'ev'), content: 'x' }), 'deny');
  assert.strictEqual(decide(dir, 'Write', { file_path: path.join(dir, 'notes.md'), content: 'x' }), 'allow');
});

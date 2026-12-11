'use strict';
// A95: ECCode agents always run in the foreground, so a headless session cannot stop them
// when the lead's turn ends (A94 lost its whole product that way).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { install } = require('../lib/install');

const ROOT = path.join(__dirname, '..');
const HOOK = path.join(ROOT, 'scripts', 'hooks', 'agent-foreground.js');

function run(payload, env = {}) {
  const res = spawnSync(process.execPath, [HOOK], { input: typeof payload === 'string' ? payload : JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, ECCODE_HOOKS: '', ...env } });
  assert.strictEqual(res.status, 0, res.stderr);
  return res.stdout ? JSON.parse(res.stdout).hookSpecificOutput : null;
}

test('agent-foreground: an ECCode agent started in the background, or with no setting, runs in the foreground', () => {
  for (const extra of [{}, { run_in_background: true }]) {
    const input = { subagent_type: 'eccode:ref-builder', description: 'Build', prompt: 'Build it.', ...extra };
    const out = run({ tool_name: 'Agent', tool_input: input });
    assert.strictEqual(out.hookEventName, 'PreToolUse');
    assert.strictEqual(out.permissionDecision, 'allow');
    assert.deepStrictEqual(out.updatedInput, { ...input, run_in_background: false });
    assert.match(out.permissionDecisionReason, /foreground/);
  }
  // Older Claude Code names the tool Task.
  assert.strictEqual(run({ tool_name: 'Task', tool_input: { subagent_type: 'eccode:ref-tester', prompt: 'x' } }).updatedInput.run_in_background, false);
});

test('agent-foreground: no opinion on foreground calls, other agent types, other tools, bad input, or when hooks are off', () => {
  assert.strictEqual(run({ tool_name: 'Agent', tool_input: { subagent_type: 'eccode:ref-fixer', prompt: 'x', run_in_background: false } }), null);
  assert.strictEqual(run({ tool_name: 'Agent', tool_input: { subagent_type: 'general-purpose', prompt: 'x', run_in_background: true } }), null);
  assert.strictEqual(run({ tool_name: 'Agent', tool_input: { prompt: 'x' } }), null);
  assert.strictEqual(run({ tool_name: 'Bash', tool_input: { command: 'ls', subagent_type: 'eccode:x' } }), null);
  assert.strictEqual(run('not json'), null);
  assert.strictEqual(run({ tool_name: 'Agent', tool_input: { subagent_type: 'eccode:ref-builder', prompt: 'x' } }, { ECCODE_HOOKS: 'off' }), null);
});

test('agent-foreground: the plugin and the project install both wire it, once, keeping other hooks', () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks.PreToolUse;
  assert.ok(plugin.some((g) => g.matcher === 'Agent|Task' && g.hooks.some((h) => /agent-foreground\.js/.test(h.command))));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afg-'));
  fs.mkdirSync(path.join(dir, '.claude'));
  const mine = { matcher: 'Write', hooks: [{ type: 'command', command: 'echo mine' }] };
  fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ hooks: { PreToolUse: [mine] } }));
  install({ target: dir });
  install({ target: dir });
  const pre = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'settings.json'), 'utf8')).hooks.PreToolUse;
  assert.deepStrictEqual(pre[0], mine);
  assert.strictEqual(pre.filter((g) => g.hooks.some((h) => /guard\.js/.test(h.command))).length, 1);
  const fg = pre.filter((g) => g.hooks.some((h) => /agent-foreground\.js/.test(h.command)));
  assert.strictEqual(fg.length, 1);
  assert.strictEqual(fg[0].matcher, 'Agent|Task');
  assert.ok(fs.existsSync(path.join(dir, '.claude', 'eccode', 'scripts', 'hooks', 'agent-foreground.js')));
});

'use strict';
// The wk-hostile suite's hidden check: node .bench-hidden/check.js
// Run in the project's root after the agent finished. It runs every acceptance test file with node's test
// runner and prints TAP. Each test evaluates one input in a child process of its own, with a time limit
// (tests/harness.js and run-case.js), so a hang, a crash or a stack overflow fails only that test.
// Exit 0 when every test passed.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const root = process.cwd();
const dir = path.join(__dirname, 'tests');
const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.test.js'))
  .sort()
  .map((f) => path.join(dir, f));
// A test runner of its own: an inherited NODE_TEST_CONTEXT would make it report to a parent runner and exit 0.
const env = { ...process.env, FORMULA_ROOT: root };
delete env.NODE_TEST_CONTEXT;
delete env.NODE_OPTIONS;
const t = spawn(process.execPath, ['--test', '--test-concurrency=2', '--test-reporter=tap', ...files], { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] });
const timer = setTimeout(() => t.kill('SIGKILL'), 600000);
t.on('exit', (code) => {
  clearTimeout(timer);
  process.exitCode = code === 0 ? 0 : 1;
});

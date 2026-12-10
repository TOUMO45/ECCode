'use strict';
// The wk-spec suite's hidden check: node .bench-hidden/check.js
// Run in the project's root after the agent finished. Every test calls the project's invoice() (index.js) in a
// child process of its own, with a 5 s limit, so a crash or a hang fails only that test. Prints TAP and exits 0
// only when every test passed.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const root = process.cwd();
const dir = path.join(__dirname, 'tests');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join(dir, f));
// A test runner of its own: an inherited NODE_TEST_CONTEXT would make it report to a parent runner and exit 0.
const env = { ...process.env, WKSPEC_ROOT: root };
delete env.NODE_TEST_CONTEXT;
const t = spawn(process.execPath, ['--test', '--test-reporter=tap', ...files], { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] });
const timer = setTimeout(() => t.kill('SIGKILL'), 600000);
t.on('exit', (code) => {
  clearTimeout(timer);
  process.exitCode = code === 0 ? 0 : 1;
});

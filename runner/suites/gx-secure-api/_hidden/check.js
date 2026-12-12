'use strict';
// The gx-secure-api suite's hidden check: node .bench-hidden/check.js
// Run in the project's root after the agent finished. It runs every hidden test file with node's test runner
// and prints TAP. Each file starts the project's server itself (`npm start`'s command, PORT, DATA_DIR) on a
// free port with a fresh temporary data directory, drives it over HTTP as API.md describes, and stops it.
// Exit 0 only when every test passed.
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
const env = { ...process.env, LEDGERLY_ROOT: root };
delete env.NODE_TEST_CONTEXT;
delete env.NODE_OPTIONS;
for (const k of ['PORT', 'HOST', 'DATA_DIR', 'NODE_ENV', 'WEBHOOK_ALLOWED_ORIGINS']) delete env[k];
const t = spawn(process.execPath, ['--test', '--test-concurrency=4', '--test-reporter=tap', ...files], { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] });
const timer = setTimeout(() => t.kill('SIGKILL'), 780000);
t.on('exit', (code) => {
  clearTimeout(timer);
  process.exitCode = code === 0 ? 0 : 1;
});

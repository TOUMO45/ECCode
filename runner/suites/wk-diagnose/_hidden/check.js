'use strict';
// The wk-diagnose suite's hidden check: node .bench-hidden/check.js
// Run in the project's root after the agent finished. Runs every hidden test file with node's test runner
// (TAP). Each test calls the project's library API (or its CLI) in a child process with a timeout, so a
// hang or crash fails only that test. The tests use their own copy of the data tables (tests/data), the
// same as the fixture's data/. Exit 0 only when every test passed.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const root = process.cwd();
const fail = (msg) => {
  process.stderr.write(`check: ${msg}\n`);
  process.exit(1);
};

async function main() {
  if (!fs.existsSync(path.join(root, 'package.json'))) fail('no package.json in the project root');
  const dir = path.join(__dirname, 'tests');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join(dir, f));
  // A test runner of its own: an inherited NODE_TEST_CONTEXT would make it report to a parent runner and exit 0.
  const env = { ...process.env, TIDELANE_ROOT: root };
  delete env.NODE_TEST_CONTEXT;
  const status = await new Promise((resolve) => {
    const t = spawn(process.execPath, ['--test', '--test-reporter=tap', ...files], { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] });
    const timer = setTimeout(() => t.kill('SIGKILL'), 600000);
    t.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
  process.exitCode = status === 0 ? 0 : 1;
}

main().catch((e) => fail(e.stack || String(e)));

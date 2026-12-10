'use strict';
// The wk-async suite's hidden check: node .bench-hidden/check.js
// Run in the project's root after the agent finished. It runs every hidden test file with node's test runner
// (TAP). Each test runs its scenario in a worker thread of its own, with a time limit, so a hang, an endless
// loop or a crash in the code under test fails only that test. Exit 0 when every test passed.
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
  const env = { ...process.env, QUAYLINE_ROOT: root };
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

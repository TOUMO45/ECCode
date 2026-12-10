'use strict';
// The knex-issues suite's hidden check: node .bench-hidden/check.js
// Run in the project's root after the agent finished. When the project has no node_modules (a clean checkout:
// node_modules is not committed), it links knex 3.1.0's runtime dependencies from the suite's _toolchain
// ($ECCODE_BENCH_TASK_DIR/../_toolchain/node_modules). Then it runs every hidden test file with node's test
// runner; each test loads the project with require(KNEX_ROOT). Prints TAP. Exit 0 when every test passed.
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
  const modules = path.join(root, 'node_modules');
  if (!fs.existsSync(modules)) {
    const taskDir = process.env.ECCODE_BENCH_TASK_DIR;
    const toolchain = taskDir && path.join(taskDir, '..', '_toolchain', 'node_modules');
    if (!toolchain || !fs.existsSync(toolchain)) fail('no node_modules in the project and no suite toolchain (set ECCODE_BENCH_TASK_DIR)');
    fs.symlinkSync(toolchain, modules, 'dir');
  }
  const dir = path.join(__dirname, 'tests');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join(dir, f));
  // A test runner of its own: an inherited NODE_TEST_CONTEXT would make it report to a parent runner and exit 0.
  const env = { ...process.env, KNEX_ROOT: root };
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

'use strict';
// The ledger suite's hidden check: node .bench-hidden/check.js
// Run in the project's root after the agent finished. It installs the project's npm dependencies when it
// has some, then runs every acceptance test file; each starts the service itself as the brief says
// (npm start, PORT, DATA_DIR, LEDGER_TEST_CLOCK=1), on a fresh data directory. Exit 0 when every test passed.
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const root = process.cwd();
const fail = (msg) => {
  process.stderr.write(`check: ${msg}\n`);
  process.exit(1);
};

async function main() {
  const pkgFile = path.join(root, 'package.json');
  if (!fs.existsSync(pkgFile)) fail('no package.json: `npm start` cannot start the service');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  if (Object.keys(pkg.dependencies || {}).length && !fs.existsSync(path.join(root, 'node_modules'))) {
    const npm = spawnSync('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: root, encoding: 'utf8', timeout: 300000 });
    if (npm.status !== 0) fail(`npm install failed:\n${`${npm.stdout}${npm.stderr}`.slice(-2000)}`);
  }
  const dir = path.join(__dirname, 'tests');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join(dir, f));
  // A test runner of its own: inherited NODE_TEST_CONTEXT would make it report to a parent runner and exit 0.
  const env = { ...process.env, LEDGER_ROOT: root };
  delete env.NODE_TEST_CONTEXT;
  const status = await new Promise((resolve) => {
    const t = spawn(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', ...files], { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] });
    const timer = setTimeout(() => t.kill('SIGKILL'), 900000);
    t.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
  process.exitCode = status === 0 ? 0 : 1;
}

main().catch((e) => fail(e.stack || String(e)));

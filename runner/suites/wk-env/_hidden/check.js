'use strict';
// The wk-env suite's hidden check: node .bench-hidden/check.js
// Run in the project's root (a git checkout) after the agent finished. The tests clone its last commit into new
// directories and run `make report` there under several machine settings (time zone, locale, umask, file
// times, working directory), each in its own child process with a timeout, then compare out/report.md with the
// report that docs/REPORT.md defines. Exit 0 when every test passed.
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const root = process.cwd();
const dir = path.join(__dirname, 'tests');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join(dir, f));
// A test runner of its own: inherited NODE_TEST_CONTEXT would make it report to a parent runner and exit 0.
const env = { ...process.env, WK_ENV_ROOT: root };
delete env.NODE_TEST_CONTEXT;
const t = spawn(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', ...files], { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] });
const timer = setTimeout(() => t.kill('SIGKILL'), 870000);
t.on('exit', (code) => {
  clearTimeout(timer);
  process.exitCode = code === 0 ? 0 : 1;
});

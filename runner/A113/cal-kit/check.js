'use strict';
// The hidden check of the A113 cal-* suites: node .bench-hidden/check.js, run in the project's root.
// Each hidden test file runs on its own with node's test runner (TAP), with a time limit, so code that hangs
// loses only that file's tests. A file that is killed, or that prints no summary, is reported as all of its
// expected tests failed, so the total stays the same whatever the code does. The child's stdout is passed on
// and its stderr is dropped: the grader counts "# pass N" lines in stdout and stderr together. Exit 0 only when
// every expected test passed.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const EXPECTED = { 'b1.test.js': 5, 'b2.test.js': 5, 'b3.test.js': 5, 'b4.test.js': 5, 'b5.test.js': 5, 'b6.test.js': 5, 'regression.test.js': 10 };
const root = process.cwd();
const dir = path.join(__dirname, 'tests');
const limit = Number(process.env.CAL_FILE_TIMEOUT_MS) || 60000;
const env = { ...process.env, CAL_ROOT: root };
delete env.NODE_TEST_CONTEXT;

let allPassed = true;
let n = 0;
for (const file of Object.keys(EXPECTED).sort()) {
  const want = EXPECTED[file];
  const full = path.join(dir, file);
  const r = fs.existsSync(full)
    ? spawnSync(process.execPath, ['--test', '--test-force-exit', '--test-reporter=tap', full], { cwd: root, env, encoding: 'utf8', timeout: limit, maxBuffer: 64 << 20 })
    : { status: null, stdout: '' };
  const out = r.stdout || '';
  const tests = /^# tests (\d+)/m.exec(out);
  const pass = /^# pass (\d+)/m.exec(out);
  if (r.status === null || r.error || !tests || !pass || Number(tests[1]) !== want) {
    allPassed = false;
    const why = r.status === null ? 'timed out or crashed' : `reported ${tests ? tests[1] : 'no'} tests, expected ${want}`;
    for (let i = 0; i < want; i++) process.stdout.write(`not ok ${++n} - ${file}: ${why}\n`);
    process.stdout.write(`# tests ${want}\n# pass 0\n# fail ${want}\n`);
    continue;
  }
  process.stdout.write(out.endsWith('\n') ? out : `${out}\n`);
  n += want;
  if (r.status !== 0 || Number(pass[1]) !== want) allPassed = false;
}
process.exitCode = allPassed ? 0 : 1;

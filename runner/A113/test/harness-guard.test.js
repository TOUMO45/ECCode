'use strict';
// The harness's plugin-code guard: setup must STOP unless the ECCode clone holds the plugin commit and the branch
// changes nothing outside runner/A104-A113 and runner/suites/cal-*. `a113-kaggle.sh guard` runs only that step
// (clone if missing, then check). These tests run it against real clones of this repository.
const { test } = require('node:test');
const assert = require('node:assert');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const HARNESS = path.join(ROOT, 'runner/A113/a113-kaggle.sh');
const PLAN = path.join(ROOT, 'runner/A113/kaggle-plan.md');
const BRANCH = 'local/a105-kaggle';
const URL = `file://${ROOT}`;
const T = { timeout: 120000 };

const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'a113-guard-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
// PRIV is the folder that holds the clone at PRIV/eccode, as in the harness.
const guard = (priv) => spawnSync('bash', [HARNESS, 'guard'], {
  encoding: 'utf8',
  env: { ...process.env, A113_PRIV: priv, A113_OUT: path.join(priv, 'out'), A113_REPO: URL, A113_BRANCH: BRANCH },
});
const clone = (priv, ...flags) => execFileSync('git', ['clone', '-q', ...flags, '--branch', BRANCH, URL, path.join(priv, 'eccode')], { stdio: 'ignore' });

test('guard: a shallow clone that lacks the plugin commit is a STOP', T, (t) => {
  const priv = tmp(t);
  clone(priv, '--depth', '1');
  const r = guard(priv);
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /STOP: plugin commit 6b0699b0 is not in the clone/);
});

test('guard: a commit outside the allow-list is a STOP that names the file', T, (t) => {
  const priv = tmp(t);
  clone(priv, '--single-branch');
  const src = path.join(priv, 'eccode');
  fs.mkdirSync(path.join(src, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(src, 'docs/a113-negative.md'), 'negative test\n');
  git(src, 'add', 'docs/a113-negative.md');
  git(src, '-c', 'user.name=Claude', '-c', 'user.email=noreply@anthropic.com', 'commit', '-q', '-m', 'negative test');
  const r = guard(priv);
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /STOP: branch changes files outside runner\/A104-A113 and runner\/suites\/cal-\*: docs\/a113-negative\.md/);
});

test('guard: with no clone yet, its own clone passes and logs the plugin commit', T, (t) => {
  const priv = tmp(t);
  const r = guard(priv);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /plugin code = 6b0699b0 \(diff only runner\/A104-A113 and runner\/suites\/cal-\*\)/);
});

test("guard: each clone command in kaggle-plan.md gives a clone that passes", T, (t) => {
  const lines = [...new Set(fs.readFileSync(PLAN, 'utf8').split('\n').filter((l) => /^!git clone /.test(l)))];
  assert.ok(lines.length > 0, 'no clone command found in kaggle-plan.md');
  for (const line of lines) {
    const argv = line.slice(1).trim().split(/\s+/);
    const priv = tmp(t);
    const iUrl = argv.findIndex((a) => /^https:\/\//.test(a));
    assert.ok(iUrl > 0, `no https URL in: ${line}`);
    argv[iUrl] = URL;
    argv[argv.length - 1] = path.join(priv, 'eccode');
    execFileSync(argv[0], argv.slice(1), { stdio: 'ignore' });
    const r = guard(priv);
    assert.strictEqual(r.status, 0, `${line}\n${r.stdout}${r.stderr}`);
  }
});

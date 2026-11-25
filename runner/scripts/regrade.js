#!/usr/bin/env node
'use strict';
// Grade each item of a project chain again, from its committed work, with the
// suite's own hidden checks. The benchmark commits an item's final state as
// "work item: <task id>"; this checks that commit out in a clean directory (no
// node_modules: a check installs a project's dependencies itself), places the
// hidden files as the benchmark does, runs the item's hidden check commands and
// records every acceptance test's result.
//
//   node runner/scripts/regrade.js <workspace-git-or-mirror> <suite-dir> [--out results.jsonl]

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const bench = require('../../lib/bench');

function git(dir, args) {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/**
 * node --test summary counts, and each test's line, from a check's output.
 * A check may run several test files in a row (a regression check runs c1
 * then c2): their summaries add up.
 */
function testsOf(output) {
  const num = (k) => {
    const ms = [...output.matchAll(new RegExp(`^# ${k} (\\d+)`, 'gm'))];
    return ms.length ? ms.reduce((a, m) => a + Number(m[1]), 0) : null;
  };
  const lines = output.split('\n').filter((l) => /^(not )?ok \d+ - /.test(l)).map((l) => l.replace(/^(not ok|ok) \d+ - /, (m, s) => (s === 'ok' ? 'PASS ' : 'FAIL ')));
  return { tests: num('tests'), pass: num('pass'), fail: num('fail'), lines };
}

function main() {
  const [repo, suiteDir] = process.argv.slice(2);
  const oi = process.argv.indexOf('--out');
  const out = oi > 0 ? process.argv[oi + 1] : null;
  if (!repo || !suiteDir) {
    process.stderr.write('usage: regrade.js <workspace-git-or-mirror> <suite-dir> [--out results.jsonl]\n');
    process.exitCode = 64;
    return;
  }
  const tasks = new Map(bench.listTasks(path.resolve(suiteDir)).map((t) => [t.id, t]));
  // An item's work: the benchmark's "work item: <id>" commit (made when the next item starts),
  // or the runner's "harness final: <id>" snapshot (made when the model finishes, under
  // refs/harness/; the only record of a chain's last item). The runner's snapshot wins.
  const byTask = new Map();
  for (const l of git(repo, ['log', '--all', '--reverse', '--format=%H %s']).split('\n').filter(Boolean)) {
    const [sha, ...rest] = l.split(' ');
    const subject = rest.join(' ');
    const m = /^(work item|harness final): (\S+)/.exec(subject);
    if (!m) continue;
    const prev = byTask.get(m[2]);
    if (prev && prev.kind === 'harness final' && m[1] === 'work item') continue;
    byTask.set(m[2], { sha, subject, task: m[2], kind: m[1] });
  }
  const items = [...byTask.values()];
  const rows = [];
  for (const item of items) {
    const task = tasks.get(item.task);
    if (!task) continue;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `regrade-${item.task}-`));
    git(os.tmpdir(), ['clone', '-q', path.resolve(repo), dir]);
    git(dir, ['checkout', '-q', item.sha]);
    bench.placeHidden(task, dir);
    // The suite's hidden files are CommonJS. Inside a project whose package.json says
    // "type": "module" (allowed by the briefs), Node would load them as ES modules and the
    // check would crash before testing anything; their own package.json keeps them CommonJS.
    fs.writeFileSync(path.join(dir, '.bench-hidden', 'package.json'), '{"type": "commonjs"}\n');
    const env = { ...process.env, ...bench.taskEnv(task), ECCODE_BENCH_TASK_DIR: task.dir };
    const checks = bench.hiddenChecksOf(task).map(({ id, command, timeoutMs }) => {
      const r = spawnSync(command, { cwd: dir, shell: true, encoding: 'utf8', timeout: timeoutMs || 900000, maxBuffer: 64 * 1024 * 1024, env });
      const output = `${r.stdout || ''}${r.stderr || ''}`;
      return { id, command, passed: r.status === 0, ...testsOf(output), tail: output.split('\n').slice(-15).join('\n') };
    });
    const row = { task: item.task, commit: item.sha, source: item.kind, hiddenPassed: checks.filter((c) => c.passed).length, hiddenTotal: checks.length, checks, regradedAt: new Date().toISOString() };
    rows.push(row);
    if (out) fs.appendFileSync(out, JSON.stringify(row) + '\n');
    const t = checks.find((c) => c.id === 'target') || checks[0];
    process.stdout.write(`${item.task} @${item.sha.slice(0, 7)}: ${checks.map((c) => `${c.id} ${c.passed ? 'pass' : 'FAIL'}${c.tests !== null ? ` (${c.pass}/${c.tests} tests)` : ''}`).join(', ')}\n`);
    for (const l of (t && t.lines) || []) if (l.startsWith('FAIL')) process.stdout.write(`    ${l}\n`);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (!rows.length) process.stdout.write('no committed work items yet\n');
}

main();

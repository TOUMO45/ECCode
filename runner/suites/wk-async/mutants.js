'use strict';
// Checks that the hidden tests tell right from wrong: node mutants.js
// Builds variants of _reference/lib/queue.js in a temp dir, grades each as validate.js does, and prints the
// failing tests by group. Mutants (a planted bug put back alone, or a plausible half-fix) must fail at least one
// test; valid variants (other correct designs) must pass all.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const here = __dirname;
const src = fs.readFileSync(path.join(here, '_reference', 'lib', 'queue.js'), 'utf8');
const THEN = "    Promise.resolve(result).then(\n      (value) => this._endAttempt(task, attempt, 'ok', value),\n      (err) => this._endAttempt(task, attempt, 'error', err),\n    );";
const thenFinally = (body) => `${THEN.slice(0, -1)}.finally(() => { ${body} });`;
const RELEASE = '    task.attempt = null;\n    this._running -= 1;\n    if (task.group !== undefined) this._busyGroups.delete(task.group);\n    this._schedulePump();\n';
const SETTLE = "    if (how === 'ok') this._settle(task, true, payload);\n    else if (how !== 'cancel' && task.attempts <= task.retries) this._waitForRetry(task);\n    else this._settle(task, false, payload);\n";
const ABORT = "    if (how === 'timeout' || how === 'cancel') attempt.controller.abort(payload);";
const STORE_TIMER = '      if (this._keys.get(key) === entry) this._keys.delete(key);\n    }, this._resultTtlMs);';

const variants = [
  ['mutant', 'bug 1 alone: key in flight from the start only', [
    ['    if (task.key !== undefined) this._keys.set(task.key, { task });\n    if (task.signal', '    if (task.signal'],
    ["    task.state = 'running';\n    this._running += 1;", "    task.state = 'running';\n    if (attempt.number === 1 && task.key !== undefined) this._keys.set(task.key, { task });\n    this._running += 1;"],
  ]],
  ['mutant', 'bug 2 alone: slot freed when the function settles', [
    [RELEASE, '    task.attempt = null;\n'],
    [THEN, thenFinally('this._running -= 1; if (task.group !== undefined) this._busyGroups.delete(task.group); this._schedulePump();')],
  ]],
  ['mutant', 'bug 2 half-fix: slot freed on timeout and again by a late answer', [
    [THEN, thenFinally('if (attempt.timedOut) { this._running -= 1; this._schedulePump(); }')],
    ["        attempt.timer = null;\n        this._endAttempt(task, attempt, 'timeout'", "        attempt.timer = null;\n        attempt.timedOut = true;\n        this._endAttempt(task, attempt, 'timeout'"],
  ]],
  ['mutant', 'bug 2 half-fix: slot freed on timeout, but not on cancel', [
    [RELEASE, "    task.attempt = null;\n    if (how !== 'cancel') { this._running -= 1; if (task.group !== undefined) this._busyGroups.delete(task.group); this._schedulePump(); }\n"],
    [THEN, thenFinally('if (attempt.cancelled) { this._running -= 1; if (task.group !== undefined) this._busyGroups.delete(task.group); this._schedulePump(); }')],
    ["      case 'running':\n        this._endAttempt", "      case 'running':\n        task.attempt.cancelled = true;\n        this._endAttempt"],
  ]],
  ['mutant', 'bug 3 alone: retry timer left armed', [
    ['        this._clock.clearTimeout(task.retryTimer);\n        task.retryTimer = null;\n        this._settle(task, false, error);', '        this._settle(task, false, error);'],
    ["      task.retryTimer = null;\n      if (task.state !== 'retrying') return;\n", '      task.retryTimer = null;\n'],
  ]],
  ['mutant', 'bug 4 alone: queued cancel skips the bookkeeping', [
    ['        this._line.remove(task);\n        this._settle(task, false, error);', "        this._line.remove(task);\n        task.state = 'settled';\n        task.reject(error);"],
  ]],
  ['mutant', 'bug 4 half-fix: queued cancel forgets the key', [
    ['        this._line.remove(task);\n        this._settle(task, false, error);', "        this._line.remove(task);\n        task.state = 'settled';\n        this._unsettled.delete(task);\n        task.reject(error);\n        if (this._unsettled.size === 0) this._wakeIdle();"],
  ]],
  ['mutant', 'bug 5 alone: expiry timer deletes whatever holds the key', [
    [STORE_TIMER, '      this._keys.delete(key);\n    }, this._resultTtlMs);'],
    ['        this._dropResult(opts.key, entry); // expired; its timer may not have run yet (section 11)\n', ''],
  ]],
  ['mutant', 'feature missing', [
    ['      if (task.group !== undefined && this._busyGroups.has(task.group)) {', '      if (false) {'],
    ["    if (group !== undefined && !isName(group)) throw new TypeError('group must be a non-empty string');\n", ''],
  ]],
  ['mutant', 'feature: head-of-line blocking', [['        skipped.push(task);\n        continue;', '        skipped.push(task);\n        break;']]],
  ['mutant', 'feature: group freed when the function settles', [
    ["    if (task.group !== undefined) this._busyGroups.delete(task.group);\n    this._schedulePump();\n    if (how === 'ok')", "    this._schedulePump();\n    if (how === 'ok')"],
    [THEN, thenFinally('if (task.group !== undefined) { this._busyGroups.delete(task.group); this._schedulePump(); }')],
  ]],
  ['mutant', 'feature: a retrying task holds its group', [
    ["    if (task.group !== undefined) this._busyGroups.delete(task.group);\n    this._schedulePump();\n    if (how === 'ok')", "    if (task.group !== undefined && !(how !== 'ok' && how !== 'cancel' && task.attempts <= task.retries)) this._busyGroups.delete(task.group);\n    this._schedulePump();\n    if (how === 'ok')"],
    ["      task.state = 'queued';\n      this._line.push(task); // its", "      task.state = 'queued';\n      if (task.group !== undefined) this._busyGroups.delete(task.group);\n      this._line.push(task); // its"],
  ]],
  ['valid', 'bug 5 fixed by dropping the old timer only', [[STORE_TIMER, '      this._keys.delete(key);\n    }, this._resultTtlMs);']]],
  ['valid', 'joined calls get a derived promise', [['if (entry.task !== null) return entry.task.promise;', 'if (entry.task !== null) return entry.task.promise.then((v) => v);']]],
  ['valid', 'close() is async', [['  close() {\n    this._closed = true;\n    return this.drain();\n  }', '  async close() {\n    this._closed = true;\n    await this.drain();\n  }']]],
  ['valid', 'the attempt is aborted before the task settles', [[`${SETTLE}${ABORT}`, `${ABORT}\n${SETTLE.slice(0, -1)}`]]],
  ['valid', 'stored values have no expiry timer', [[`    entry.timer = this._clock.setTimeout(() => {\n      entry.timer = null;\n${STORE_TIMER}\n`, '']]],
  ['valid', 'the retry timer checks the state instead of being cleared', [['        this._clock.clearTimeout(task.retryTimer);\n        task.retryTimer = null;\n        this._settle(task, false, error);', '        this._settle(task, false, error);']]],
  ['valid', 'drain() shares one promise', [[
    '  drain() {\n    if (this._unsettled.size === 0) return Promise.resolve();\n    return new Promise((resolve) => this._idleWaiters.push(resolve));\n  }',
    '  drain() {\n    if (this._unsettled.size === 0) return Promise.resolve();\n    if (!this._idle) this._idle = new Promise((resolve) => this._idleWaiters.push(() => { this._idle = null; resolve(); }));\n    return this._idle;\n  }',
  ]]],
];

let problems = 0;
for (const [kind, name, edits] of variants) {
  let code = src;
  for (const [from, to] of edits) {
    if (code.split(from).length !== 2) {
      console.log(`PROBLEM ${name}: an edit does not match the reference exactly once`);
      problems++;
    }
    code = code.replace(from, () => to);
  }
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wk-async-mutant-'));
  fs.cpSync(path.join(here, '_reference'), ws, { recursive: true });
  fs.writeFileSync(path.join(ws, 'lib', 'queue.js'), code);
  fs.cpSync(path.join(here, '_hidden'), path.join(ws, '.bench-hidden'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.bench-hidden', 'package.json'), '{"type": "commonjs"}\n');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['.bench-hidden/check.js'], { cwd: ws, env, encoding: 'utf8', maxBuffer: 64 << 20, timeout: 600000 });
  fs.rmSync(ws, { recursive: true, force: true });
  const results = [...`${r.stdout}`.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)].map((m) => ({ pass: m[1] === 'ok', name: m[2] }));
  const failed = results.filter((t) => !t.pass);
  const groups = {};
  for (const t of failed) {
    const g = /^(regression|bug \d+|feature|stress):/.exec(t.name);
    const label = g ? g[1] : t.name;
    groups[label] = (groups[label] || 0) + 1;
  }
  const verdict = kind === 'mutant' ? (failed.length > 0 ? 'caught' : 'NOT CAUGHT') : failed.length === 0 ? 'passes' : 'WRONGLY FAILS';
  console.log(`${kind} ${verdict}: ${name}: ${results.length - failed.length}/${results.length} ${JSON.stringify(groups)}`);
  if (verdict === 'NOT CAUGHT' || verdict === 'WRONGLY FAILS' || results.length === 0) problems++;
}
console.log(problems ? `${problems} problem(s)` : 'every mutant caught, every valid variant passes');
process.exitCode = problems ? 1 : 0;

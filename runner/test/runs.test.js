'use strict';
// runs.js: the build registry, and auto-resume after a container restart (A86).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const RUNS = path.join(__dirname, '..', 'scripts', 'runs.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(50); }
  throw new Error('timed out');
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runs-'));
  const reg = path.join(dir, 'runs');
  const mark = path.join(dir, 'mark.txt');
  const script = path.join(dir, 'fake-build.sh');
  // A build that registers itself as full-build.sh does, notes each start, works, then ends.
  fs.writeFileSync(script, `#!/bin/bash\nL=$1\nN=$(node ${JSON.stringify(RUNS)} start "$L" --pid $$ -- "$0" "$@") || exit 1\necho "start pid=$$ resume=\${RUNS_RESUME:-0} n=$N suite=\${FULL_SUITE:-}" >> ${JSON.stringify(mark)}\nsleep "\${FAKE_SLEEP:-30}"\nnode ${JSON.stringify(RUNS)} end "$L" done "fake done"\n`);
  fs.chmodSync(script, 0o755);
  const env = (boot, extra = {}) => ({ ...process.env, HARNESS_RUNS_DIR: reg, RUNS_BOOT_ID: boot, ...extra });
  const runs = (boot, ...args) => spawnSync(process.execPath, [RUNS, ...args], { env: env(boot), encoding: 'utf8' });
  const entry = (label) => { try { return JSON.parse(fs.readFileSync(path.join(reg, `${label}.json`), 'utf8')); } catch { return null; } };
  const marks = () => (fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8').trim().split('\n') : []);
  const launch = (boot, label, extra = {}) => {
    const log = path.join(dir, `${label}.log`);
    const fd = fs.openSync(log, 'a');
    const c = spawn(script, [label, '--opt', 'x'], { env: env(boot, extra), detached: true, stdio: ['ignore', fd, fd] });
    c.unref();
    fs.closeSync(fd);
    return { pid: c.pid, log };
  };
  const kill = (pid) => { try { process.kill(-pid, 'SIGKILL'); } catch { /* gone */ } };
  return { dir, reg, script, runs, entry, marks, launch, kill };
}

test('a build cut by a container restart is started again once, with its own command, settings and log; never twice', async () => {
  const t = setup();
  const first = t.launch('boot-a', 'b1', { FULL_SUITE: 'pantry-brief', OPENAI_API_KEY: 'sk-not-recorded' });
  const e = await waitFor(() => { const x = t.entry('b1'); return x && x.status === 'running' && x.pid === first.pid && x; });
  assert.deepStrictEqual(e.command, [t.script, 'b1', '--opt', 'x']);
  assert.strictEqual(e.log, first.log);
  assert.strictEqual(e.env.FULL_SUITE, 'pantry-brief');
  assert.ok(!JSON.stringify(e).includes('sk-not-recorded'), 'no key is recorded');
  // the same boot: alive, nothing to do
  assert.match(t.runs('boot-a', 'resume').stdout, /b1: running/);
  // the container restarts: every process stops, every file stays, the boot id changes
  t.kill(first.pid);
  await waitFor(() => { try { process.kill(first.pid, 0); return false; } catch { return true; } });
  const r = t.runs('boot-b', 'resume');
  assert.match(r.stdout, /b1: RESUMED from its checkpoint \(container restart, resume 1\)/);
  await waitFor(() => t.marks().length === 2);
  assert.match(t.marks()[1], /resume=1 n=1 suite=pantry-brief/);
  const after = t.entry('b1');
  assert.strictEqual(after.resumes, 1);
  assert.strictEqual(after.boot, 'boot-b');
  assert.strictEqual(after.firstStarted, e.firstStarted);
  assert.match(fs.readFileSync(first.log, 'utf8'), /auto-resume 1 of b1: the container restarted/);
  // resumed again in the same boot: it is running, so it is not started twice
  assert.match(t.runs('boot-b', 'resume').stdout, /b1: running/);
  await sleep(300);
  assert.strictEqual(t.marks().length, 2);
  // a second process on the same workspace is refused
  const twice = spawnSync(t.script, ['b1'], { env: { ...process.env, HARNESS_RUNS_DIR: t.reg, RUNS_BOOT_ID: 'boot-b' }, encoding: 'utf8' });
  assert.match(twice.stderr, /already running/);
  t.kill(after.pid);
});

test('a build that died in this boot is not resumed unless forced; a stopped or finished build never is; a build cut too often is given up', async () => {
  const t = setup();
  const one = t.launch('boot-a', 'b2');
  await waitFor(() => t.entry('b2') && t.entry('b2').pid === one.pid);
  t.kill(one.pid);
  await waitFor(() => { try { process.kill(one.pid, 0); return false; } catch { return true; } });
  assert.match(t.runs('boot-a', 'resume').stdout, /b2: its process ended in this boot .* not resumed/);
  assert.match(t.runs('boot-a', 'resume', '--force', 'b2').stdout, /b2: RESUMED .*forced/);
  const forced = await waitFor(() => { const x = t.entry('b2'); return x.resumes === 1 && x; });
  // stopped on purpose: it ends and is never resumed, even after a restart
  assert.match(t.runs('boot-a', 'stop', 'b2').stdout, /stopped; it will not be resumed/);
  await waitFor(() => { try { process.kill(forced.pid, 0); return false; } catch { return true; } });
  assert.match(t.runs('boot-z', 'resume').stdout, /no build is registered as running/);
  assert.match(t.runs('boot-z', 'list').stdout, /b2: stopped/);
  // a finished build is left alone
  t.launch('boot-a', 'b3', { FAKE_SLEEP: '0' });
  await waitFor(() => t.entry('b3') && t.entry('b3').status === 'done');
  assert.ok(!/b3/.test(t.runs('boot-z', 'resume').stdout));
  // cut more times than the limit: given up, with the reason
  const e = t.entry('b3');
  fs.writeFileSync(path.join(t.reg, 'b3.json'), JSON.stringify({ ...e, status: 'running', resumes: 8, boot: 'boot-old', pid: 999999 }));
  assert.match(t.runs('boot-z', 'resume').stdout, /b3: cut 9 times, given up/);
  assert.strictEqual(t.entry('b3').status, 'gave-up');
});

test('resume --quiet says nothing when nothing was cut (the SessionStart hook adds only news to the session)', () => {
  const t = setup();
  const r = t.runs('boot-a', 'resume', '--quiet');
  assert.strictEqual(r.status, 0);
  assert.strictEqual(r.stdout, '');
});

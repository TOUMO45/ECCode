'use strict';
// Runs `make report` in a fresh clone of the project's last commit, under one machine's settings.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const ROOT = process.env.WK_ENV_ROOT || process.cwd();
const HIDDEN = path.join(__dirname, '..');
const EXPECTED = fs.readFileSync(path.join(HIDDEN, 'expected-report.md'), 'utf8');
const RAW_SHA = JSON.parse(fs.readFileSync(path.join(HIDDEN, 'raw-sha256.json'), 'utf8'));
const MAKE_TIMEOUT_MS = 45000;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'wk-env-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));

// The clone sees none of this machine's git settings (autocrlf and the like): only the repository's own.
const GIT_ENV = { PATH: process.env.PATH, HOME: work, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', LC_ALL: 'C' };

/** A fresh clone of ROOT's HEAD in a new directory, made under the given umask. Throws with git's message. */
function freshClone(dest, umask = '022') {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const r = spawnSync('/bin/sh', ['-c', `umask ${umask} && exec git -c safe.directory='*' clone -q --no-hardlinks "$1" "$2"`, 'sh', ROOT, dest], { env: GIT_ENV, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git clone of the project's last commit failed: ${(r.stderr || r.stdout || '').trim()}`);
  return dest;
}

/** Every file under dir, as paths relative to it, in byte order. */
function filesUnder(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(path.relative(dir, p));
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}

/**
 * Gives the raw files modification times in an order, as a copy or a checkout on another machine might:
 * 'ascending' (in name order), 'descending', 'equal' or 'shuffled' (a fixed order). One minute apart, a day ago.
 */
function setRawTimes(dir, order) {
  const files = filesUnder(path.join(dir, 'data', 'raw'));
  const base = Math.floor(Date.now() / 1000) - 86400;
  let rank;
  if (order === 'ascending') rank = files.map((_, i) => i);
  else if (order === 'descending') rank = files.map((_, i) => files.length - 1 - i);
  else if (order === 'equal') rank = files.map(() => 0);
  else if (order === 'shuffled') {
    const key = (f) => crypto.createHash('sha256').update(`wk-env:${f}`).digest('hex');
    const shuffled = [...files].sort((a, b) => (key(a) < key(b) ? -1 : 1));
    rank = files.map((f) => shuffled.indexOf(f));
  } else throw new Error(`unknown order ${order}`);
  files.forEach((f, i) => {
    const t = base + rank[i] * 60;
    fs.utimesSync(path.join(dir, 'data', 'raw', f), t, t);
  });
}

/**
 * One machine: a fresh clone under its umask, raw file times in its order, then `make report` (or
 * `make -C <clone> report` from another directory) with only PATH, a new HOME and its own variables, in its
 * own process group, killed after MAKE_TIMEOUT_MS. Never throws: problems are in the result's error.
 */
async function runMachine(m) {
  const base = path.join(work, m.id);
  const dir = path.join(base, 'brinewood-report');
  const res = { machine: m, dir, status: null, output: '', report: null, error: null };
  try {
    freshClone(dir, m.umask);
    setRawTimes(dir, m.times);
  } catch (e) {
    res.error = e.message;
    return res;
  }
  const home = path.join(base, 'home');
  const elsewhere = path.join(base, 'elsewhere');
  fs.mkdirSync(home);
  fs.mkdirSync(elsewhere);
  const args = m.makeC ? ['-C', dir, 'report'] : ['report'];
  const env = { PATH: process.env.PATH, HOME: home, ...m.vars };
  await new Promise((resolve) => {
    let child;
    try {
      child = spawn('/bin/sh', ['-c', `umask ${m.umask} && exec make "$@"`, 'sh', ...args], { cwd: m.makeC ? elsewhere : dir, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      res.error = `could not start make: ${e.message}`;
      resolve();
      return;
    }
    let done = false;
    let timer = null;
    // Ends the run even if a process that escaped the group keeps make's output open.
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      resolve();
    };
    const killGroup = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // already gone
      }
    };
    timer = setTimeout(() => {
      res.error = `make report did not finish within ${MAKE_TIMEOUT_MS / 1000} s`;
      killGroup();
      setTimeout(finish, 2000);
    }, MAKE_TIMEOUT_MS);
    const collect = (d) => {
      if (res.output.length < 1 << 20) res.output += d;
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (e) => {
      res.error = `could not start make: ${e.message}`;
      finish();
    });
    child.on('exit', (code, signal) => {
      res.status = code === null ? signal : code;
      killGroup(); // leftovers of the run: nothing may keep running after make has returned
      setTimeout(finish, 2000);
    });
    child.on('close', finish);
  });
  const file = path.join(dir, 'out', 'report.md');
  try {
    res.report = fs.readFileSync(file);
    res.fileMode = fs.statSync(file).mode & 0o7777;
    res.dirMode = fs.statSync(path.dirname(file)).mode & 0o7777;
  } catch {
    // no report: the tests say so
  }
  return res;
}

const runs = new Map();
/** The machine's run, made once and shared by its tests. */
function machine(m) {
  if (!runs.has(m.id)) runs.set(m.id, runMachine(m));
  return runs.get(m.id);
}

const tail = (s, n = 1500) => (s.length > n ? `...${s.slice(-n)}` : s);

/** The report as text, or a failure that says why there is none. */
function reportText(res) {
  if (res.error) throw new Error(`${res.error}\n${tail(res.output)}`);
  if (res.status !== 0) throw new Error(`make report exited with ${res.status}:\n${tail(res.output)}`);
  if (!res.report) throw new Error(`make report exited 0 but wrote no out/report.md in the clone:\n${tail(res.output)}`);
  return res.report.toString('utf8');
}

/** A part of a report: 'head' (the lines before the first ## heading) or the lines of the section `## <name>`. */
function part(text, name) {
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  if (name === 'head') {
    const end = lines.findIndex((l) => l.startsWith('## '));
    return lines.slice(0, end < 0 ? lines.length : end);
  }
  const start = lines.indexOf(`## ${name}`);
  if (start < 0) return [`(no "## ${name}" heading)`];
  let end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  if (end < 0) end = lines.length;
  return lines.slice(start, end);
}

module.exports = { ROOT, EXPECTED, RAW_SHA, work, freshClone, filesUnder, machine, reportText, part };

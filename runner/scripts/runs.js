#!/usr/bin/env node
'use strict';
/**
 * The build registry, and auto-resume after a container restart (PROTOCOL A86).
 *
 * A container restart stops every process and keeps every file (A70), so a build is resumed by running
 * its own command again: full-build.sh finds its workspace, and the harness its checkpoint.
 *   runs.js start <label> [--pid <pid>] -- <command> [args...]   full-build.sh, as it starts: how to run it again
 *   runs.js end <label> <status> [summary...]      full-build.sh, when it ends
 *   runs.js resume [--force <label>]               start again each "running" build whose container restarted
 *   runs.js stop <label>                           stop a build on purpose: it is never resumed
 *   runs.js list                                   one line per build
 * Only a build cut by a restart (another boot id) is resumed. A build that died in this boot was stopped
 * on purpose or crashed: it is reported, and started again only with --force. No secret is recorded: the
 * entry keeps only the named settings below; a key comes from the environment that resumes it.
 * Registry: $HARNESS_RUNS_DIR (default /home/user/harness/runs), one <label>.json per build.
 */
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const DIR = process.env.HARNESS_RUNS_DIR || '/home/user/harness/runs';
const MAX_RESUMES = Number(process.env.RUNS_MAX_RESUMES || 8);
/** The settings a build is launched with that are worth keeping (never a key, token or password). */
const KEPT_ENV = ['FULL_SUITE', 'FULL_MODEL', 'HARNESS_EXCLUDE', 'HARNESS_LEDGER', 'HARNESS_CEILING_TOKENS', 'HARNESS_CEILING_USD', 'HARNESS_STOP_FRACTION', 'HARNESS_TRANSCRIPT_DIR', 'HARNESS_RUNS_DIR'];

const bootId = () => process.env.RUNS_BOOT_ID || fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
const file = (label) => path.join(DIR, `${label.replace(/[^\w.-]/g, '_')}.json`);
const load = (label) => { try { return JSON.parse(fs.readFileSync(file(label), 'utf8')); } catch { return null; } };
const save = (e) => { fs.mkdirSync(DIR, { recursive: true }); const f = file(e.label); fs.writeFileSync(`${f}.tmp`, `${JSON.stringify(e, null, 2)}\n`); fs.renameSync(`${f}.tmp`, f); };
const all = () => (fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => load(f.slice(0, -5))).filter(Boolean) : []);
const now = () => new Date().toISOString();
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const alive = (e) => e.boot === bootId() && pidAlive(e.pid);

/** Where a process's standard output goes, when it is a file. */
function stdoutOf(pid) {
  try { const t = fs.readlinkSync(`/proc/${pid}/fd/1`); return t.startsWith('/') && !t.startsWith('/dev/') && fs.existsSync(t) ? t : null; } catch { return null; }
}

/** Every descendant of a process, deepest first. */
function descendants(pid) {
  let rows;
  try { rows = execFileSync('ps', ['-e', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number)); } catch { return []; }
  const out = [];
  const walk = (p) => { for (const [c, pp] of rows) if (pp === p) { walk(c); out.push(c); } };
  walk(pid);
  return out;
}

function start(label, command, pidArg) {
  if (!command.length) throw new Error('usage: runs.js start <label> [--pid <pid>] -- <command> [args...]');
  const old = load(label);
  const pid = Number(pidArg) || process.ppid; // a caller in $(...) passes its own $$: the subshell's pid dies at once
  if (old && old.status === 'running' && old.pid !== pid && alive(old)) throw new Error(`${label} is already running (pid ${old.pid}); not started twice on one workspace`);
  const env = {};
  for (const k of KEPT_ENV) if (process.env[k] !== undefined) env[k] = process.env[k];
  const e = {
    label,
    command,
    cwd: process.cwd(),
    env: process.env.RUNS_RESUME && old ? old.env : env, // a resume keeps the first launch's settings
    log: stdoutOf(pid) || (old && old.log) || path.join(DIR, `${label}.log`),
    status: 'running',
    pid,
    boot: bootId(),
    firstStarted: (old && old.status === 'running' && old.firstStarted) || now(),
    started: now(),
    resumes: process.env.RUNS_RESUME && old ? old.resumes : 0,
    resumedAt: process.env.RUNS_RESUME && old ? old.resumedAt : [],
  };
  save(e);
  process.stdout.write(`${e.resumes}\n`);
}

function end(label, status, summary) {
  const e = load(label) || { label };
  Object.assign(e, { status, ended: now(), summary: summary || null });
  save(e);
}

function launch(e, why) {
  fs.mkdirSync(path.dirname(e.log), { recursive: true });
  fs.appendFileSync(e.log, `\n=== ${now()} auto-resume ${e.resumes + 1} of ${e.label}: ${why} ===\n`);
  const fd = fs.openSync(e.log, 'a');
  const child = spawn(e.command[0], e.command.slice(1), { cwd: e.cwd, env: { ...process.env, ...e.env, RUNS_RESUME: '1' }, detached: true, stdio: ['ignore', fd, fd] });
  child.unref();
  fs.closeSync(fd);
  Object.assign(e, { pid: child.pid, boot: bootId(), resumes: e.resumes + 1, resumedAt: [...(e.resumedAt || []), now()] });
  save(e);
  return child.pid;
}

/** Start again every build cut by a container restart. One resume at a time (a lock), never a build twice. */
function resume({ force = null } = {}) {
  fs.mkdirSync(DIR, { recursive: true });
  const lock = path.join(DIR, '.resume.lock');
  try { if (Date.now() - fs.statSync(lock).mtimeMs > 120000) fs.rmSync(lock, { recursive: true, force: true }); } catch { /* no lock */ }
  try { fs.mkdirSync(lock); } catch { return ['another resume is running; nothing done']; }
  const lines = [];
  try {
    for (const e of all()) {
      if (e.status !== 'running') continue;
      if (alive(e)) { lines.push(`${e.label}: running (pid ${e.pid})`); continue; }
      const restarted = e.boot !== bootId();
      if (!restarted && force !== e.label) { lines.push(`${e.label}: its process ended in this boot without finishing (stopped on purpose, or crashed); not resumed. Start it again with: runs.js resume --force ${e.label}`); continue; }
      if (e.resumes >= MAX_RESUMES) { end(e.label, 'gave-up', `cut ${e.resumes + 1} times; not resumed again`); lines.push(`${e.label}: cut ${e.resumes + 1} times, given up`); continue; }
      const pid = launch(e, restarted ? 'the container restarted' : 'resumed by hand (--force)');
      lines.push(`${e.label}: RESUMED from its checkpoint (${restarted ? 'container restart' : 'forced'}, resume ${e.resumes}), pid ${pid}, log ${e.log}`);
    }
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }
  return lines;
}

function stop(label) {
  const e = load(label);
  if (!e) throw new Error(`no build ${label} in ${DIR}`);
  end(label, 'stopped', 'stopped on purpose');
  if (alive(e)) for (const p of [...descendants(e.pid), e.pid]) { try { process.kill(p, 'SIGTERM'); } catch { /* gone */ } }
  return `${label}: stopped; it will not be resumed`;
}

function list() {
  return all().map((e) => `${e.label}: ${e.status}${e.status === 'running' ? (alive(e) ? ` (pid ${e.pid})` : e.boot !== bootId() ? ' (cut by a container restart: resume will start it again)' : ' (process gone in this boot)') : ''}, resumes ${e.resumes || 0}, first started ${e.firstStarted}${e.summary ? `, ${e.summary}` : ''}`);
}

function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'start') { const i = rest.indexOf('--'); const head = i >= 0 ? rest.slice(0, i) : rest; const p = head.indexOf('--pid'); start(rest[0], i >= 0 ? rest.slice(i + 1) : [], p >= 0 ? head[p + 1] : null); return 0; }
  if (cmd === 'end') { end(rest[0], rest[1] || 'done', rest.slice(2).join(' ')); return 0; }
  if (cmd === 'resume') {
    const i = rest.indexOf('--force');
    const lines = resume({ force: i >= 0 ? rest[i + 1] : null });
    const quiet = rest.includes('--quiet');
    const acted = lines.filter((l) => /RESUMED|given up|not resumed/.test(l));
    if (!quiet || acted.length) console.log(lines.length ? (quiet ? `ECCode runner builds: ${acted.join('; ')}` : lines.join('\n')) : 'no build is registered as running');
    return 0;
  }
  if (cmd === 'stop') { console.log(stop(rest[0])); return 0; }
  if (cmd === 'list') { const l = list(); console.log(l.length ? l.join('\n') : 'no builds registered'); return 0; }
  console.error('usage: runs.js start <label> -- <command...> | end <label> <status> [summary] | resume [--force <label>] [--quiet] | stop <label> | list');
  return 1;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { resume, start, end, stop, list, bootId, KEPT_ENV };

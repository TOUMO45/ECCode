#!/usr/bin/env node
'use strict';
// Hidden check of the wb-express suite: runs Web-Bench's own Playwright tests
// for the given tasks against the app in the current directory, started the
// way Web-Bench starts it (libs/setup.sql into a fresh SQLite file, then
// `node index.js` with PORT and DB_HOST).
//
//   node .bench-hidden/check.js 5        task 5's tests
//   node .bench-hidden/check.js 1-4      tasks 1 to 4 (the regression check)
//
// Prints one "ok N - name" / "not ok N - name" line per test and node --test
// style "# tests / # pass / # fail" totals, and exits 0 only when every test
// of the selected tasks passed.

const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawnSync } = require('child_process');

const HIDDEN = __dirname;
const ROOT = process.cwd();

function tasksOf(arg) {
  const m = /^(\d+)(?:-(\d+))?$/.exec(String(arg || ''));
  if (!m) { console.error('usage: check.js <n> | <from>-<to>'); process.exit(64); }
  const from = Number(m[1]);
  const to = m[2] ? Number(m[2]) : from;
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

function toolchain() {
  const candidates = [
    process.env.WB_TOOLCHAIN,
    process.env.ECCODE_BENCH_TASK_DIR && path.join(process.env.ECCODE_BENCH_TASK_DIR, '..', '_toolchain', 'node_modules'),
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(path.join(p, '@playwright', 'test')));
  if (!found) { console.error(`wb-express toolchain not found (tried ${candidates.join(', ') || 'nothing'}); run npm install in the suite's _toolchain`); process.exit(2); }
  return found;
}

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

async function main() {
  const tasks = tasksOf(process.argv[2]);
  const tc = toolchain();
  // The specs and the setup script resolve their packages from .bench-hidden/node_modules.
  const link = path.join(HIDDEN, 'node_modules');
  // A link copied from another machine can point nowhere: existsSync is then false but the link is there.
  if (!fs.existsSync(link)) { try { fs.unlinkSync(link); } catch { /* no link */ } fs.symlinkSync(tc, link, 'dir'); }
  // The app's own dependencies, as a fresh checkout gets them.
  if (fs.existsSync(path.join(ROOT, 'package.json')) && !fs.existsSync(path.join(ROOT, 'node_modules'))) {
    const r = spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
    if (r.status !== 0) process.stderr.write(`npm install failed:\n${(r.stdout || '') + (r.stderr || '')}`.slice(-2000) + '\n');
  }
  const port = await freePort();
  const db = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wb-db-')), 'test.sqlite');
  const report = path.join(path.dirname(db), 'report.json');
  const specs = tasks.map((n) => `task-${n}.spec.js`).filter((f) => fs.existsSync(path.join(HIDDEN, 'test', f)));
  const r = spawnSync(process.execPath, [path.join(tc, '@playwright', 'test', 'cli.js'), 'test', '--config', path.join(HIDDEN, 'playwright.config.js'), ...specs.map((s) => `test/${s}`)], {
    cwd: HIDDEN,
    encoding: 'utf8',
    timeout: 1200000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, EVAL_PROJECT_ROOT: ROOT, EVAL_PROJECT_PORT: String(port), WB_DB: db, IS_EVAL_PRODUCTION: '1', PLAYWRIGHT_JSON_OUTPUT_NAME: report, CI: '' },
  });
  let results = [];
  try {
    const j = JSON.parse(fs.readFileSync(report, 'utf8'));
    const walk = (suite, file) => {
      for (const s of suite.suites || []) walk(s, s.file || file);
      for (const spec of suite.specs || []) {
        for (const t of spec.tests || []) {
          const last = (t.results || [])[t.results.length - 1] || {};
          results.push({ name: `${path.basename(spec.file || file || '', '.spec.js')}: ${spec.title}`, ok: t.status === 'expected' || last.status === 'passed', error: last.error ? String(last.error.message || '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').slice(0, 6).join(' | ') : '' });
        }
      }
    };
    for (const s of j.suites || []) walk(s, s.file);
    if (!results.length && j.errors && j.errors.length) process.stderr.write(`playwright: ${j.errors.map((e) => e.message).join('\n').slice(0, 2000)}\n`);
  } catch (e) {
    process.stderr.write(`no report (${e.message}); playwright output:\n${((r.stdout || '') + (r.stderr || '')).slice(-3000)}\n`);
  }
  results.forEach((t, i) => {
    console.log(`${t.ok ? 'ok' : 'not ok'} ${i + 1} - ${t.name}`);
    if (!t.ok && t.error) console.log(`  # ${t.error.slice(0, 400)}`);
  });
  const pass = results.filter((t) => t.ok).length;
  console.log(`# tests ${results.length}`);
  console.log(`# pass ${pass}`);
  console.log(`# fail ${results.length - pass}`);
  process.exit(results.length > 0 && pass === results.length ? 0 : 1);
}

main();

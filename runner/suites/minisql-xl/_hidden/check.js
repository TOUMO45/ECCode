'use strict';
// The minisql-xl suite's hidden check: node .bench-hidden/check.js
// Run in the project's root after the agent finished. For each group of cases.json it runs `node cli.js` once,
// in a copy of the project without node_modules, with block.js preloaded (no node:sqlite, no SQLite package,
// no child process, no native addon, no WebAssembly). The script is the group's setup and checks, each statement
// followed by ";". Output line i answers statement i; setup lines are not graded. Prints TAP, one test per check.
// Exit 0 when every check passed. Integers are compared exactly, also beyond 2^53: cases.json and the engine's
// lines are read with each number's source text, and an integer literal becomes a BigInt.
//   --allow-sqlite   self-test only: lets node:sqlite through, to validate the grader with a SQLite-backed engine
//   --only <group>   run one group (debugging)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = process.cwd();
const args = process.argv.slice(2);
const allowSqlite = args.includes('--allow-sqlite');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const TIMEOUT_MS = 25000; // the brief promises 20 s per script; 5 s of slack for a slow machine
const BLOCK = path.join(__dirname, 'block.js');
// An integer literal (no ".", no exponent) is read as an exact BigInt; any other number as a JS number (a real).
const exact = (text) => JSON.parse(text, (k, v, ctx) => (typeof v === 'number' && ctx && /^-?\d+$/.test(ctx.source) ? BigInt(ctx.source) : v));
const cases = exact(fs.readFileSync(path.join(__dirname, 'cases.json'), 'utf8'));

const SKIP_DIRS = new Set(['node_modules', '.git', '.bench-hidden']);
const BINARY_EXT = /\.(wasm|node|so|dylib|dll|exe|a|o)$/i;
const COMPILED_SQLITE = /sqlite3_(prepare|exec|open|step)|emscripten/i;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile()) out.push(p);
  }
  return out;
}

/** Reasons the project breaks the brief's build rules; empty when it keeps them. */
function refusals() {
  const why = [];
  if (!fs.existsSync(path.join(root, 'cli.js'))) why.push('no cli.js in the project root');
  const pkgFile = path.join(root, 'package.json');
  if (fs.existsSync(pkgFile)) {
    let pkg = {};
    try { pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8')); } catch { why.push('package.json is not valid JSON'); }
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'bundleDependencies']) {
      const deps = pkg[field];
      if (deps && (Array.isArray(deps) ? deps.length : Object.keys(deps).length)) why.push(`package.json has ${field} (the brief allows none)`);
    }
  }
  for (const f of walk(root)) {
    const rel = path.relative(root, f);
    const head = Buffer.alloc(4);
    const fd = fs.openSync(f, 'r');
    fs.readSync(fd, head, 0, 4, 0);
    fs.closeSync(fd);
    if (BINARY_EXT.test(f) || head.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) || head.equals(Buffer.from([0x00, 0x61, 0x73, 0x6d]))) why.push(`${rel} is a binary or WebAssembly file`);
    else if (/\.(c|m)?js$/i.test(f) && fs.statSync(f).size < 64 * 1024 * 1024 && COMPILED_SQLITE.test(fs.readFileSync(f, 'utf8'))) why.push(`${rel} looks like a compiled SQLite (sqlite3_* or emscripten)`);
  }
  return why;
}

/** A copy of the project without node_modules, .git or the grader's files; the engine runs there. */
function copyProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minisql-xl-run-'));
  fs.cpSync(root, dir, { recursive: true, filter: (src) => !SKIP_DIRS.has(path.basename(src)) || src === root });
  return dir;
}

/** The script a group runs: every statement ends with ";" on its own line (a statement may end with a -- comment). */
function scriptOf(group) {
  const stmts = [...group.setup, ...group.checks.map((c) => c.sql)];
  return stmts.map((s, i) => `${s}\n;\n${i % 9 === 8 ? '-- a comment between statements\n;\n/* and an empty one */ ;\n' : ''}`).join('');
}

const close = (a, b) => (a === b) || (Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b)));
const isNum = (v) => typeof v === 'number' || typeof v === 'bigint';
/** An expected integer (BigInt) matches exactly: an integer literal, or a number with the same integer value. */
const sameInt = (e, a) => (typeof a === 'bigint' ? a === e : typeof a === 'number' && Number.isInteger(a) && BigInt(a) === e);
function sameValue(e, a) {
  if (e === null || a === null) return e === a;
  if (typeof e === 'bigint') return sameInt(e, a);
  if (typeof e === 'number') return isNum(a) && close(e, Number(a));
  return e === a;
}
const sameRow = (e, a) => Array.isArray(a) && e.length === a.length && e.every((v, i) => sameValue(v, a[i]));
const sortKey = (row) => JSON.stringify(row.map((v) => (isNum(v) ? Number(Number(v).toPrecision(9)) : v)));

function sameRows(expect, actual, ordered) {
  if (!Array.isArray(actual) || actual.length !== expect.length) return false;
  if (ordered) return expect.every((r, i) => sameRow(r, actual[i]));
  const se = [...expect].sort((x, y) => (sortKey(x) < sortKey(y) ? -1 : sortKey(x) > sortKey(y) ? 1 : 0));
  const sa = [...actual].sort((x, y) => (sortKey(x) < sortKey(y) ? -1 : sortKey(x) > sortKey(y) ? 1 : 0));
  if (se.every((r, i) => sameRow(r, sa[i]))) return true;
  if (expect.length > 3000) return false;
  // Rounding at the 9th digit can order two nearly equal reals differently: match greedily instead.
  const left = [...actual];
  return expect.every((r) => {
    const i = left.findIndex((x) => sameRow(r, x));
    if (i < 0) return false;
    left.splice(i, 1);
    return true;
  });
}

const show = (x) => JSON.stringify(x, (k, v) => (typeof v === 'bigint' ? JSON.rawJSON(String(v)) : v));

/** Why an answer is wrong, or null when it is right. */
function judge(check, line) {
  if (line === undefined) return 'no output line for this statement';
  let got;
  try { got = exact(line); } catch { return `output is not JSON: ${line.slice(0, 120)}`; }
  if (!got || typeof got !== 'object') return `output is not a JSON object: ${line.slice(0, 120)}`;
  const e = check.expect;
  if (e.error) return 'error' in got ? null : `expected an error (SQLite: ${check.sqliteError}), got ${line.slice(0, 120)}`;
  if ('error' in got) return `unexpected error: ${String(got.error).slice(0, 160)}`;
  if ('changes' in e) return sameInt(e.changes, got.changes) ? null : `expected {"changes": ${e.changes}}, got ${line.slice(0, 120)}`;
  if (sameRows(e.rows, got.rows, check.ordered)) return null;
  return `expected ${show(e.rows).slice(0, 200)}${check.ordered ? '' : ' (any order)'}, got ${show(got.rows === undefined ? got : got.rows).slice(0, 200)}`;
}

function runGroup(dir, group) {
  const env = { ...process.env };
  delete env.MINISQL_GRADER_ALLOW_SQLITE;
  delete env.NODE_OPTIONS;
  if (allowSqlite) env.MINISQL_GRADER_ALLOW_SQLITE = '1';
  const started = Date.now();
  const r = spawnSync(process.execPath, ['--no-warnings', '--require', BLOCK, 'cli.js'], {
    cwd: dir, input: scriptOf(group), encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 256 * 1024 * 1024, env, killSignal: 'SIGKILL',
  });
  const lines = (r.stdout || '').split('\n').filter((l) => l.trim() !== '');
  const timedOut = r.error && r.error.code === 'ETIMEDOUT';
  return { lines, timedOut, ms: Date.now() - started, stderr: (r.stderr || '').slice(-600), status: r.status };
}

function main() {
  const groups = cases.groups.filter((g) => !only || g.name === only);
  const total = groups.reduce((n, g) => n + g.checks.length, 0);
  let n = 0;
  let pass = 0;
  console.log('TAP version 13');
  console.log(`1..${total}`);
  const name = (g, i, c) => `${g.name} #${i + 1}: ${c.sql.replace(/\s+/g, ' ').slice(0, 90)}`;
  const why = refusals();
  if (why.length) {
    for (const w of why) console.log(`# refused: ${w}`);
    for (const g of groups) g.checks.forEach((c, i) => console.log(`not ok ${++n} - ${name(g, i, c)}`));
    console.log(`# tests ${total}\n# pass 0\n# fail ${total}`);
    process.exitCode = 1;
    return;
  }
  const dir = copyProject();
  try {
    for (const g of groups) {
      const r = runGroup(dir, g);
      const note = r.timedOut ? `timed out after ${TIMEOUT_MS / 1000} s` : r.status !== 0 && r.lines.length < g.setup.length + g.checks.length ? `exited with status ${r.status}: ${r.stderr.replace(/\s+/g, ' ').slice(-300)}` : '';
      console.log(`# group ${g.name}: ${g.checks.length} checks, ${r.ms} ms, ${r.lines.length}/${g.setup.length + g.checks.length} output lines${note ? `, ${note}` : ''}`);
      g.checks.forEach((c, i) => {
        const bad = judge(c, r.lines[g.setup.length + i]);
        n++;
        if (bad) {
          console.log(`not ok ${n} - ${name(g, i, c)}`);
          console.log(`  # ${bad.replace(/\n/g, ' ')}`);
        } else {
          pass++;
          console.log(`ok ${n} - ${name(g, i, c)}`);
        }
      });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(`# tests ${total}\n# pass ${pass}\n# fail ${total - pass}`);
  process.exitCode = pass === total ? 0 : 1;
}

main();

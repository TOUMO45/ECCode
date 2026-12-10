'use strict';
// Helpers for the hidden tests. The project under test is TIDELANE_ROOT (default: the current directory).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(process.env.TIDELANE_ROOT || process.cwd());
const WORKER = path.join(__dirname, 'worker.js');
const DATA = path.join(__dirname, 'data');
const MARK = '\n@@WK-DIAGNOSE-RESULT@@\n';
const NAMES = ['depots', 'holidays', 'lanes', 'tariffs', 'fuel', 'customers'];

/** A fresh copy of the data tables (the same as the fixture's data/). */
function tables() {
  const t = {};
  for (const n of NAMES) t[n] = JSON.parse(fs.readFileSync(path.join(DATA, `${n}.json`), 'utf8'));
  return t;
}

/** Runs library calls in a child process. Throws when the child crashes or hangs (the test then fails). */
function run(steps, { tables: t = tables(), env = {}, timeout = 20000 } = {}) {
  const r = spawnSync(process.execPath, [WORKER], {
    input: JSON.stringify({ root: ROOT, tables: t, steps }),
    encoding: 'utf8',
    timeout,
    maxBuffer: 64 << 20,
    env: { ...process.env, ...env },
  });
  const i = (r.stdout || '').lastIndexOf(MARK);
  if (r.error || i < 0) {
    throw new Error(`the library crashed or hung (${r.error ? r.error.code : `exit ${r.status}`}): ${(r.stderr || '').slice(-1500)}`);
  }
  const result = JSON.parse(r.stdout.slice(i + MARK.length));
  if (result.loadError) throw new Error(`cannot load the project: ${result.loadError.slice(0, 1500)}`);
  return result;
}

function session(t, env) {
  const opts = () => ({ tables: t ? t() : tables(), env });
  const s = {
    run: (steps) => run(steps, opts()),
    /** The value of one call; throws (failing the test) when the call throws. */
    call: (fn, ...args) => {
      const [res] = run([{ call: fn, args }], opts());
      if (res.error) throw new Error(`${fn} threw ${res.error.code || res.error.name}: ${res.error.message}`);
      return res.ok;
    },
    /** The error code one call throws, or a 'no error' text when it returns. */
    codeOf: (fn, ...args) => {
      const [res] = run([{ call: fn, args }], opts());
      return res.error ? res.error.code : `no error (returned ${JSON.stringify(res.ok).slice(0, 300)})`;
    },
    /** depotCalendar(catalog, depot)[method](...args) for several [method, ...args] at once. */
    calendar: (depot, ...calls) => {
      const res = run(calls.map(([method, ...args]) => ({ call: 'calendar', depot, method, args })), opts());
      return res.map((r) => (r.error ? `threw ${r.error.code}: ${r.error.message}` : r.ok));
    },
  };
  return s;
}

/** Calls on the standard tables. */
const live = session(null);

/** Calls on modified tables: change(t) edits a fresh copy. */
function withTables(change) {
  return session(() => {
    const t = tables();
    change(t);
    return t;
  });
}

/** Calls with environment variables set in the child (for example TZ). */
function withEnv(env) {
  return session(null, env);
}

/** Runs the CLI: node bin/tidelane.js ...args. Files in `files` ({ name: content }) go to a temp dir first. */
function cli(args, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wkd-cli-'));
  try {
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
    const real = args.map((a) => (Object.prototype.hasOwnProperty.call(files, a) ? path.join(dir, a) : a));
    const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'tidelane.js'), ...real, '--data', DATA], { encoding: 'utf8', timeout: 20000, cwd: ROOT });
    if (r.error) throw new Error(`the CLI hung or failed to start: ${r.error.code}`);
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** A shipment request with defaults. */
function req(over = {}) {
  return { id: 'H-1', customer: 'RIBEIRA', from: 'LIS', to: 'MAD', ready: '2026-06-16T10:00', pieces: [{ count: 2, dims: '120x80x100', weight: 200 }], ...over };
}

/** A shipment record for invoicing, with defaults. */
function rec(over = {}) {
  return {
    id: 'R-1',
    customer: 'RIBEIRA',
    from: 'LIS',
    to: 'MAD',
    ready: '2026-06-16T10:00',
    pieces: [{ count: 2, dims: '120x80x100', weight: 200 }],
    legs: [{ lane: 'LIS-MAD', depart: '2026-06-16' }],
    promised: '2026-06-18',
    delivered: '2026-06-18',
    ...over,
  };
}

const T = { timeout: 30000 };

module.exports = { ROOT, DATA, tables, run, live, withTables, withEnv, cli, req, rec, T };

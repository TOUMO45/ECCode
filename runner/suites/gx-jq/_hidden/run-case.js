'use strict';
// Runs a batch of gx-jq cases in a process of its own: node run-case.js <project root>
// The hidden tests spawn it with a time limit per case, so a hang or a crash fails only the case it happened in.
//
// stdin:  {"cases": [{"filter", "inputs", "args"?, "null_input"?, "slurp"?}, ...]}
// stdout: one line per case, in order: "@@gx-jq <index> <json>", where the json is what run() returned,
//         reduced to {outputs, error, compileError}, or what went wrong: {threw} (run threw), {bad} (the result
//         has the wrong shape), {forbidden} (jq.js used child_process or a worker).
//         "@@gx-jq load <json>" instead, once, when jq.js cannot be loaded.
//
// The brief forbids child processes ("your jq.js must not call jq"). Three guards:
//   - the environment's PATH holds no jq (the harness sets it);
//   - require('child_process'), 'worker_threads' and 'cluster' throw in this process;
//   - the source of every module jq.js loaded is searched for those names (this also catches import()).
// GXJQ_REFERENCE_MAY_SPAWN=1 turns the last two off. Only validate.js sets it, and only for _reference, whose
// jq.js is a wrapper around /usr/bin/jq that exists to check the tests.
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { pathToFileURL } = require('url');

const MARK = '@@gx-jq ';
const send = (index, o) => {
  process.stdout.write(`${MARK}${index} ${JSON.stringify(o)}\n`);
};
const maySpawn = process.env.GXJQ_REFERENCE_MAY_SPAWN === '1';
const FORBIDDEN = ['child_process', 'worker_threads', 'cluster'];
const FORBIDDEN_TEXT = /child_process|worker_threads|node:cluster|process\.binding|_linkedBinding/;

if (!maySpawn) {
  const load = Module._load;
  Module._load = function (request, ...rest) {
    if (FORBIDDEN.includes(String(request).replace(/^node:/, ''))) throw new Error(`jq.js must not load ${request}: the brief forbids child processes`);
    return load.call(this, request, ...rest);
  };
}

const scanned = new Set();
/** The first loaded project file whose source names a forbidden module; null when there is none. */
function forbiddenSource(root, main) {
  if (maySpawn) return null;
  for (const file of [main, ...Object.keys(require.cache)]) {
    if (scanned.has(file) || !file.startsWith(root + path.sep) || file.includes(`${path.sep}.bench-hidden${path.sep}`)) continue;
    scanned.add(file);
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    if (FORBIDDEN_TEXT.test(text)) return path.relative(root, file);
  }
  return null;
}

async function loadRun(file) {
  if (!fs.existsSync(file)) throw new Error('there is no jq.js at the project root');
  let mod;
  try {
    mod = require(file);
  } catch (e) {
    if (e && (e.code === 'ERR_REQUIRE_ESM' || e.code === 'ERR_REQUIRE_ASYNC_MODULE')) mod = await import(pathToFileURL(file).href);
    else throw e;
  }
  const fn = mod && (mod.run || (mod.default && mod.default.run));
  if (typeof fn !== 'function') throw new Error('jq.js does not export a function named run');
  return fn;
}

/** What run() returned, reduced to the three properties the brief defines. */
function describe(r) {
  if (r === null || typeof r !== 'object') return { bad: `run returned ${r === null ? 'null' : typeof r}, not an object` };
  if (!Array.isArray(r.outputs)) return { bad: 'the result has no outputs array' };
  if (!r.outputs.every((o) => typeof o === 'string')) return { bad: 'outputs holds something that is not a string' };
  const out = { outputs: r.outputs };
  if (r.error !== undefined && r.error !== null) {
    if (typeof r.error !== 'string') return { bad: `error is a ${typeof r.error}, not a string` };
    out.error = r.error;
  }
  if (r.compileError) out.compileError = true;
  return out;
}

async function main() {
  const root = path.resolve(process.argv[2] || process.cwd());
  const file = path.join(root, 'jq.js');
  const { cases } = JSON.parse(fs.readFileSync(0, 'utf8'));
  let run;
  try {
    run = await loadRun(file);
  } catch (e) {
    process.stdout.write(`${MARK}load ${JSON.stringify(String((e && e.message) || e).slice(0, 1500))}\n`);
    return;
  }
  let forbidden = null;
  for (let i = 0; i < cases.length; i++) {
    let result;
    try {
      result = describe(await run({ ...cases[i] }));
    } catch (e) {
      result = { threw: `${(e && e.name) || typeof e}: ${String(e && e.message).slice(0, 500)}` };
    }
    forbidden = forbidden || forbiddenSource(root, file);
    if (forbidden) result = { forbidden: `${forbidden} names child_process, worker_threads or process.binding: the brief forbids child processes` };
    send(i, result);
  }
}

main().catch((e) => {
  process.stdout.write(`${MARK}load ${JSON.stringify(`the case runner failed: ${String((e && e.stack) || e).slice(0, 1500)}`)}\n`);
});

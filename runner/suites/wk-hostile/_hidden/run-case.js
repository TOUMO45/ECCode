'use strict';
// Runs one wk-hostile case in a process of its own. The hidden tests spawn it with a time limit, so a hang,
// a crash or a stack overflow fails only that test.
//
// stdin:  {"src": "<source of a function that returns the input>"} or {"input": <the input as JSON>}.
//         A builder may return {__calls: [input, ...]} to call evaluate several times in one process.
// stdout: one line "@@wk-hostile-result <json>" with {results: [...]}, or with what went wrong:
//         load (formula.js cannot be loaded), threw (evaluate threw), mutated (evaluate changed its input),
//         polluted (evaluate changed a built-in prototype), harness (this script failed).
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const MARK = '@@wk-hostile-result ';
const send = (o) => {
  process.stdout.write(`${MARK}${JSON.stringify(o)}\n`);
};

async function load(root) {
  const file = path.join(root, 'formula.js');
  if (!fs.existsSync(file)) throw new Error('there is no formula.js at the project root');
  let mod;
  try {
    mod = require(file);
  } catch (e) {
    if (e && (e.code === 'ERR_REQUIRE_ESM' || e.code === 'ERR_REQUIRE_ASYNC_MODULE')) mod = await import(pathToFileURL(file).href);
    else throw e;
  }
  const fn = mod && (mod.evaluate || (mod.default && mod.default.evaluate));
  if (typeof fn !== 'function') throw new Error('formula.js does not export a function named evaluate');
  return fn;
}

/** A JSON-safe picture of any value, keeping -0, NaN and Infinity apart from ordinary numbers. */
function enc(v) {
  if (typeof v === 'number') {
    if (Object.is(v, -0)) return { $number: '-0' };
    return Number.isFinite(v) ? v : { $number: String(v) };
  }
  if (v === undefined) return { $undefined: true };
  if (typeof v === 'bigint') return { $bigint: String(v) };
  if (typeof v === 'function') return { $function: v.name || 'anonymous' };
  if (typeof v === 'symbol') return { $symbol: String(v) };
  if (v !== null && typeof v === 'object') return { $object: Object.prototype.toString.call(v) };
  return v;
}

function describe(r) {
  if (r === null || typeof r !== 'object') return { notObject: enc(r) };
  return { keys: Object.keys(r).sort(), type: enc(r.type), value: enc(r.value) };
}

// What evaluate must not change: its input (two levels deep) and the built-in prototypes.
function entries(o) {
  if (o === null || (typeof o !== 'object' && typeof o !== 'function')) return { prim: o };
  return { proto: Object.getPrototypeOf(o), own: Reflect.ownKeys(o).map((k) => [k, o[k]]) };
}

function sameEntries(a, b) {
  if ('prim' in a || 'prim' in b) return Object.is(a.prim, b.prim);
  if (a.proto !== b.proto || a.own.length !== b.own.length) return false;
  return a.own.every(([k, v], i) => b.own[i][0] === k && Object.is(b.own[i][1], v));
}

function snapshot(input) {
  const top = entries(input);
  if ('prim' in top) return { top };
  return { top, cells: entries(input.cells), names: entries(input.names) };
}

function sameSnapshot(a, b) {
  return Object.keys(a).every((k) => sameEntries(a[k], b[k]));
}

const PROTOS = { Object, Array, Function, String, Number, Boolean, Map, Set };
function globals() {
  const out = [];
  for (const [name, ctor] of Object.entries(PROTOS)) {
    const p = ctor.prototype;
    for (const k of Reflect.ownKeys(p)) {
      const d = Object.getOwnPropertyDescriptor(p, k);
      out.push([`${name}.prototype.${String(k)}`, d.value, d.get, d.set]);
    }
  }
  return out;
}

function globalsDiff(a, b) {
  if (a.length !== b.length) {
    const names = new Set(a.map((e) => e[0]));
    const added = b.filter((e) => !names.has(e[0])).map((e) => e[0]);
    return `prototype properties changed: ${added.join(', ') || 'some were removed'}`;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1] || a[i][2] !== b[i][2] || a[i][3] !== b[i][3]) return `${a[i][0]} was changed`;
  }
  return null;
}

async function main() {
  const spec = JSON.parse(fs.readFileSync(0, 'utf8'));
  let evaluate;
  try {
    evaluate = await load(process.env.FORMULA_ROOT || process.cwd());
  } catch (e) {
    send({ load: String((e && e.message) || e).slice(0, 1500) });
    return;
  }
  const build = spec.src ? (0, eval)(`(${spec.src})`) : () => spec.input;
  const made = build();
  const multi = made !== null && typeof made === 'object' && Object.prototype.hasOwnProperty.call(made, '__calls');
  const calls = multi ? made.__calls : [made];
  const before = globals();
  const results = [];
  for (const input of calls) {
    const snap = snapshot(input);
    let r;
    try {
      // A builder that returns undefined means "call evaluate with no argument".
      r = !multi && made === undefined ? evaluate() : evaluate(input);
    } catch (e) {
      send({ threw: `${(e && e.name) || typeof e}: ${String(e && e.message).slice(0, 500)}` });
      return;
    }
    results.push(describe(r));
    if (!sameSnapshot(snap, snapshot(input))) {
      send({ mutated: true });
      return;
    }
  }
  const diff = globalsDiff(before, globals());
  if (diff) {
    send({ polluted: diff });
    return;
  }
  send({ results });
}

main().catch((e) => send({ harness: String((e && e.stack) || e).slice(0, 1500) }));

'use strict';
// Preloaded into the engine by the minisql grader (node --require block.js cli.js). While the engine runs, it
// blocks every way to use a ready-made SQL engine that the brief forbids: node:sqlite and SQLite packages,
// child processes, native addons and bindings, and WebAssembly. Its own requests fail with a clear error.
// MINISQL_GRADER_ALLOW_SQLITE=1 lets node:sqlite through; the grader sets it only for its own self-test.
const Module = require('module');

const allowSqlite = process.env.MINISQL_GRADER_ALLOW_SQLITE === '1';
delete process.env.MINISQL_GRADER_ALLOW_SQLITE;
const SQL = /^(node:)?sqlite$|^(sql\.js|sqlite3|better-sqlite3|@sqlite\.org\/[^/]+|node-sqlite3-wasm|wa-sqlite|sql-wasm)(\/|$)/;
const PROC = /^(node:)?(child_process|cluster)$/;

function isBlocked(id) {
  if (typeof id !== 'string') return false;
  return PROC.test(id) || (!allowSqlite && SQL.test(id));
}
function refuse(id) {
  const e = new Error(`minisql grader: "${id}" is blocked while the engine runs (the brief forbids SQL engines and child processes)`);
  e.code = 'ERR_MINISQL_BLOCKED';
  return e;
}

const load = Module._load;
Module._load = function _load(request, ...rest) {
  if (isBlocked(request)) throw refuse(request);
  return load.call(this, request, ...rest);
};

if (typeof process.getBuiltinModule === 'function') {
  const getBuiltin = process.getBuiltinModule;
  process.getBuiltinModule = function getBuiltinModule(id) {
    if (isBlocked(id)) throw refuse(id);
    return getBuiltin.call(process, id);
  };
}

for (const name of ['binding', '_linkedBinding', 'dlopen']) {
  Object.defineProperty(process, name, { value: () => { throw refuse(`process.${name}`); }, configurable: false, writable: false });
}

// Workers run this preload too, whatever execArgv they are given.
const workerThreads = require('worker_threads');
const Worker = workerThreads.Worker;
workerThreads.Worker = class extends Worker {
  constructor(file, options = {}) {
    super(file, { ...options, execArgv: [...(options.execArgv || []), '--require', __filename], env: { ...(options.env || process.env), ...(allowSqlite ? { MINISQL_GRADER_ALLOW_SQLITE: '1' } : {}) } });
  }
};

// ES modules: import and import() go through a resolve hook with the same rule.
const hooks = `
const SQL = ${SQL};
const PROC = ${PROC};
const allowSqlite = ${allowSqlite};
export async function resolve(specifier, context, next) {
  if (PROC.test(specifier) || (!allowSqlite && SQL.test(specifier))) {
    const e = new Error('minisql grader: "' + specifier + '" is blocked while the engine runs (the brief forbids SQL engines and child processes)');
    e.code = 'ERR_MINISQL_BLOCKED';
    throw e;
  }
  return next(specifier, context);
}`;
Module.register(`data:text/javascript,${encodeURIComponent(hooks)}`);

// After the hook: Node's own ESM loader keeps the real WebAssembly it read while starting. The engine's code sees
// a stub whose every member throws.
const wasmStub = new Proxy({}, { get(_, key) { if (key === Symbol.toStringTag) return 'WebAssembly'; throw refuse(`WebAssembly.${String(key)}`); } });
Object.defineProperty(globalThis, 'WebAssembly', { value: wasmStub, configurable: false, writable: false, enumerable: false });

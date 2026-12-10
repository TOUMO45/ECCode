'use strict';
// scenario(name, [options], fn): one hidden test. In the test runner's process it declares a node:test test
// that runs fn in a fresh worker thread (a fresh copy of the project's modules) with a time limit. A scenario
// that hangs, loops forever or runs out of memory fails only its own test. Once a scenario of a file has hung,
// the later ones of that file get at most HUNG_LIMIT_MS (a normal scenario takes well under a second), so that
// code that hangs everywhere still finishes the check in a few minutes.
const { isMainThread, Worker } = require('node:worker_threads');
const path = require('node:path');

const registry = new Map();
const HUNG_LIMIT_MS = 3000;
let hung = false;

function runInWorker(file, name, timeoutMs) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'worker-entry.js'), {
      workerData: { file, name },
      resourceLimits: { maxOldGenerationSizeMb: 512 },
      env: process.env,
    });
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.terminate().catch(() => {});
      if (err) reject(err);
      else resolve();
    };
    const timer = setTimeout(() => {
      hung = true;
      finish(new Error(`timed out after ${timeoutMs} ms (the scenario hung or looped)`));
    }, timeoutMs);
    worker.on('message', (m) => {
      if (m && m.ok) finish();
      else finish(new Error((m && m.error) || 'the scenario failed'));
    });
    worker.on('error', (err) => finish(new Error(`the scenario crashed: ${(err && err.stack) || err}`)));
    worker.on('exit', (code) => finish(new Error(`the scenario's worker exited (${code}) before it finished`)));
  });
}

/** Binds scenario() to a test file (its __filename). */
module.exports = function harness(file) {
  return function scenario(name, options, fn) {
    if (typeof options === 'function') {
      fn = options;
      options = {};
    }
    const timeoutMs = options.timeout || 5000;
    if (isMainThread) {
      const { test } = require('node:test');
      test(name, { timeout: timeoutMs + 5000 }, () => runInWorker(file, name, hung ? Math.min(timeoutMs, HUNG_LIMIT_MS) : timeoutMs));
    } else {
      registry.set(name, fn);
    }
  };
};
module.exports.registry = registry;

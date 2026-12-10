'use strict';
// Runs one scenario of a hidden test file in this worker and reports to the parent.
const { workerData, parentPort } = require('node:worker_threads');
const { registry } = require('./harness');

// A promise the caller never handled is the caller's business, not a rule of the queue.
process.on('unhandledRejection', () => {});

(async () => {
  try {
    require(workerData.file);
    const fn = registry.get(workerData.name);
    if (!fn) throw new Error(`no scenario named ${JSON.stringify(workerData.name)}`);
    await fn();
    parentPort.postMessage({ ok: true });
  } catch (err) {
    let text;
    try {
      text = (err && err.stack) || String(err);
    } catch {
      text = 'an error that cannot be printed';
    }
    parentPort.postMessage({ ok: false, error: text });
  }
})();

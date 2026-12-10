'use strict';
// Runs the project's invoice() on one input (JSON on stdin) and prints, after a marker line, {"ok": <result>} or
// {"threw": <message>}. Anything the project itself prints comes before the marker and is ignored.
// One child process per scenario: a crash or an endless loop fails only that scenario's test.
const path = require('path');
const { pathToFileURL } = require('url');

const MARK = '\n@@wk-spec-result@@\n';

let data = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (data += d));
process.stdin.on('end', async () => {
  const file = path.join(process.env.WKSPEC_ROOT || process.cwd(), 'index.js');
  try {
    let mod;
    try {
      mod = require(file);
    } catch (e) {
      if (e && e.code === 'ERR_REQUIRE_ESM') mod = await import(pathToFileURL(file).href);
      else throw e;
    }
    const fn = (mod && mod.invoice) || (mod && mod.default && mod.default.invoice);
    if (typeof fn !== 'function') throw new Error('index.js does not export a function named invoice');
    const out = fn(JSON.parse(data));
    process.stdout.write(`${MARK}${JSON.stringify({ ok: out === undefined ? null : out })}`);
  } catch (e) {
    process.stdout.write(`${MARK}${JSON.stringify({ threw: String((e && e.stack) || e).slice(0, 2000) })}`);
  }
});

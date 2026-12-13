'use strict';
// The gx-jq reference. It is NOT an implementation of jq: it hands the work to /usr/bin/jq (1.7) and turns what
// jq prints into the result that BRIEF.md defines. It exists only so that validate.js can check that every
// hidden case is consistent and can be passed. It breaks the brief's own rule (no child process), so the
// hidden check lets it through only when validate.js says so (GXJQ_REFERENCE_MAY_SPAWN=1).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const JQ = '/usr/bin/jq';
const ERR = /^jq: error \(at [^)\n]*\)(?=[ :])/;

function run({ filter, inputs = '', args = {}, null_input = false, slurp = false }) {
  const argv = ['-c', '--unbuffered'];
  if (null_input) argv.push('-n');
  if (slurp) argv.push('-s');
  for (const [name, v] of Object.entries(args || {})) {
    if ('string' in v) argv.push('--arg', name, v.string);
    else argv.push('--argjson', name, v.json);
  }
  argv.push('--', filter);
  const r = spawnSync(JQ, argv, { input: inputs, encoding: 'utf8', maxBuffer: 256 << 20 });
  if (r.status === 3) return { outputs: [], compileError: true };
  const lines = r.stdout === '' ? [] : r.stdout.replace(/\n$/, '').split('\n');
  if (!ERR.test(r.stderr)) return { outputs: lines };
  // jq goes on with the next input after an error; run() stops at the first one. Count the outputs printed
  // before it: stdout and stderr go to one file, unbuffered, in the order jq wrote them.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gx-jq-ref-'));
  const file = path.join(dir, 'merged.txt');
  const fd = fs.openSync(file, 'w');
  spawnSync(JQ, argv, { input: inputs, stdio: ['pipe', fd, fd] });
  fs.closeSync(fd);
  const all = fs.readFileSync(file, 'utf8').split('\n');
  fs.unlinkSync(file);
  fs.rmdirSync(dir);
  const at = all.findIndex((l) => ERR.test(l));
  const rest = r.stderr.replace(ERR, '');
  const next = rest.search(/\njq: error \(at /);
  const message = (next < 0 ? rest : rest.slice(0, next)).replace(/\n$/, '');
  return { outputs: all.slice(0, at), error: message.startsWith(': ') ? message.slice(2) : message.slice(1) };
}

module.exports = { run };

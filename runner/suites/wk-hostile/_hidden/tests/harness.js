'use strict';
// Shared by the wk-hostile test files. check(name, input, expected) defines one test: it evaluates the input
// with the project's formula.js in a child process of its own (../run-case.js), with a time limit, so a
// hang, a crash or a stack overflow fails only that test. The input is a plain JSON object, or a
// self-contained function that builds it inside the child (for big or non-JSON inputs).
const path = require('path');
const { isDeepStrictEqual } = require('util');
const { spawnSync } = require('child_process');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const ROOT = process.env.FORMULA_ROOT || process.cwd();
const RUNNER = path.join(__dirname, '..', 'run-case.js');
const TIMEOUT_MS = 6000;
const MARK = '@@wk-hostile-result ';

function runCase(input) {
  const payload = typeof input === 'function' ? { src: input.toString() } : { input };
  const env = { ...process.env, FORMULA_ROOT: ROOT };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS; // Node's default settings, as SPEC.md says
  const r = spawnSync(process.execPath, ['--max-old-space-size=1024', RUNNER], {
    cwd: ROOT,
    env,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    killSignal: 'SIGKILL',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.error && r.error.code === 'ETIMEDOUT') throw new Error(`evaluate did not return within ${TIMEOUT_MS / 1000} s`);
  if (r.error) throw r.error;
  const line = String(r.stdout || '')
    .split('\n')
    .reverse()
    .find((l) => l.startsWith(MARK));
  if (!line) {
    const how = r.signal ? `killed by ${r.signal}` : `exit code ${r.status}`;
    throw new Error(`the process running evaluate died (${how}) before it gave a result:\n${String(r.stderr || '').slice(-1500)}`);
  }
  const out = JSON.parse(line.slice(MARK.length));
  if (out.load) throw new Error(`cannot load formula.js: ${out.load}`);
  if (out.threw) throw new Error(`evaluate threw instead of returning an error result: ${out.threw}`);
  if (out.mutated) throw new Error('evaluate changed its input');
  if (out.polluted) throw new Error(`evaluate changed a built-in prototype: ${out.polluted}`);
  if (out.harness) throw new Error(`the case runner failed: ${out.harness}`);
  return out.results;
}

function show(v) {
  const s = JSON.stringify(v);
  return s.length > 300 ? `${s.slice(0, 300)}... (${s.length} characters)` : s;
}

function problemWith(got, want) {
  if ('notObject' in got) return `the result is not an object: ${show(got.notObject)}`;
  if (got.keys.join(',') !== 'type,value') return `the result's properties are [${got.keys.join(', ')}], not exactly type and value`;
  const seen = { type: got.type, value: got.value };
  return isDeepStrictEqual(seen, want) ? null : `expected ${show(want)}, got ${show(seen)}`;
}

function check(name, input, expected) {
  test(name, () => {
    const results = runCase(input);
    const wants = Array.isArray(expected) ? expected : [expected];
    assert.equal(results.length, wants.length, 'number of results');
    results.forEach((got, i) => {
      const problem = problemWith(got, wants[i]);
      if (problem) assert.fail(wants.length > 1 ? `call ${i + 1}: ${problem}` : problem);
    });
  });
}

const num = (value) => ({ type: 'number', value });
const text = (value) => ({ type: 'text', value });
const bool = (value) => ({ type: 'boolean', value });
const err = (value) => ({ type: 'error', value });

module.exports = { check, num, text, bool, err };

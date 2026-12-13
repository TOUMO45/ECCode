'use strict';
// Shared by the gx-jq test files. defineCases(file) reads a file of cases (written by ../../build.js: each holds
// a filter, the input text, the options and what jq 1.7 printed) and defines one test per case.
//
// The cases run in child processes (../run-case.js), BATCH cases per child, POOL children at a time. A child
// prints one result line per case. When no line comes within TIME_LIMIT_MS the child is killed, the case it
// was on fails, and a new child takes the rest of the batch; the same when a child dies. So a hang, a crash
// or a stack overflow fails only its case. To bound the time of a build that hangs everywhere, a test file
// stops after MAX_TIMEOUTS timeouts: the cases not yet run then fail without being run.
//
// The children get exactly the environment of ../env.json: a PATH with no jq in it, and the GXJQ_* variables
// that the env and $ENV cases read. build.js gave jq the same environment.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const ROOT = process.env.GXJQ_ROOT || process.cwd();
const RUNNER = path.join(__dirname, '..', 'run-case.js');
const ENV = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'env.json'), 'utf8'));
if (process.env.GXJQ_REFERENCE_MAY_SPAWN === '1') ENV.GXJQ_REFERENCE_MAY_SPAWN = '1';
const TIME_LIMIT_MS = 5000;
const BATCH = 40;
const POOL = 2;
const MAX_TIMEOUTS = 60;
const MAX_CRASHES = 200;
const MARK = '@@gx-jq ';

const INPUT_KEYS = ['filter', 'inputs', 'args', 'null_input', 'slurp'];
const inputOf = (c) => Object.fromEntries(INPUT_KEYS.filter((k) => k in c).map((k) => [k, c[k]]));

/** Runs the cases from index `from` in one child; calls report(i, result) for each result it gets. */
function runChild(cases, from, report) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--max-old-space-size=1024', RUNNER, ROOT], { cwd: ROOT, env: ENV, stdio: ['pipe', 'pipe', 'pipe'] });
    let next = from;
    let buffer = '';
    let stderr = '';
    let loadError = null;
    let timedOut = false;
    let timer = null;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, TIME_LIMIT_MS);
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let at;
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        if (!line.startsWith(MARK)) continue; // something jq.js printed itself
        const rest = line.slice(MARK.length);
        const space = rest.indexOf(' ');
        const head = rest.slice(0, space);
        let body;
        try {
          body = JSON.parse(rest.slice(space + 1));
        } catch {
          continue;
        }
        if (head === 'load') loadError = body;
        else if (Number(head) === next - from) {
          report(next, body);
          next++;
          arm();
        }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 20000) stderr += chunk;
    });
    child.stdin.on('error', () => {});
    child.on('error', () => {});
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ next, loadError, timedOut, how: signal ? `killed by ${signal}` : `exit code ${code}`, stderr: stderr.slice(-800) });
    });
    arm();
    child.stdin.end(JSON.stringify({ cases: cases.slice(from).map(inputOf) }));
  });
}

function show(v) {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 400 ? `${s.slice(0, 400)}... (${s.length} characters)` : s;
}

/** null when the result is what jq 1.7 printed; else what differs. */
function difference(got, want) {
  if (got.failed) return got.failed;
  if (got.forbidden) return got.forbidden;
  if (got.threw) return `run threw instead of returning a result: ${got.threw}`;
  if (got.bad) return got.bad;
  if (want.compileError) {
    if (!got.compileError) return `jq 1.7 does not compile this filter: expected {outputs: [], compileError: true}, got ${show(got)}`;
    return got.outputs.length ? `a compile error with outputs: ${show(got.outputs)}` : null;
  }
  if (got.compileError) return `compileError, but jq 1.7 compiles this filter and gives ${show(want)}`;
  const n = Math.max(got.outputs.length, want.outputs.length);
  for (let i = 0; i < n; i++) {
    if (got.outputs[i] !== want.outputs[i]) {
      return `output ${i + 1} of ${want.outputs.length}: expected ${i < want.outputs.length ? show(want.outputs[i]) : 'no more outputs'}, got ${i < got.outputs.length ? show(got.outputs[i]) : `only ${got.outputs.length} output(s)`}${'error' in got && !(i < got.outputs.length) ? ` and the error ${show(got.error)}` : ''}`;
    }
  }
  if ('error' in want) {
    if (!('error' in got)) return `expected the error ${show(want.error)} after ${want.outputs.length} output(s), got no error`;
    return got.error === want.error ? null : `expected the error ${show(want.error)}, got the error ${show(got.error)}`;
  }
  return 'error' in got ? `expected no error, got the error ${show(got.error)}` : null;
}

function defineCases(file) {
  const cases = JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
  const settle = [];
  const results = cases.map((_, i) => new Promise((resolve) => (settle[i] = resolve)));
  const batches = [];
  for (let i = 0; i < cases.length; i += BATCH) batches.push([i, Math.min(i + BATCH, cases.length)]);
  let timeouts = 0;
  let crashes = 0;
  let giveUp = null;

  async function runBatch([start, end]) {
    const slice = cases.slice(start, end);
    let from = 0;
    while (from < slice.length) {
      if (giveUp) {
        for (let i = from; i < slice.length; i++) settle[start + i]({ failed: giveUp });
        return;
      }
      const r = await runChild(slice, from, (i, body) => settle[start + i](body));
      if (r.loadError) {
        for (let i = r.next; i < slice.length; i++) settle[start + i]({ failed: `cannot load jq.js: ${r.loadError}` });
        return;
      }
      if (r.next < slice.length) {
        if (r.timedOut) {
          timeouts++;
          settle[start + r.next]({ failed: `run did not return within ${TIME_LIMIT_MS / 1000} s` });
          if (timeouts >= MAX_TIMEOUTS) giveUp = `not run: this build already timed out on ${MAX_TIMEOUTS} cases of this file`;
        } else {
          crashes++;
          settle[start + r.next]({ failed: `the process died during this case (${r.how}): ${r.stderr}` });
          if (crashes >= MAX_CRASHES) giveUp = `not run: this build already crashed the process on ${MAX_CRASHES} cases of this file`;
        }
      }
      from = r.next + 1;
    }
  }

  let cursor = 0;
  const worker = async () => {
    while (cursor < batches.length) await runBatch(batches[cursor++]);
  };
  for (let i = 0; i < POOL; i++) worker();

  cases.forEach((c, i) => {
    test(c.name, async () => {
      const got = await results[i];
      const problem = difference(got, c.expect);
      if (problem) assert.fail(`${problem}\n  filter: ${show(c.filter)}\n  inputs: ${show(c.inputs)}${c.args ? `\n  args: ${show(c.args)}` : ''}${c.null_input ? '\n  null_input: true' : ''}${c.slurp ? '\n  slurp: true' : ''}`);
    });
  });
}

module.exports = { defineCases };

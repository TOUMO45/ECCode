'use strict';
/**
 * One worker of `eccode ref run` (lib/refrun.js). It loads the project's adapter and, for each case the
 * parent sends, asks the reference, runs the product, and compares. The parent kills the worker when the
 * reference does not answer in time, so a reference that never returns cannot stop the run.
 *
 * argv: <adapter file> <root> <timeout ms> <chars kept of each answer>   (or: --check <adapter file>)
 * in:  {id, input}
 * out: {id, stage: 'product'} once the reference has answered, then
 *      {id, done: true, match, want, got} | {id, done: true, refError} (the reference threw)
 */
const path = require('path');
const { spawn } = require('child_process');

function show(v, max) {
  let s;
  if (typeof v === 'string') s = v;
  else {
    try { s = JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? x.toString() : x)); } catch (e) { s = String(v); }
    if (s === undefined) s = String(v);
  }
  return s.length > max ? `${s.slice(0, max)}...` : s;
}

/** What is wrong with an adapter's exports, as a list of lines (empty: it is usable). */
function adapterProblems(a) {
  const out = [];
  if (!a || typeof a !== 'object') return ['adapter.js must export an object: module.exports = { product, reference, match }'];
  if (!Array.isArray(a.product) || !a.product.length || a.product.some((x) => typeof x !== 'string' || !x)) out.push('"product" must be the command that runs the product, as a list: ["node", "cli.js"]');
  if (typeof a.reference !== 'function') out.push('"reference" must be a function: reference(input) returns what the reference answers');
  if ('match' in a && typeof a.match !== 'function') out.push('"match" must be a function: match(want, got, input) returns true or false');
  if ('timeoutMs' in a && !(Number.isFinite(a.timeoutMs) && a.timeoutMs >= 100)) out.push('"timeoutMs" must be a number of milliseconds (100 or more)');
  return out;
}

function runProduct(cmd, root, input, timeoutMs) {
  return new Promise((resolve) => {
    let child;
    try { child = spawn(cmd[0], cmd.slice(1), { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return resolve({ failed: `the product did not start: ${e.message}` }); }
    let stdout = '';
    let stderr = '';
    let done = false;
    const CAP = 8 * 1024 * 1024;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { /* gone */ } finish({ failed: `the product did not finish in ${Math.round(timeoutMs / 100) / 10} s` }); }, timeoutMs);
    child.stdout.on('data', (d) => { if (stdout.length < CAP) stdout += d; });
    child.stderr.on('data', (d) => { if (stderr.length < CAP) stderr += d; });
    child.on('error', (e) => finish({ failed: `the product did not start: ${e.message}` }));
    child.on('close', (code, signal) => finish({ stdout, stderr, code: code === null ? -1 : code, signal: signal || null }));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

function main() {
  if (process.argv[2] === '--check') {
    let a;
    try { a = require(path.resolve(process.argv[3])); } catch (e) { process.stdout.write(JSON.stringify({ problems: [`adapter.js does not load: ${String(e && e.message || e).split('\n')[0]}`] })); return; }
    const problems = adapterProblems(a);
    process.stdout.write(JSON.stringify({ problems, product: problems.length ? null : a.product, timeoutMs: a.timeoutMs || null }));
    return;
  }
  const [adapterFile, root, timeoutArg, keepArg] = process.argv.slice(2);
  const adapter = require(path.resolve(adapterFile));
  const timeoutMs = Number(timeoutArg) || Number(adapter.timeoutMs) || 10000;   // the parent chose: option, adapter, default
  const keep = Number(keepArg) || 300;
  const match = typeof adapter.match === 'function' ? adapter.match : (want, got) => String(want) === got.stdout;
  process.on('message', async (m) => {
    let want;
    try { want = await adapter.reference(m.input); } catch (e) { process.send({ id: m.id, done: true, refError: String(e && e.message || e).split('\n')[0] }); return; }
    process.send({ id: m.id, stage: 'product' });
    const got = await runProduct(adapter.product, root, m.input, timeoutMs);
    if (got.failed) { process.send({ id: m.id, done: true, match: false, want: show(want, keep), got: got.failed }); return; }
    let ok = false;
    let shown = got.stdout;
    try { ok = Boolean(await match(want, got, m.input)); } catch (e) { shown = `match() threw: ${String(e && e.message || e).split('\n')[0]}; stdout: ${got.stdout}`; }
    if (!ok && got.code !== 0 && !String(shown).trim()) shown = `exit ${got.code}${got.signal ? ` (${got.signal})` : ''}: ${got.stderr}`;
    process.send({ id: m.id, done: true, match: ok, want: show(want, keep), got: show(shown, keep) });
  });
}

if (require.main === module) main();
module.exports = { adapterProblems, show };

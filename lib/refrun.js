'use strict';
/**
 * `eccode ref run` (PROTOCOL A96): ECCode runs the reference-match cases itself. The project supplies only
 * .eccode/ref/adapter.js (the product's command, what the reference answers, how the two are compared);
 * this module lists the cases, runs each one with a time limit on the reference and on the product, in
 * parallel, and writes .eccode/ref/last-run.jsonl.
 *
 * Why (A95): a project-written runner called the reference in its own process with no time limit; one case
 * the reference never finished hung the whole run, and the build ended before any fix was made.
 *
 * - A case the reference cannot answer (no answer in time, or it throws) is dropped and reported: it tests
 *   nothing. A case the product cannot finish is a mismatch.
 * - A run of part of the suite (--items, --grep) updates those cases' records in last-run.jsonl and keeps
 *   the others.
 * - A build with an older project runner (map.json "runner", no adapter) is run under a time limit.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { fork, spawn, spawnSync } = require('child_process');

const REF_DIR = '.eccode/ref';
const WORKER = path.join(__dirname, 'refrun-worker.js');
const DEFAULTS = { timeoutMs: 10000, maxSeconds: 540, legacySeconds: 300, keep: 300 };
const NODE_ARGS = ['--disable-warning=ExperimentalWarning'];

const adapterFile = (root) => path.join(root, REF_DIR, 'adapter.js');
const hasAdapter = (root) => fs.existsSync(adapterFile(root));
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();

/**
 * A stamp of the project's files (path, size, time of change), without the records a run writes and the
 * coordinator's own state: two equal stamps mean nothing changed on disk, so a whole run made at that stamp
 * still holds and `eccode ref next` need not run the cases again. A commit changes no file, so it changes no
 * stamp. Null when the tree cannot be read or is too big to walk: then every stamp counts as new.
 */
function treeStamp(root) {
  const h = crypto.createHash('sha1');
  // doubts.json is a note between agents (lib/refmatch.js): it changes no answer, so it calls for no new run.
  const own = (name) => /^last-run/.test(name) || name === 'next.json' || name === 'doubts.json' || name === 'ref-build-report.md' || name.startsWith('.');
  let n = 0;
  const walk = (d, rel) => {
    const ents = fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (e.name !== '.git' && e.name !== 'node_modules') walk(path.join(d, e.name), r); continue; }
      if (rel === REF_DIR && own(e.name)) continue;
      let st = null;
      try { st = fs.statSync(path.join(d, e.name)); } catch (err) { continue; }
      if (++n > 50000) throw new Error('too many files');
      h.update(`${r}\0${st.size}\0${Math.round(st.mtimeMs)}\n`);
    }
  };
  try { walk(root, ''); } catch (e) { return null; }
  return h.digest('hex');
}

/** Every case under .eccode/ref/cases/: *.jsonl files, one {"input": "..."} per line. */
function listCases(root) {
  const dir = path.join(root, REF_DIR, 'cases');
  const cases = [];
  const badLines = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.endsWith('.jsonl')) continue;
      const file = path.relative(root, p).split(path.sep).join('/');
      const generated = path.relative(dir, p).split(path.sep).slice(0, -1).includes('gen');
      fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
        if (!line.trim()) return;
        let o = null;
        try { o = JSON.parse(line); } catch (err) { /* reported below */ }
        if (!o || typeof o.input !== 'string') { badLines.push(`${file}:${i + 1}`); return; }
        cases.push({ file, line: i + 1, input: o.input, generated });
      });
    }
  };
  walk(dir);
  return { cases, badLines };
}

/** The adapter's exports, checked in a child process (the adapter is project code). */
function checkAdapter(root) {
  const file = adapterFile(root);
  if (!fs.existsSync(file)) return { problems: [`no ${REF_DIR}/adapter.js (eccode ref format shows it)`] };
  const r = spawnSync(process.execPath, [...NODE_ARGS, WORKER, '--check', file], { cwd: root, encoding: 'utf8', timeout: 20000 });
  if (r.error || r.status !== 0) return { problems: [`adapter.js does not load: ${String((r.error && r.error.message) || r.stderr || `exit ${r.status}`).trim().split('\n').slice(-1)[0]}`] };
  try { return JSON.parse(r.stdout); } catch (e) { return { problems: ['adapter.js printed to standard output while loading; it must not'] }; }
}

/**
 * Run cases through the adapter. Resolves {records, aborted}: one record per case, in order:
 * {file, input, match, generated, want, got} or {file, line, input, generated, dropped: "<why>"}.
 */
function runCases(root, cases, opts = {}) {
  const timeoutMs = opts.timeoutMs || DEFAULTS.timeoutMs;
  const keep = opts.keep || DEFAULTS.keep;
  const deadline = Date.now() + (opts.maxSeconds || DEFAULTS.maxSeconds) * 1000;
  const records = new Array(cases.length).fill(null);
  let next = 0;
  let crashes = 0;
  let finished = 0;
  let aborted = null;
  const startWorker = () => {
    const w = fork(WORKER, [adapterFile(root), root, String(timeoutMs), String(keep)], { cwd: root, execArgv: NODE_ARGS, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    w.on('error', () => {});
    return w;
  };
  const stop = (w) => { try { w.removeAllListeners(); w.on('error', () => {}); w.kill('SIGKILL'); } catch (e) { /* gone */ } };

  const runOne = (w, idx) => new Promise((resolve) => {
    let tail = '';
    let timer = null;
    const onErr = (d) => { tail = (tail + d).slice(-600); };
    const end = (r) => { clearTimeout(timer); w.removeListener('message', onMsg); w.removeListener('exit', onExit); w.stderr.removeListener('data', onErr); resolve(r); };
    const onMsg = (m) => {
      if (!m || m.id !== idx) return;
      if (m.stage === 'product') { clearTimeout(timer); timer = setTimeout(() => end({ kind: 'product-timeout' }), timeoutMs + 5000); return; }
      if (m.done) end({ kind: 'done', m });
    };
    const onExit = () => end({ kind: 'crash', tail: tail.trim().split('\n').slice(-1)[0] || '' });
    w.on('message', onMsg);
    w.on('exit', onExit);
    w.stderr.on('data', onErr);
    timer = setTimeout(() => end({ kind: 'reference-timeout' }), timeoutMs);
    try { w.send({ id: idx, input: cases[idx].input }); } catch (e) { end({ kind: 'crash', tail: e.message }); }
  });

  const slot = async () => {
    let w = null;
    while (next < cases.length && !aborted) {
      if (Date.now() > deadline) { aborted = `stopped after ${opts.maxSeconds || DEFAULTS.maxSeconds} s: ${cases.length - finished} case(s) not run. Too many cases are slow; fix the slow ones or make the suite smaller`; break; }
      const idx = next++;
      const c = cases[idx];
      if (w && (!w.connected || w.exitCode !== null)) { stop(w); w = null; }
      if (!w) w = startWorker();
      const r = await runOne(w, idx);
      const base = { file: c.file, input: c.input, generated: c.generated };
      const secs = Math.round(timeoutMs / 100) / 10;
      if (r.kind === 'done' && r.m.refError !== undefined) records[idx] = { ...base, line: c.line, dropped: `the reference threw: ${r.m.refError}` };
      else if (r.kind === 'done') records[idx] = { ...base, match: Boolean(r.m.match), want: r.m.want, got: r.m.got };
      else if (r.kind === 'reference-timeout') records[idx] = { ...base, line: c.line, dropped: `the reference did not answer in ${secs} s` };
      else if (r.kind === 'product-timeout') records[idx] = { ...base, match: false, want: '', got: `the product did not finish in ${secs} s` };
      else { records[idx] = { ...base, line: c.line, dropped: `the adapter crashed${r.tail ? `: ${r.tail}` : ''}` }; crashes += 1; }
      finished += 1;
      if (r.kind !== 'done') { stop(w); w = null; }
      if (crashes >= 5 && crashes === finished) aborted = `the adapter crashes on every case: ${r.tail || 'no message'}`;
    }
    if (w) stop(w);
  };
  const n = Math.max(1, Math.min(opts.workers || Math.max(2, Math.min(8, os.cpus().length)), cases.length));
  return Promise.all(Array.from({ length: n }, slot)).then(() => ({ records: records.filter(Boolean), aborted }));
}

function withLock(dir, fn) {
  const lock = path.join(dir, '.run.lock');
  const until = Date.now() + 30000;
  for (;;) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 120000) fs.rmdirSync(lock); } catch (err) { /* gone */ }
      if (Date.now() > until) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  try { return fn(); } finally { try { fs.rmdirSync(lock); } catch (e) { /* not ours */ } }
}

/** Put a partial run's records into last-run.jsonl: replace those cases, keep the others, forget deleted cases. */
function mergeRecords(root, all, fresh) {
  const dir = path.join(root, REF_DIR);
  const file = path.join(dir, 'last-run.jsonl');
  const key = (r) => `${r.file}\u0000${r.input}`;
  return withLock(dir, () => {
    const live = new Set(all.map(key));
    const byKey = new Map();
    if (fs.existsSync(file)) {
      for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!l.trim()) continue;
        try { const r = JSON.parse(l); if (typeof r.input === 'string' && live.has(key(r))) byKey.set(key(r), r); } catch (e) { /* skip */ }
      }
    }
    for (const r of fresh) byKey.set(key(r), r);
    const out = all.map((c) => byKey.get(key(c))).filter(Boolean);
    fs.writeFileSync(file, out.map((r) => JSON.stringify(r)).join('\n') + (out.length ? '\n' : ''));
    return out.length;
  });
}

function summaryLines(records, seconds) {
  const run = records.filter((r) => !r.dropped);
  const mism = run.filter((r) => !r.match);
  const dropped = records.filter((r) => r.dropped);
  const lines = [`${run.length} case${run.length === 1 ? '' : 's'} (${run.filter((r) => r.generated).length} generated) in ${seconds} s: ${mism.length} mismatch${mism.length === 1 ? '' : 'es'}${dropped.length ? `, ${dropped.length} dropped` : ''}`];
  const per = {};
  for (const r of mism) per[r.file] = (per[r.file] || 0) + 1;
  for (const [f, k] of Object.entries(per).sort((a, b) => b[1] - a[1]).slice(0, 5)) lines.push(`  ${k} in ${f}`);
  for (const r of dropped.slice(0, 2)) lines.push(`dropped, ${r.dropped}: ${r.file}:${r.line} ${squash(r.input).slice(0, 110)}`);
  if (dropped.length) lines.push(`  ${dropped.length > 2 ? `(${dropped.length} dropped in all) ` : ''}Fix or delete a dropped case: a case the reference cannot answer tests nothing.`);
  return lines;
}

/** Kill a detached child and everything it started: its process group on POSIX; on Windows, where a negative
 * pid is not a group, taskkill /T walks the process tree. */
function killTree(pid) {
  if (process.platform === 'win32') { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); return; }
  try { process.kill(-pid, 'SIGKILL'); } catch (e) { /* gone */ }
}

/** A build made before ECCode ran the cases: its own runner (map.json "runner"), under a time limit. */
function runLegacy(root, runner, opts = {}) {
  const seconds = opts.legacySeconds || DEFAULTS.legacySeconds;
  return new Promise((resolve) => {
    const child = spawn('sh', ['-c', runner], { cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let timedOut = false;
    const keepTail = (d) => { out = (out + d).slice(-4000); };
    child.stdout.on('data', keepTail);
    child.stderr.on('data', keepTail);
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, seconds * 1000);
    child.on('close', (code) => {
      clearTimeout(timer);
      const lines = out.trim().split('\n').slice(-8);
      if (timedOut) {
        lines.push(`The runner did not finish in ${seconds} s and was stopped: ${runner}`);
        lines.push('A case that never ends, in the product or in the reference, stops such a runner. Write .eccode/ref/adapter.js (eccode ref format) and remove "runner" from map.json: eccode ref run then runs the cases itself, each with a time limit.');
      }
      resolve({ ok: !timedOut && code === 0, lines, code: timedOut ? 124 : code });
    });
  });
}

/**
 * `eccode ref run`. opts: grep (text a case's input contains), items (ids: their probes), out (file for
 * this run's records only), timeoutMs, workers, maxSeconds. Resolves {ok, lines, code}.
 */
async function run(root, opts = {}) {
  const dir = path.join(root, REF_DIR);
  let map = null;
  try { map = JSON.parse(fs.readFileSync(path.join(dir, 'map.json'), 'utf8')); } catch (e) { /* checked below */ }
  if (!hasAdapter(root)) {
    if (map && typeof map.runner === 'string' && map.runner) return runLegacy(root, map.runner, opts);
    return { ok: false, code: 2, lines: [`no ${REF_DIR}/adapter.js: write it first (eccode ref format shows it)`] };
  }
  const chk = checkAdapter(root);
  if (chk.problems && chk.problems.length) return { ok: false, code: 2, lines: chk.problems };
  const { cases, badLines } = listCases(root);
  if (!cases.length) return { ok: false, code: 2, lines: [`no case under ${REF_DIR}/cases/: each case file is *.jsonl with one {"input": "..."} per line`] };
  let picked = cases;
  const partial = Boolean(opts.grep || (opts.items && opts.items.length));
  if (opts.items && opts.items.length) {
    const want = new Set(opts.items);
    const probes = ((map && Array.isArray(map.items)) ? map.items : []).filter((it) => it && want.has(it.id) && typeof it.probe === 'string' && it.probe).map((it) => it.probe.toLowerCase());
    if (!probes.length) return { ok: false, code: 2, lines: [`no item of map.json has the id(s) ${opts.items.join(', ')}`] };
    picked = picked.filter((c) => { const t = c.input.toLowerCase(); return probes.some((p) => t.includes(p)); });
  }
  if (opts.grep) picked = picked.filter((c) => c.input.includes(opts.grep));
  if (!picked.length) return { ok: true, code: 0, lines: ['no case matches: nothing was run'] };
  const started = Date.now();
  const tree = partial ? null : treeStamp(root);
  const { records, aborted } = await runCases(root, picked, { ...opts, timeoutMs: opts.timeoutMs || chk.timeoutMs || DEFAULTS.timeoutMs });
  const lines = summaryLines(records, Math.round((Date.now() - started) / 1000));
  if (badLines.length) lines.push(`${badLines.length} line(s) are not a case ({"input": "..."}) and were skipped: ${badLines.slice(0, 4).join(', ')}${badLines.length > 4 ? ', ...' : ''}`);
  if (aborted) lines.push(aborted);
  // last-run.meta.json says whether last-run.jsonl is one whole run: only a whole run can pass the gate.
  // A whole run also records the stamp of the files it ran on (taken before the first case).
  const meta = (full) => { try { fs.writeFileSync(path.join(dir, 'last-run.meta.json'), JSON.stringify({ full, at: new Date().toISOString(), cases: records.length, ...(full && tree ? { tree } : {}) }) + '\n'); } catch (e) { /* the records are what counts */ } };
  if (opts.out) {
    fs.mkdirSync(path.dirname(path.resolve(root, opts.out)), { recursive: true });
    fs.writeFileSync(path.resolve(root, opts.out), records.map((r) => JSON.stringify(r)).join('\n') + (records.length ? '\n' : ''));
    lines.push(`wrote ${opts.out} (${REF_DIR}/last-run.jsonl is unchanged)`);
  } else if (partial || aborted) {
    const total = mergeRecords(root, cases, records);
    meta(false);
    lines.push(`updated ${records.length} of the ${total} records in ${REF_DIR}/last-run.jsonl (a run of part of the suite: eccode ref run with no option runs it all)`);
  } else {
    withLock(dir, () => fs.writeFileSync(path.join(dir, 'last-run.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + (records.length ? '\n' : '')));
    meta(true);
    lines.push(`wrote ${REF_DIR}/last-run.jsonl`);
  }
  return { ok: !aborted, code: aborted ? 2 : 0, lines };
}

/** `eccode ref try`: one input through the reference and the product, both answers in full. */
async function tryOne(root, input, opts = {}) {
  const chk = checkAdapter(root);
  if (chk.problems && chk.problems.length) return { ok: false, code: 2, lines: chk.problems };
  const { records } = await runCases(root, [{ file: '(try)', line: 1, input, generated: false }], { timeoutMs: opts.timeoutMs || chk.timeoutMs || DEFAULTS.timeoutMs, keep: opts.keep || 3000, workers: 1 });
  const r = records[0];
  if (r.dropped) return { ok: false, code: 2, lines: [`dropped: ${r.dropped}`, 'The reference cannot answer this input, so it is not a case.'] };
  return { ok: true, code: 0, lines: [`match: ${r.match}`, `want: ${r.want}`, `got:  ${r.got}`] };
}

module.exports = { REF_DIR, DEFAULTS, hasAdapter, listCases, checkAdapter, runCases, mergeRecords, run, tryOne, treeStamp };

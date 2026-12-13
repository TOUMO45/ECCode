'use strict';
// Builds the hidden cases of the gx-jq suite: node build.js   (about two minutes; needs /usr/bin/jq 1.7)
//
// It takes the hand-written filters (build/hand.js) and the generated ones (build/gen.js, fixed seed), runs
// /usr/bin/jq on every one and stores what jq printed as the expected result, in _hidden/cases-hand.json and
// _hidden/cases-gen.json. No expected value is written by hand, and none comes from an implementation of ours.
//
// A candidate is dropped when jq does not end within 1 s, is killed, reports a usage or input error, prints
// bytes that are not UTF-8, or does not print the same thing twice. Generated candidates that do not compile
// are dropped too. Then each group is cut to its size (CAPS below), evenly through its list.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const here = __dirname;
const JQ = '/usr/bin/jq';
const SEED = 20261212;
const TIME_LIMIT_MS = 1000;
const ENV = JSON.parse(fs.readFileSync(path.join(here, '_hidden', 'env.json'), 'utf8'));

// Cases per group. Hand-written groups hold more candidates than their size: the cut keeps the suite near
// 2,000 cases and no group far heavier than the others.
const CAPS = {
  basic: 24, access: 36, slice: 32, iterate: 28, arith: 48, number: 48, compare: 36, logic: 32, cond: 30, trycatch: 40, errmsg: 48,
  reduce: 32, def: 40, vars: 36, label: 40, string: 48, format: 40, object: 40, coll: 48, paths: 48, math: 36, regex: 48, io: 36,
  assign: 40, types: 30, deep: 24, compile: 24,
};
const GEN_PER_GROUP = 58;
const GEN_CANDIDATES = 200;
const GEN_ERROR_SHARE = { 'gen-errors': 0.6 }; // the largest share of a generated group that may end in an error
const GEN_ERROR_SHARE_DEFAULT = 0.2;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gx-jq-build-'));
const merged = path.join(tmp, 'merged.txt');

function jqArgs(c) {
  const a = ['-c', '--unbuffered'];
  if (c.null_input) a.push('-n');
  if (c.slurp) a.push('-s');
  for (const [k, v] of Object.entries(c.args || {})) {
    if ('string' in v) a.push('--arg', k, v.string);
    else a.push('--argjson', k, v.json);
  }
  a.push('--', c.filter);
  return a;
}

const { code } = require('./build/allowed.js');
const REPLACEMENT = String.fromCharCode(0xfffd); // U+FFFD in jq's output means it met bytes that are not UTF-8
const isUtf8 = (buf) => Buffer.from(buf.toString('utf8'), 'utf8').equals(buf);
const ERR = /^jq: error \(at [^)\n]*\)(?=[ :])/;

/** What jq 1.7 does with one case: {outputs, error?} or {outputs: [], compileError: true}; null to drop it. */
function ask(c) {
  // 1. stdout and stderr apart: the outputs and the error text.
  const r = spawnSync(JQ, jqArgs(c), { input: c.inputs, env: ENV, timeout: TIME_LIMIT_MS, killSignal: 'SIGKILL', maxBuffer: 64 << 20 });
  // jq may exit (a compile error) before it has read its input: that EPIPE is not a failure.
  if ((r.error && r.error.code !== 'EPIPE') || r.signal || r.status === null) return null;
  // A compile error first: jq 1.7 echoes the filter with stray bytes after it, so its stderr is not looked at.
  if (r.status === 3) return r.stdout.length === 0 ? { outputs: [], compileError: true } : null;
  if (!isUtf8(r.stdout) || !isUtf8(r.stderr)) return null;
  const out = r.stdout.toString('utf8');
  const err = r.stderr.toString('utf8');
  if (out.includes(REPLACEMENT) || err.includes(REPLACEMENT)) return null;
  if (r.status !== 0 && r.status !== 5) return null;
  const lines = out === '' ? [] : out.replace(/\n$/, '').split('\n');
  if (err === '') return r.status === 0 ? { outputs: lines } : null;
  if (!ERR.test(err)) return null;
  // 2. jq goes on with the next input after an error; run() stops. So the outputs that count are the ones
  //    printed before the first error: stdout and stderr go to one file, unbuffered, and the lines are counted.
  const fd = fs.openSync(merged, 'w');
  const m = spawnSync(JQ, jqArgs(c), { input: c.inputs, env: ENV, timeout: TIME_LIMIT_MS, killSignal: 'SIGKILL', stdio: ['pipe', fd, fd] });
  fs.closeSync(fd);
  if ((m.error && m.error.code !== 'EPIPE') || m.signal || m.status !== r.status) return null;
  const all = fs.readFileSync(merged, 'utf8').split('\n');
  const at = all.findIndex((l) => ERR.test(l));
  if (at < 0) return null;
  const before = all.slice(0, at);
  if (before.join('\n') !== lines.slice(0, at).join('\n')) return null;
  // The first message: up to the next error line, or the end. (A message may hold line breaks.)
  const rest = err.replace(ERR, '');
  const next = rest.search(/\njq: error \(at /);
  let message = (next < 0 ? rest : rest.slice(0, next)).replace(/\n$/, '');
  message = message.startsWith(': ') ? message.slice(2) : message.slice(1);
  return { outputs: before, error: message };
}

// Results the brief excludes because no implementation could be expected to reproduce them:
//   - the messages of jq's JSON parser (fromjson, tonumber) and of Oniguruma (an invalid pattern);
//   - jq 1.7 steps through a string byte by byte after an empty regex match, which goes wrong on non-ASCII
//     text; and \w, \d, \s, \b and the i flag follow Unicode in Oniguruma. So a regex function runs on
//     non-ASCII text only in the hand-written regex group, with patterns that cannot match the empty string.
const REGEX_CALL = /\b(test|match|capture|scan|splits|sub|gsub)\s*\(|\bsplit\s*\([^()]*;/;
const NON_ASCII = /[^\x00-\x7f]|\\u[0-9a-fA-F]{4}/;
function excluded(c, x, group) {
  const text = JSON.stringify(x);
  if (/while parsing|Regex failure|is not a valid regex/.test(text)) return 'a parser or regex-library message';
  if (REGEX_CALL.test(code(c.filter)) && /\\n|\\r/.test(c.filter + c.inputs)) return 'a regex that may meet a line break';
  if (REGEX_CALL.test(code(c.filter)) && NON_ASCII.test(c.inputs + c.filter + JSON.stringify(c.args || {}))) {
    if (group !== 'regex') return 'a regex on non-ASCII text';
    const pattern = c.filter.replace(/\(\?<\w+>|\(\?:/g, '(');
    if (/""|\*|\?|\\\\[bwds]|\^|\$|\{0|; *"[a-z]*[i]/.test(pattern)) return 'a regex on non-ASCII text that may match the empty string, or uses a class or the i flag';
  }
  return null;
}

function expected(c, group) {
  const a = ask(c);
  if (!a) return null;
  if (excluded(c, a, group)) return null;
  const b = ask(c);
  return b && JSON.stringify(a) === JSON.stringify(b) ? a : null;
}

function normalize(entry) {
  if (typeof entry === 'string') return { filter: entry, inputs: 'null' };
  if (Array.isArray(entry)) return { filter: entry[1], inputs: entry[0] };
  const c = { filter: entry.f, inputs: entry.i === undefined ? 'null' : entry.i };
  if (entry.args) c.args = entry.args;
  if (entry.n) c.null_input = true;
  if (entry.s) c.slurp = true;
  return c;
}

const label = (filter) => {
  const s = filter.replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > 70 ? `${s.slice(0, 67)}...` : s;
};

/** `count` items taken evenly through the list. */
function evenly(list, count) {
  if (list.length <= count) return list;
  const out = [];
  for (let i = 0; i < count; i++) out.push(list[Math.floor((i * list.length) / count)]);
  return out;
}

function finish(group, kept) {
  return kept.map((c, i) => ({ id: `${group}-${String(i + 1).padStart(3, '0')}`, group, name: `${group}: ${String(i + 1).padStart(3, '0')} ${label(c.filter)}`, ...c }));
}

const { outside } = require('./build/allowed.js');
const jqBuiltins = new Set(JSON.parse(spawnSync(JQ, ['-nc', '[builtins[] | split("/")[0]] | unique'], { encoding: 'utf8' }).stdout));
const notInBrief = [];

const report = [];
const started = Date.now();

// Hand-written groups.
const hand = require('./build/hand.js');
const handCases = [];
const handGroups = [];
for (const [group, entries] of Object.entries(hand)) {
  const seen = new Set();
  const ok = [];
  let dropped = 0;
  const oddCompile = [];
  for (const e of entries) {
    const c = normalize(e);
    const key = JSON.stringify(c);
    if (seen.has(key)) continue;
    seen.add(key);
    const names = outside(c.filter, jqBuiltins);
    if (names.length) notInBrief.push(`${group}: ${c.filter}  (${names.join(', ')})`);
    const x = expected(c, group);
    if (!x) {
      dropped++;
      if (process.env.GXJQ_VERBOSE) console.log(`dropped  ${group}: ${JSON.stringify(c)}`);
      continue;
    }
    if (x.compileError && group !== 'compile') oddCompile.push(c.filter);
    if (!x.compileError && group === 'compile') {
      dropped++;
      if (process.env.GXJQ_VERBOSE) console.log(`compiles ${group}: ${c.filter}`);
      continue;
    }
    ok.push({ ...c, expect: x });
  }
  if (process.env.GXJQ_VERBOSE) for (const f of oddCompile) console.log(`compile error in ${group}: ${f}`);
  if (!CAPS[group]) throw new Error(`no size for group ${group}`);
  handGroups.push({ group, candidates: entries.length, dropped, ok, kept: evenly(ok, CAPS[group]) });
}
// Every builtin the brief names is used by at least one hand-written case: where the cut left one out, the
// first candidate that calls it is added to its group.
const { ALLOWED } = require('./build/allowed.js');
const calls = (c, name) => new RegExp(`(^|[^.$@\\w"])${name}\\b`).test(code(c.filter));
for (const name of ALLOWED) {
  if (handGroups.some((g) => g.kept.some((c) => calls(c, name)))) continue;
  const home = handGroups.find((g) => g.ok.some((c) => calls(c, name) && !c.expect.compileError));
  if (!home) throw new Error(`no hand-written case uses ${name}, which BRIEF.md names`);
  const extra = home.ok.find((c) => calls(c, name) && !c.expect.compileError);
  home.kept = home.ok.filter((c) => home.kept.includes(c) || c === extra);
}
for (const { group, candidates, dropped, kept } of handGroups) {
  handCases.push(...finish(group, kept));
  report.push([group, candidates, dropped, kept.length, kept.filter((c) => 'error' in c.expect).length, kept.filter((c) => c.expect.compileError).length]);
}

// Generated groups.
const { generate } = require('./build/gen.js');
const genCases = [];
for (const [group, entries] of Object.entries(generate(SEED, GEN_CANDIDATES))) {
  const maxErrors = Math.floor(GEN_PER_GROUP * (GEN_ERROR_SHARE[group] || GEN_ERROR_SHARE_DEFAULT));
  const kept = [];
  let dropped = 0;
  let errors = 0;
  for (const e of entries) {
    if (kept.length >= GEN_PER_GROUP) break;
    const c = normalize(e);
    const x = outside(c.filter, jqBuiltins).length ? null : expected(c, group);
    if (!x || x.compileError) {
      dropped++;
      if (process.env.GXJQ_VERBOSE) console.log(`dropped  ${group}: ${JSON.stringify(c)}`);
      continue;
    }
    if ('error' in x) {
      if (errors >= maxErrors) continue;
      errors++;
    }
    kept.push({ ...c, expect: x });
  }
  genCases.push(...finish(group, kept));
  report.push([group, entries.length, dropped, kept.length, errors, 0]);
}

fs.rmSync(tmp, { recursive: true, force: true });
if (notInBrief.length) {
  console.log(`hand-written filters that use a name BRIEF.md does not list:\n  ${notInBrief.join('\n  ')}`);
  process.exit(1);
}
const write = (file, cases) => fs.writeFileSync(path.join(here, '_hidden', file), `[\n${cases.map((c) => JSON.stringify(c)).join(',\n')}\n]\n`);
write('cases-hand.json', handCases);
write('cases-gen.json', genCases);

console.log('group            candidates  dropped  kept  errors  compile errors');
for (const [g, n, d, k, e, ce] of report) console.log(`${g.padEnd(16)} ${String(n).padStart(10)} ${String(d).padStart(8)} ${String(k).padStart(5)} ${String(e).padStart(7)} ${String(ce).padStart(15)}`);
const total = handCases.length + genCases.length;
console.log(`${total} cases in ${report.length} groups: ${handCases.length} hand-written, ${genCases.length} generated (seed ${SEED}); ${((Date.now() - started) / 1000).toFixed(0)} s`);

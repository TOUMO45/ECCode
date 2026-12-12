'use strict';
/**
 * The reference-match gate (/eccode:ref-build, PROTOCOL A93): for work whose behaviour a reference fixes
 * (another implementation, an older version, a standard tool). The gate will not pass on a thin test suite:
 * every feature the brief names is mapped, each is exercised by hand cases, a share of them by generated
 * cases, and the product agrees with the reference on all of them.
 *
 * Files, all under .eccode/ref/:
 * - map.json: {"brief", "reference", "runner", "items": [{"id", "section", "feature", "probe", "gen"?, "rules"?}],
 *   "notFeatures": [{"token", "why"}], "notRules": [{"rule", "why"}]}
 * - last-run.jsonl: written by the runner, one line per case: {"file", "input", "match", "generated", "want"?, "got"?}
 * v2 (PROTOCOL A94): every sentence of the brief is a rule (eccode ref rules) that an item tests or notRules sets
 * aside, and an item needs at least as many hand cases as it has rules.
 * - accepted.json: [{"input", "reason"}], mismatches set aside with a reason that quotes the brief
 * v4 (PROTOCOL A96): ECCode runs the cases itself (lib/refrun.js, `eccode ref run`) from the project's
 * adapter.js, each case with a time limit on both sides; `status` names the next step from the files on disk.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const REF_DIR = '.eccode/ref';
// doubtsOpen: doubts about the reference that may wait for the mapper at once; doubts: in one build.
const LIMITS = { handPerItem: 3, genPerItem: 20, genShare: 0.25, genTotal: 2000, genFiles: 3, acceptedShare: 0.01, droppedShare: 0.01, quoteMin: 12, suiteNote: 10000, doubtsOpen: 5, doubts: 12 };

const FORMAT = `Files of the reference-match gate (all under ${REF_DIR}/):
map.json:
  {"brief": "PROMPT.md", "reference": "<what decides the behaviour, and how the adapter calls it>",
   "items": [{"id": "I1", "section": "<the brief's part>", "feature": "<what it is>", "probe": "<literal a case using it contains>", "gen": true, "rules": ["R012", "R013"]}],
   "notFeatures": [{"token": "<a token of eccode ref tokens>", "why": "<why it is not a feature to test: an example value, out of scope as the brief says, ...>"}],
   "notRules": [{"rule": "R001", "why": "<why no case can test it: about the build, not the product's behaviour; out of scope as the brief says; ...>"}]}
adapter.js (a CommonJS module; the only code you write to run the cases):
  module.exports = {
    product: ["node", "cli.js"],            // the command that runs the product, from the repository root; a case's input goes to its standard input
    reference(input) { return ...; },       // what the reference answers for this input: any value; may be async. Catch the reference's own errors and return them as part of the answer.
    match(want, got, input) { return ...; } // true when the product agrees with the reference by the brief's rule. want: what reference() returned; got: {stdout, stderr, code}
  };
  Optional: timeoutMs (default 10000): the time limit of the reference and of the product, per case.
  Without match(), the product's standard output must equal String(reference(input)).
cases/**/*.jsonl (one case per line): {"input": "<the whole input the product gets on standard input>"}
  Files under cases/gen/ hold generated cases; every other file holds hand-written ones.
  A case is one comparison: one input, run by the product and by the reference.
eccode ref run [--items I1,I2] [--grep <text>] runs the cases: ECCode calls the adapter, each case with a time limit
  on both sides, in parallel, and writes last-run.jsonl. Never write your own runner.
  - a case the reference cannot answer (no answer in time, or it throws) is dropped and named: fix or delete it;
  - a case the product does not finish, or crashes on, is a mismatch;
  - with --items or --grep only those cases run, and their records are updated in last-run.jsonl.
eccode ref try '<input>' (or --file <path>) runs one input and prints both answers in full.
last-run.jsonl (written by eccode ref run; one JSON line per case):
  {"file": "<case file>", "input": "<the case's text>", "match": true|false, "generated": true|false, "want": "<reference's answer, short>", "got": "<product's answer, short>"}
accepted.json (optional): [{"input": "<a mismatching case's input, exactly>", "reason": "<why; it quotes the brief word for word in double quotes>"}]
doubts.json (written by eccode ref doubt and eccode ref answer, never by hand): inputs where the reference's own answer
  breaks the brief's words. A fixer records one (eccode ref doubt '<input>' --reason '<what is wrong; quotes the brief>');
  the mapper checks the adapter and answers (eccode ref answer <n> 'fixed: ...' | 'kept: ...', quoting the brief).
  eccode ref doubts lists them. A doubt excuses no mismatch: only a repaired adapter or a fixed product does.
The gate (eccode ref check) passes when:
- every token of "eccode ref tokens" is an item's probe (or inside one) or is in notFeatures with a reason;
- every rule of "eccode ref rules" (each sentence of the brief) is in an item's "rules" or in notRules with a reason;
- every item is in at least ${LIMITS.handPerItem} hand-written cases, and in at least one per rule it lists (its probe appears in the case's input);
- at least ${LIMITS.genShare * 100}% of the items have "gen": true, and each of those is in at least ${LIMITS.genPerItem} generated cases;
- there are at least ${LIMITS.genTotal} generated cases, from at least ${LIMITS.genFiles} case files;
- at most ${LIMITS.droppedShare * 100}% of the cases are dropped;
- no case mismatches, except accepted ones (at most ${LIMITS.acceptedShare * 100}% of the cases), each with a reason quoting the brief.
eccode ref status names the step the build is at and what to do next.
A build made before eccode ref run has "runner" in map.json (its own runner command) and no adapter.js: it still runs, under a time limit.`;

/** The feature-like tokens of a brief: names in backticks (functions, keywords, operators, format codes). */
function featureTokens(brief) {
  const toks = new Set();
  for (const m of String(brief).matchAll(/`([^`\n]+)`/g)) {
    const s = m[1].trim();
    let t = null;
    let k;
    if ((k = s.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(/))) t = k[1].toLowerCase();
    else if ((k = s.match(/^([A-Z][A-Z_]+(?:\s+[A-Z][A-Z_]+){0,2})\b/))) t = k[1];
    else if (/^[-<>=!|&~%+*/^]+$/.test(s)) t = s;
    else if (/^%\S*$/.test(s)) t = s;
    else if (/^-?-?[a-z_][a-z0-9_-]*$/i.test(s)) t = s;
    if (t && !/^[A-Za-z]$/.test(t) && !/^\d+$/.test(t)) toks.add(t);
  }
  return [...toks];
}

/**
 * The rules of a brief: each sentence, in order, numbered R001, R002, ... with the heading it sits under.
 * Bullets, numbered lines, table rows and paragraphs are blocks; each block is split into sentences
 * (text in backticks or double quotes is never split).
 */
function briefRules(brief) {
  const blocks = [];
  let section = '';
  let cur = null;
  const end = () => { if (cur) blocks.push(cur); cur = null; };
  for (const raw of String(brief).split('\n')) {
    const line = raw.replace(/\s+$/, '');
    const h = line.match(/^#{1,6}\s+(.*)$/);
    if (h) { end(); section = h[1].trim(); continue; }
    if (!line.trim()) { end(); continue; }
    if (/^[\s|:-]+$/.test(line) && line.includes('---')) continue;
    const bullet = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (bullet) { end(); cur = { section, text: bullet[1] }; continue; }
    if (/^\s*\|/.test(line)) { end(); blocks.push({ section, text: line.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim() }); continue; }
    if (cur) cur.text += ` ${line.trim()}`; else cur = { section, text: line.trim() };
  }
  end();
  const out = [];
  for (const b of blocks) {
    const kept = [];
    const t = b.text.replace(/`[^`]*`|"[^"]*"/g, (m) => { kept.push(m); return `\u0000${kept.length - 1}\u0000`; });
    for (const part of t.split(/(?<=[.!?])\s+(?=[A-Z\u0000(])/)) {
      const text = part.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]).trim();
      if (text.replace(/[^A-Za-z0-9]/g, '').length >= 8) out.push({ id: `R${String(out.length + 1).padStart(3, '0')}`, section: b.section, text });
    }
  }
  return out;
}

const low = (s) => String(s == null ? '' : s).toLowerCase();
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();

function readJsonFile(file) {
  if (!fs.existsSync(file)) return { missing: true };
  try { return { value: JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (e) { return { error: e.message }; }
}

/** Problems with map.json itself, and the brief's tokens it leaves unmapped. */
function checkMap(map, brief) {
  const problems = [];
  if (!map || typeof map !== 'object' || Array.isArray(map)) return { problems: ['map.json is not a JSON object'], unmapped: [] };
  if (!map.reference || typeof map.reference !== 'string') problems.push('map.json needs "reference" (a string)');
  if ('runner' in map && typeof map.runner !== 'string') problems.push('map.json: "runner" is a command (a string); a new build has none and uses adapter.js');
  const items = Array.isArray(map.items) ? map.items : [];
  if (!items.length) problems.push('map.json needs "items": one per feature the brief names');
  const seen = new Set();
  for (const [i, it] of items.entries()) {
    const where = `items[${i}]${it && it.id ? ` (${it.id})` : ''}`;
    if (!it || typeof it !== 'object') { problems.push(`${where} is not an object`); continue; }
    for (const f of ['id', 'section', 'feature', 'probe']) if (!it[f] || typeof it[f] !== 'string') problems.push(`${where} needs "${f}" (a string)`);
    if (it.id && seen.has(it.id)) problems.push(`${where}: the id ${it.id} is used twice`);
    if (it.id) seen.add(it.id);
    if (typeof it.probe === 'string' && it.probe.trim().length < 1) problems.push(`${where}: "probe" is empty`);
    if ('gen' in it && typeof it.gen !== 'boolean') problems.push(`${where}: "gen" is true or false`);
    if ('rules' in it && (!Array.isArray(it.rules) || it.rules.some((r) => typeof r !== 'string'))) problems.push(`${where}: "rules" is a list of rule ids ("R012")`);
  }
  const notF = Array.isArray(map.notFeatures) ? map.notFeatures : [];
  for (const [i, n] of notF.entries()) {
    if (!n || !n.token || !n.why || !String(n.why).trim()) problems.push(`notFeatures[${i}] needs "token" and a "why"`);
  }
  const probes = items.map((it) => low(it && it.probe)).filter(Boolean);
  const set = new Set(notF.map((n) => low(n && n.token)));
  const unmapped = featureTokens(brief).filter((t) => !set.has(low(t)) && !probes.some((p) => p.includes(low(t))));
  if (unmapped.length) problems.push(`${unmapped.length} token(s) of the brief are not mapped (eccode ref tokens lists them): ${unmapped.slice(0, 40).join('  ')}${unmapped.length > 40 ? '  ...' : ''}`);
  const rules = briefRules(brief);
  const known = new Set(rules.map((r) => r.id));
  const notR = Array.isArray(map.notRules) ? map.notRules : [];
  const covered = new Set();
  for (const it of items) for (const r of (it && Array.isArray(it.rules) ? it.rules : [])) covered.add(String(r).trim().toUpperCase());
  for (const [i, n] of notR.entries()) {
    if (!n || !n.rule || !n.why || !String(n.why).trim()) problems.push(`notRules[${i}] needs "rule" and a "why"`);
    else covered.add(String(n.rule).trim().toUpperCase());
  }
  const unknown = [...covered].filter((r) => !known.has(r));
  if (unknown.length) problems.push(`${unknown.length} rule id(s) the brief does not have (eccode ref rules lists them): ${unknown.slice(0, 20).join(' ')}`);
  const unmappedRules = rules.filter((r) => !covered.has(r.id));
  if (unmappedRules.length) problems.push(`${unmappedRules.length} rule(s) of the brief are in no item's "rules" and not in notRules (eccode ref rules lists them):\n    ${unmappedRules.slice(0, 12).map((r) => `${r.id} ${r.text.slice(0, 110)}`).join('\n    ')}${unmappedRules.length > 12 ? '\n    ...' : ''}`);
  return { problems, unmapped, unmappedRules, rules: rules.length };
}

/** The runner's records, one per case. */
function readRun(file) {
  const out = [];
  const bad = [];
  const dropped = [];
  if (!fs.existsSync(file)) return { records: out, bad: ['no last-run.jsonl (eccode ref run writes it)'], dropped };
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((l, i) => {
    if (!l.trim()) return;
    try {
      const r = JSON.parse(l);
      if (r && typeof r.dropped === 'string') { dropped.push({ file: String(r.file || ''), line: r.line, input: String(r.input || ''), dropped: r.dropped }); return; }
      if (typeof r.input !== 'string' || typeof r.match !== 'boolean') bad.push(`line ${i + 1}: needs "input" (a string) and "match" (true or false)`);
      else out.push({ file: String(r.file || ''), input: r.input, match: r.match, generated: Boolean(r.generated), want: r.want, got: r.got });
    } catch { bad.push(`line ${i + 1}: not JSON`); }
  });
  return { records: out, bad, dropped };
}

/** How many hand and generated cases exercise each item. */
function coverage(items, records) {
  const lowered = records.map((r) => ({ inp: low(r.input), generated: r.generated }));
  const per = {};
  for (const it of items) {
    const p = low(it.probe);
    let hand = 0;
    let gen = 0;
    if (p) for (const r of lowered) if (r.inp.includes(p)) { if (r.generated) gen++; else hand++; }
    per[it.id] = { hand, gen };
  }
  return per;
}

/** A reason that quotes the brief: some text in double quotes, at least quoteMin long, found in the brief. */
function quotesBrief(reason, brief) {
  const b = squash(brief);
  for (const m of String(reason || '').matchAll(/["“]([^"”]+)["”]/g)) {
    const q = squash(m[1]);
    if (q.length >= LIMITS.quoteMin && b.includes(q)) return true;
  }
  return false;
}

/**
 * The gate. Runs the runner (unless run: false), then checks map, coverage and agreement.
 * opts.only: item ids to report coverage for (a tester's share); the other rules still apply unless share is set.
 */
function gate(root, opts = {}) {
  const dir = path.join(root, REF_DIR);
  const problems = [];
  const m = readJsonFile(path.join(dir, 'map.json'));
  if (m.missing) return { problems: [`no ${REF_DIR}/map.json (eccode ref format shows it)`], summary: null };
  if (m.error) return { problems: [`${REF_DIR}/map.json is not JSON: ${m.error}`], summary: null };
  const map = m.value;
  const briefFile = path.join(root, typeof map.brief === 'string' && map.brief ? map.brief : 'PROMPT.md');
  const brief = fs.existsSync(briefFile) ? fs.readFileSync(briefFile, 'utf8') : '';
  if (!brief) problems.push(`the brief is missing: ${path.relative(root, briefFile)} (set "brief" in map.json)`);
  const mapped = checkMap(map, brief);
  problems.push(...mapped.problems);
  if (opts.mapOnly) return { problems, summary: { tokens: featureTokens(brief).length, unmapped: mapped.unmapped.length, rules: mapped.rules, unmappedRules: mapped.unmappedRules.length, items: (map.items || []).length } };

  const runFile = path.join(dir, 'last-run.jsonl');
  let ran = null;
  const refrun = require('./refrun');
  const canRun = refrun.hasAdapter(root) || (typeof map.runner === 'string' && map.runner);
  if (!canRun) problems.push(`no ${REF_DIR}/adapter.js: eccode ref run needs it to run the cases (eccode ref format shows it)`);
  if (opts.run !== false && canRun) {
    // ECCode runs the cases (lib/refrun.js) in a child process: only the asked items' cases with --items.
    const started = Date.now();
    const args = [path.join(__dirname, '..', 'bin', 'eccode.js'), 'ref', 'run'];
    if (opts.only && opts.only.length && refrun.hasAdapter(root)) args.push('--items', opts.only.join(','));
    const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: opts.timeoutMs || 20 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 });
    ran = { status: r.status, signal: r.signal, ms: Date.now() - started, tail: String(r.stdout || r.stderr || '').trim().split('\n').slice(-6).join('\n') };
    let fresh = false;
    try { fresh = fs.statSync(runFile).mtimeMs >= started - 1000; } catch { /* no file */ }
    if (r.error || r.signal) problems.push(`eccode ref run did not finish (${r.error ? r.error.message : r.signal})`);
    else if (r.status !== 0) problems.push(`eccode ref run did not complete (exit ${r.status}):${ran.tail ? `\n  ${ran.tail.replace(/\n/g, '\n  ')}` : ''}`);
    else if (!fresh && !/nothing was run/.test(ran.tail)) problems.push(`the run did not write ${REF_DIR}/last-run.jsonl`);
  }
  const { records, bad, dropped } = readRun(runFile);
  if (bad.length) problems.push(`last-run.jsonl: ${bad.slice(0, 5).join('; ')}${bad.length > 5 ? ` (${bad.length} in all)` : ''}`);
  const items = (Array.isArray(map.items) ? map.items : []).filter((it) => it && it.id && typeof it.probe === 'string');
  const per = coverage(items, records);
  const only = opts.only && opts.only.length ? new Set(opts.only) : null;
  const shown = only ? items.filter((it) => only.has(it.id)) : items;
  const need = (it) => Math.max(LIMITS.handPerItem, Array.isArray(it.rules) ? new Set(it.rules).size : 0);
  const thin = shown.filter((it) => per[it.id].hand < need(it));
  if (thin.length) problems.push(`${thin.length} item(s) with too few hand cases (at least ${LIMITS.handPerItem}, and one per rule the item lists): ${thin.slice(0, 30).map((it) => `${it.id} ${it.probe} (${per[it.id].hand} of ${need(it)})`).join(', ')}${thin.length > 30 ? ', ...' : ''}`);
  const genItems = items.filter((it) => it.gen === true);
  const thinGen = shown.filter((it) => it.gen === true && per[it.id].gen < LIMITS.genPerItem);
  if (thinGen.length) problems.push(`${thinGen.length} "gen" item(s) in fewer than ${LIMITS.genPerItem} generated cases: ${thinGen.slice(0, 30).map((it) => `${it.id} ${it.probe} (${per[it.id].gen})`).join(', ')}${thinGen.length > 30 ? ', ...' : ''}`);
  const generated = records.filter((r) => r.generated);
  const genFiles = new Set(generated.map((r) => r.file)).size;
  if (!only) {
    if (items.length && genItems.length < Math.ceil(items.length * LIMITS.genShare)) problems.push(`${genItems.length} of ${items.length} items are marked "gen": at least ${Math.ceil(items.length * LIMITS.genShare)} are needed (the ones with the widest input space)`);
    if (generated.length < LIMITS.genTotal) problems.push(`${generated.length} generated cases: at least ${LIMITS.genTotal} are needed`);
    if (genFiles < LIMITS.genFiles) problems.push(`generated cases come from ${genFiles} file(s): at least ${LIMITS.genFiles} are needed`);
  }
  const acc = readJsonFile(path.join(dir, 'accepted.json'));
  const accepted = Array.isArray(acc.value) ? acc.value : [];
  if (acc.error) problems.push(`accepted.json is not JSON: ${acc.error}`);
  const okInputs = new Set();
  for (const [i, a] of accepted.entries()) {
    if (!a || typeof a.input !== 'string') { problems.push(`accepted.json[${i}] needs "input"`); continue; }
    if (!quotesBrief(a.reason, brief)) problems.push(`accepted.json[${i}]: the reason must quote the brief word for word, in double quotes (at least ${LIMITS.quoteMin} characters): ${squash(a.input).slice(0, 80)}`);
    else okInputs.add(squash(a.input));
  }
  const mism = records.filter((r) => !r.match);
  const open = mism.filter((r) => !okInputs.has(squash(r.input)));
  const acceptedHit = mism.length - open.length;
  if (open.length) problems.push(`${open.length} case(s) disagree with the reference, for example:\n  ${open.slice(0, 8).map((r) => `${r.file}: ${squash(r.input).slice(0, 140)}`).join('\n  ')}`);
  const maxAcc = Math.max(1, Math.floor(records.length * LIMITS.acceptedShare));
  if (acceptedHit > maxAcc) problems.push(`${acceptedHit} accepted mismatches: at most ${maxAcc} (${LIMITS.acceptedShare * 100}% of the cases)`);
  if (!records.length) problems.push('no case has been run (eccode ref run)');
  const maxDropped = Math.max(1, Math.floor((records.length + dropped.length) * LIMITS.droppedShare));
  if (dropped.length > maxDropped) problems.push(`${dropped.length} dropped case(s): at most ${maxDropped}. The reference cannot answer them; fix or delete them, for example:\n  ${dropped.slice(0, 4).map((d) => `${d.file}${d.line ? `:${d.line}` : ''} (${d.dropped}): ${squash(d.input).slice(0, 100)}`).join('\n  ')}`);
  const summary = {
    cases: records.length,
    hand: records.length - generated.length,
    generated: generated.length,
    genFiles,
    items: items.length,
    genItems: genItems.length,
    mismatches: mism.length,
    accepted: acceptedHit,
    open: open.length,
    dropped: dropped.length,
    rules: mapped.rules,
    ran,
    note: records.length > LIMITS.suiteNote ? `${records.length} cases: 3,000-8,000 run faster and cost less; more cases do not make the gate stricter` : null,
  };
  return { problems, summary, per };
}

/** The inputs accepted.json sets aside with a reason that quotes the brief (squashed, as the gate compares them). */
function acceptedInputs(root) {
  const dir = path.join(root, REF_DIR);
  const map = readJsonFile(path.join(dir, 'map.json')).value || {};
  const briefFile = path.join(root, typeof map.brief === 'string' && map.brief ? map.brief : 'PROMPT.md');
  const brief = fs.existsSync(briefFile) ? fs.readFileSync(briefFile, 'utf8') : '';
  const acc = readJsonFile(path.join(dir, 'accepted.json')).value;
  const ok = new Set();
  for (const a of Array.isArray(acc) ? acc : []) if (a && typeof a.input === 'string' && quotesBrief(a.reason, brief)) ok.add(squash(a.input));
  return ok;
}

/**
 * The items with the most mismatches in the last run (no new run), each with a few examples: what a fixer
 * reads instead of the whole suite. Accepted mismatches are left out. opts.only: item ids; opts.limit: items
 * shown (default 10); opts.examples: examples per item (default 2).
 */
function worst(root, opts = {}) {
  const dir = path.join(root, REF_DIR);
  const m = readJsonFile(path.join(dir, 'map.json'));
  if (!m.value) return { error: `no readable ${REF_DIR}/map.json`, items: [] };
  const read = readRun(path.join(dir, 'last-run.jsonl'));
  if (!read.records.length) return { error: read.bad[0] || 'the runner recorded no case', items: [] };
  const okInputs = acceptedInputs(root);
  let accepted = 0;
  const records = read.records.map((r) => { if (r.match || !okInputs.has(squash(r.input))) return r; accepted++; return { ...r, match: true }; });
  const only = opts.only && opts.only.length ? new Set(opts.only) : null;
  // Each mismatching case counts for one item: the most specific one whose probe it contains (the probe found
  // in the fewest cases), so common probes ("FROM", ",") do not swallow the list.
  const all = (Array.isArray(m.value.items) ? m.value.items : []).filter((it) => it && it.id && typeof it.probe === 'string' && it.probe);
  const lowered = records.map((r) => low(r.input));
  const total = {};
  for (const it of all) { const p = low(it.probe); let n = 0; for (const x of lowered) if (x.includes(p)) n++; total[it.id] = n; }
  const byItem = {};
  for (const [i, r] of records.entries()) {
    if (r.match) continue;
    let best = null;
    for (const it of all) {
      const p = low(it.probe);
      if (!lowered[i].includes(p)) continue;
      if (!best || total[it.id] < total[best.id] || (total[it.id] === total[best.id] && it.probe.length > best.probe.length)) best = it;
    }
    const key = best ? best.id : '(no item)';
    (byItem[key] || (byItem[key] = [])).push(r);
  }
  const ex = (r) => ({ file: r.file, input: squash(r.input).slice(0, 220), want: r.want === undefined ? undefined : squash(String(r.want)).slice(0, 160), got: r.got === undefined ? undefined : squash(String(r.got)).slice(0, 160) });
  const mism = records.filter((r) => !r.match);
  const rows = [];
  for (const [id, hits] of Object.entries(byItem)) {
    const it = all.find((x) => x.id === id) || { id, feature: 'cases no item probe matches', probe: '' };
    if (only && !only.has(id)) continue;
    rows.push({ id, section: it.section, feature: it.feature, probe: it.probe, mismatches: hits.length, cases: total[id] || 0, examples: hits.slice(0, opts.examples === undefined ? 2 : opts.examples).map(ex) });
  }
  rows.sort((a, b) => b.mismatches - a.mismatches);
  const byFile = {};
  for (const r of mism) byFile[r.file] = (byFile[r.file] || 0) + 1;
  return { cases: records.length, mismatches: mism.length, accepted, items: rows.slice(0, opts.limit || 10), itemsWithMismatches: rows.length, byFile };
}

/**
 * Where a reference build stands, from the files on disk (no case is run): {step, name, passed, lines, next}.
 * Steps: 1 the map, 2 the adapter, 3 the builder, 4 the testers, 5 the fix rounds, 6 passed.
 */
function status(root) {
  const refrun = require('./refrun');
  const dir = path.join(root, REF_DIR);
  const first = (p) => String(p).split('\n')[0].slice(0, 220);
  const m = readJsonFile(path.join(dir, 'map.json'));
  if (m.missing || m.error) return { step: 1, name: 'the map', passed: false, lines: [m.error ? `${REF_DIR}/map.json is not JSON: ${m.error}` : `no ${REF_DIR}/map.json yet`], next: 'eccode ref tokens, eccode ref rules, write the map (eccode ref format), then eccode ref check --map-only' };
  const g0 = gate(root, { mapOnly: true });
  if (g0.problems.length) return { step: 1, name: 'the map', passed: false, lines: g0.problems.slice(0, 3).map(first), next: 'fix the map, then eccode ref check --map-only' };
  const map = m.value;
  const legacy = typeof map.runner === 'string' && map.runner;
  if (!refrun.hasAdapter(root)) {
    return { step: 2, name: 'the adapter', passed: false, lines: [legacy ? `this build has its own runner (${map.runner}) and no ${REF_DIR}/adapter.js. ECCode now runs the cases itself: move the runner's reference and comparison code into adapter.js, convert any case files to cases/**/*.jsonl, and remove "runner" from map.json` : `no ${REF_DIR}/adapter.js yet`], next: 'eccode ref format shows the adapter; write it, then check it with eccode ref try \'<a small input>\'' };
  }
  const chk = refrun.checkAdapter(root);
  if (chk.problems && chk.problems.length) return { step: 2, name: 'the adapter', passed: false, lines: chk.problems.slice(0, 3), next: 'fix adapter.js, then check it with eccode ref try \'<a small input>\'' };
  // Only records written by eccode ref run count (it also writes last-run.meta.json): an older runner's
  // last-run.jsonl says nothing about the cases as the adapter runs them.
  const runFile = path.join(dir, 'last-run.jsonl');
  const meta = readJsonFile(path.join(dir, 'last-run.meta.json'));
  const { records, dropped } = meta.value ? readRun(runFile) : { records: [], dropped: [] };
  const { cases } = refrun.listCases(root);
  if (!records.some((r) => r.match)) {
    // No case has ever matched: does the product start at all?
    const r = spawnSync(chk.product[0], chk.product.slice(1), { cwd: root, input: '', encoding: 'utf8', timeout: 15000 });
    const err = `${(r.error && r.error.message) || ''}\n${r.stderr || ''}`;
    if (r.error || (r.status !== 0 && /Cannot find module|No such file or directory|not found|ENOENT/i.test(err))) {
      return { step: 3, name: 'the builder', passed: false, lines: [`the product does not start yet (${chk.product.join(' ')})`], next: 'start one ref-builder agent, in the foreground; it writes the whole product and commits it' };
    }
  }
  if (!cases.length) return { step: 4, name: 'the testers', passed: false, lines: [`no case yet under ${REF_DIR}/cases/`], next: 'start the ref-tester agents (at most 6, at most 4 in one message, in the foreground), each with a share of the items' };
  const seen = new Set([...records, ...dropped].map((r) => r.input));
  const unrun = cases.filter((c) => !seen.has(c.input)).length;
  if (unrun === cases.length) return { step: 4, name: 'the testers', passed: false, lines: [`${cases.length} cases, none run yet${!meta.value && fs.existsSync(runFile) ? ' by eccode ref run (last-run.jsonl is from an older runner)' : ''}`], next: 'eccode ref run, then eccode ref check' };
  if (unrun) return { step: 4, name: 'the testers', passed: false, lines: [`${unrun} of ${cases.length} cases have not been run`], next: 'eccode ref run, then eccode ref check' };
  const g = gate(root, { run: false });
  const cover = g.problems.filter((p) => /too few hand cases|"gen" item|generated cases|marked "gen"|dropped case|no case has been run/.test(p));
  const head = `${g.summary.cases} cases run (${g.summary.generated} generated), ${g.summary.open} mismatch${g.summary.open === 1 ? '' : 'es'}${g.summary.dropped ? `, ${g.summary.dropped} dropped` : ''}`;
  if (cover.length) return { step: 4, name: 'the testers', passed: false, lines: [head, ...cover.slice(0, 3).map(first)], next: 'eccode ref check lists what is thin; start ref-tester agents (in the foreground) for those items, then eccode ref run' };
  if (g.summary.open > 0) {
    const w = worst(root, { limit: 1 });
    return { step: 5, name: 'the fix rounds', passed: false, lines: [`${head}, over ${w.itemsWithMismatches} item(s)`], next: 'eccode ref worst --limit 12, then one ref-fixer agent (in the foreground) on the first group; repeat until eccode ref check passes' };
  }
  if (g.problems.length) return { step: 5, name: 'the gate', passed: false, lines: [head, ...g.problems.slice(0, 3).map(first)], next: 'eccode ref check shows each problem; fix them' };
  if (meta.value.full === false) return { step: 5, name: 'the fix rounds', passed: false, lines: [`${head}, but the last run covered only part of the suite`], next: 'eccode ref check (it runs every case); a fix can break a case that passed before' };
  return { step: 6, name: 'passed', passed: true, lines: [`${head}: the gate passes on the last run`], next: 'the second round if it is not done (2-3 fresh testers, then fixers), then the report' };
}

/**
 * Doubts about the reference (.eccode/ref/doubts.json, PROTOCOL A98). The adapter is written once, by the
 * mapper, and a fixer may not touch it. A98's mapper wrote a reference side that answered 0 changed rows for
 * every write: 4,405 of 4,987 mismatches came from that alone, every fixer saw it, and none could act. So a
 * fixer that finds the reference's own answer against the brief's words records one input here, with those
 * words; `eccode ref next` sends the mapper, who repairs the adapter or keeps it, and says which, with the
 * brief's words again. [{"input", "reason", "answer"}]; a doubt without an answer is open.
 */
const DOUBTS = 'doubts.json';
function briefText(root) {
  const map = readJsonFile(path.join(root, REF_DIR, 'map.json')).value || {};
  const briefFile = path.join(root, typeof map.brief === 'string' && map.brief ? map.brief : 'PROMPT.md');
  return fs.existsSync(briefFile) ? fs.readFileSync(briefFile, 'utf8') : '';
}
function readDoubts(root) {
  const v = readJsonFile(path.join(root, REF_DIR, DOUBTS)).value;
  return (Array.isArray(v) ? v : []).filter((d) => d && typeof d.input === 'string');
}
function writeDoubts(root, list) {
  fs.mkdirSync(path.join(root, REF_DIR), { recursive: true });
  fs.writeFileSync(path.join(root, REF_DIR, DOUBTS), JSON.stringify(list, null, 1) + '\n');
}
const quoteRule = `quote the brief word for word, in double quotes (at least ${LIMITS.quoteMin} characters)`;
/** A fixer's doubt: one input whose reference answer breaks the brief's words. Resolves {ok, lines}. */
function addDoubt(root, input, reason) {
  const inp = String(input || '');
  if (!squash(inp) || !squash(reason || '')) return { ok: false, lines: ["Usage: eccode ref doubt '<one input that shows it>' --reason '<what is wrong with the reference's answer; quote the brief word for word in double quotes>'"] };
  if (!quotesBrief(reason, briefText(root))) return { ok: false, lines: [`Not recorded: the reason must ${quoteRule}: the words that the reference's answer breaks.`] };
  const list = readDoubts(root);
  const open = list.filter((d) => !d.answer).length;
  if (list.some((d) => squash(d.input) === squash(inp))) return { ok: true, lines: ['This input is already recorded as a doubt (eccode ref doubts). Go on with your other mismatches.'] };
  if (open >= LIMITS.doubtsOpen) return { ok: true, lines: [`${open} doubts already wait for the mapper (eccode ref doubts). Go on with your other mismatches.`] };
  if (list.length >= LIMITS.doubts) return { ok: false, lines: [`Not recorded: ${list.length} doubts were recorded in this build, the most allowed. Say what you found in your report.`] };
  list.push({ input: inp, reason: squash(reason), answer: null });
  writeDoubts(root, list);
  return { ok: true, lines: [`Recorded as doubt ${list.length}. ECCode sends the mapper to check the reference. Change nothing for this cause: not the product, not the cases, not the adapter. Go on with your other mismatches and name the doubt in your report.`] };
}
/** The mapper's answer to doubt n (from 1): "fixed: ..." or "kept: ...", with the brief's words. */
function answerDoubt(root, n, answer) {
  const usage = `Usage: eccode ref answer <n> 'fixed: <what you changed in the adapter>' | 'kept: <why the reference's answer is right>'; ${quoteRule}`;
  const list = readDoubts(root);
  const d = /^\d+$/.test(String(n)) ? list[Number(n) - 1] : null;
  const a = squash(answer || '');
  if (!d) return { ok: false, lines: [`No doubt ${n === undefined ? '' : n} (eccode ref doubts lists them).`, usage] };
  if (!/^(fixed|kept):\s*\S/.test(a)) return { ok: false, lines: [usage] };
  if (!quotesBrief(a, briefText(root))) return { ok: false, lines: [`Not recorded: the answer must ${quoteRule}.`] };
  d.answer = a;
  writeDoubts(root, list);
  const left = list.filter((x) => !x.answer).length;
  return { ok: true, lines: [`Doubt ${n} is answered (${a.split(':')[0]}). ${left ? `${left} still open.` : 'No doubt is open.'}`] };
}
/** `eccode ref doubts`: every doubt, with its number, its state and the mapper's answer. */
function doubtLines(root) {
  const list = readDoubts(root);
  if (!list.length) return ['No doubt about the reference is recorded.'];
  const lines = [`${list.length} doubt(s) about the reference, ${list.filter((d) => !d.answer).length} open:`];
  list.forEach((d, i) => {
    lines.push(`${i + 1}. [${d.answer ? String(d.answer).split(':')[0] : 'open'}] input: ${squash(d.input).slice(0, 400)}`, `   reason: ${squash(d.reason || '').slice(0, 500)}`);
    if (d.answer) lines.push(`   answer: ${squash(d.answer).slice(0, 500)}`);
  });
  return lines;
}

module.exports = { REF_DIR, LIMITS, FORMAT, featureTokens, briefRules, checkMap, readRun, coverage, quotesBrief, acceptedInputs, gate, worst, status, readDoubts, addDoubt, answerDoubt, doubtLines };

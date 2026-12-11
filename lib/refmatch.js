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
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const REF_DIR = '.eccode/ref';
const LIMITS = { handPerItem: 3, genPerItem: 20, genShare: 0.25, genTotal: 2000, genFiles: 3, acceptedShare: 0.01, quoteMin: 12, suiteNote: 10000 };

const FORMAT = `Files of the reference-match gate (all under ${REF_DIR}/):
map.json:
  {"brief": "PROMPT.md", "reference": "<what decides the behaviour, and how the runner calls it>",
   "runner": "<command run from the repository root; it runs every case file and writes ${REF_DIR}/last-run.jsonl>",
   "items": [{"id": "I1", "section": "<the brief's part>", "feature": "<what it is>", "probe": "<literal a case using it contains>", "gen": true, "rules": ["R012", "R013"]}],
   "notFeatures": [{"token": "<a token of eccode ref tokens>", "why": "<why it is not a feature to test: an example value, out of scope as the brief says, ...>"}],
   "notRules": [{"rule": "R001", "why": "<why no case can test it: about the build, not the product's behaviour; out of scope as the brief says; ...>"}]}
last-run.jsonl (the runner writes it on every run; one JSON line per case):
  {"file": "<case file>", "input": "<the case's text>", "match": true|false, "generated": true|false, "want": "<reference's answer, short>", "got": "<product's answer, short>"}
  "want" and "got" are optional; with them, eccode ref worst shows both answers.
  A case is one comparison: one input, run by the product and by the reference, compared by the brief's rule.
  "generated" is true for cases written by a generator. A product that crashes or is missing is a mismatch, not a runner error.
accepted.json (optional): [{"input": "<a mismatching case's input, exactly>", "reason": "<why; it quotes the brief word for word in double quotes>"}]
The gate (eccode ref check) passes when:
- every token of "eccode ref tokens" is an item's probe (or inside one) or is in notFeatures with a reason;
- every rule of "eccode ref rules" (each sentence of the brief) is in an item's "rules" or in notRules with a reason;
- every item is in at least ${LIMITS.handPerItem} hand-written cases, and in at least one per rule it lists (its probe appears in the case's input);
- at least ${LIMITS.genShare * 100}% of the items have "gen": true, and each of those is in at least ${LIMITS.genPerItem} generated cases;
- there are at least ${LIMITS.genTotal} generated cases, from at least ${LIMITS.genFiles} case files;
- no case mismatches, except accepted ones (at most ${LIMITS.acceptedShare * 100}% of the cases), each with a reason quoting the brief.`;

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
  for (const f of ['reference', 'runner']) if (!map[f] || typeof map[f] !== 'string') problems.push(`map.json needs "${f}" (a string)`);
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
  if (!fs.existsSync(file)) return { records: out, bad: ['no last-run.jsonl'] };
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((l, i) => {
    if (!l.trim()) return;
    try {
      const r = JSON.parse(l);
      if (typeof r.input !== 'string' || typeof r.match !== 'boolean') bad.push(`line ${i + 1}: needs "input" (a string) and "match" (true or false)`);
      else out.push({ file: String(r.file || ''), input: r.input, match: r.match, generated: Boolean(r.generated), want: r.want, got: r.got });
    } catch { bad.push(`line ${i + 1}: not JSON`); }
  });
  return { records: out, bad };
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
  if (opts.run !== false && typeof map.runner === 'string' && map.runner) {
    const started = Date.now();
    const r = spawnSync('sh', ['-c', map.runner], { cwd: root, encoding: 'utf8', timeout: opts.timeoutMs || 30 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 });
    ran = { status: r.status, signal: r.signal, ms: Date.now() - started, tail: String(r.stderr || r.stdout || '').trim().split('\n').slice(-5).join('\n') };
    if (r.error || r.signal) problems.push(`the runner did not finish (${r.error ? r.error.message : r.signal}): ${map.runner}`);
    let fresh = false;
    try { fresh = fs.statSync(runFile).mtimeMs >= started - 1000; } catch { /* no file */ }
    if (!fresh) problems.push(`the runner did not write ${REF_DIR}/last-run.jsonl (exit ${r.status}): ${map.runner}${ran.tail ? `\n  ${ran.tail.replace(/\n/g, '\n  ')}` : ''}`);
  }
  const { records, bad } = readRun(runFile);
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
  if (!records.length) problems.push('the runner recorded no case');
  const summary = {
    cases: records.length,
    hand: records.length - generated.length,
    generated: generated.length,
    genFiles,
    items: items.length,
    genItems: genItems.length,
    mismatches: mism.length,
    accepted: acceptedHit,
    rules: mapped.rules,
    ran,
    note: records.length > LIMITS.suiteNote ? `${records.length} cases: 3,000-8,000 run faster and cost less; more cases do not make the gate stricter` : null,
  };
  return { problems, summary, per };
}

/**
 * The items with the most mismatches in the last run (no new run), each with a few examples: what a fixer
 * reads instead of the whole suite. opts.only: item ids; opts.limit: items shown (default 10).
 */
function worst(root, opts = {}) {
  const dir = path.join(root, REF_DIR);
  const m = readJsonFile(path.join(dir, 'map.json'));
  if (!m.value) return { error: `no readable ${REF_DIR}/map.json`, items: [] };
  const { records, bad } = readRun(path.join(dir, 'last-run.jsonl'));
  if (!records.length) return { error: bad[0] || 'the runner recorded no case', items: [] };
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
    rows.push({ id, feature: it.feature, probe: it.probe, mismatches: hits.length, cases: total[id] || 0, examples: hits.slice(0, opts.examples || 2).map(ex) });
  }
  rows.sort((a, b) => b.mismatches - a.mismatches);
  const byFile = {};
  for (const r of mism) byFile[r.file] = (byFile[r.file] || 0) + 1;
  return { cases: records.length, mismatches: mism.length, items: rows.slice(0, opts.limit || 10), itemsWithMismatches: rows.length, byFile };
}

module.exports = { REF_DIR, LIMITS, FORMAT, featureTokens, briefRules, checkMap, readRun, coverage, quotesBrief, gate, worst };

'use strict';
/**
 * The vet of the reference (/eccode:ref-build, PROTOCOL A102): before the builder starts, an independent
 * agent (ref-vetter) checks the adapter's reference side against the brief on sample cases.
 *
 * Why: A98's mapper wrote a reference side that answered 0 changed rows for every write. The brief asked for
 * the real count. Every case with a write became a mismatch no fixer could clear, and the build failed. The
 * mapper had checked its adapter on one usual input and one error. A second agent, who did not write the
 * adapter, writes the answer the brief demands for each sample input before seeing the reference's answer; a
 * disagreement goes to the mapper as a doubt (lib/refmatch.js). The build waits until every disagreement is
 * explained: the adapter repaired ("fixed: ...") or its answer shown right ("kept: ..."), each quoting the brief.
 *
 * File: .eccode/ref/vet.json
 *   {adapter: "<sha256 of adapter.js when the answers were taken>",
 *    cases: [{input, expect, quote, want?, dropped?, verdict?: "agree"|"disagree", why?}]}
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const ref = require('./refmatch');
const refrun = require('./refrun');

const VET = 'vet.json';
const LIMITS = { cases: 20, maxCases: 40, quotes: 5 };
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const file = (root) => path.join(root, ref.REF_DIR, VET);

function read(root) {
  let v = null;
  try { v = JSON.parse(fs.readFileSync(file(root), 'utf8')); } catch (e) { v = null; }
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  o.cases = Array.isArray(o.cases) ? o.cases.filter((c) => c && typeof c.input === 'string') : [];
  return o;
}
function write(root, v) {
  fs.mkdirSync(path.join(root, ref.REF_DIR), { recursive: true });
  fs.writeFileSync(file(root), JSON.stringify(v, null, 1) + '\n');
}
function adapterSha(root) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, ref.REF_DIR, 'adapter.js'))).digest('hex'); } catch (e) { return null; }
}
const quoteRule = `quote the brief word for word, in double quotes (at least ${ref.LIMITS.quoteMin} characters)`;

/** The vetter adds one sample: an input and the answer the brief demands for it, with the brief's words. */
function add(root, input, expect, quote) {
  const usage = `Usage: eccode ref vet add '<input>' --expect '<the answer the brief demands, in words or exactly>' --quote '<the brief's words that fix it; ${quoteRule}>'`;
  // An empty input is a fair sample: briefs name it as an edge (A102 replay: the vetter could not add one).
  if (typeof input !== 'string' || !squash(expect) || !squash(quote)) return { ok: false, lines: [usage] };
  if (!ref.quotesBrief(quote, briefOf(root))) return { ok: false, lines: [`Not recorded: --quote must ${quoteRule}.`] };
  const v = read(root);
  if (v.cases.some((c) => c.input === input)) return { ok: false, lines: ['This input is already a sample (eccode ref vet lists them).'] };
  if (v.cases.length >= LIMITS.maxCases) return { ok: false, lines: [`Not recorded: ${LIMITS.maxCases} samples is the most.`] };
  v.cases.push({ input: String(input), expect: squash(expect), quote: squash(quote) });
  write(root, v);
  return { ok: true, lines: [`Sample ${v.cases.length} recorded.${v.cases.length < LIMITS.cases ? ` ${LIMITS.cases - v.cases.length} more needed.` : ' Now: eccode ref vet run.'}`] };
}

/** ECCode asks the reference for every sample (the adapter's reference() only; the product is not judged). */
async function run(root) {
  const v = read(root);
  if (!v.cases.length) return { ok: false, lines: ['No sample yet: eccode ref vet add.'] };
  const chk = refrun.checkAdapter(root);
  if (chk.problems && chk.problems.length) return { ok: false, lines: chk.problems };
  const { records } = await refrun.runCases(root, v.cases.map((c, i) => ({ file: '(vet)', line: i + 1, input: c.input, generated: false })), { timeoutMs: chk.timeoutMs || refrun.DEFAULTS.timeoutMs, keep: 1500, workers: 2 });
  const sha = adapterSha(root);
  records.forEach((r, i) => {
    const c = v.cases[i];
    const before = c.want;
    if (r.dropped) { c.dropped = r.dropped; delete c.want; } else { c.want = r.want; delete c.dropped; }
    // A verdict holds only for the answer it judged: a repaired adapter that changed this answer is judged again.
    if (before !== c.want) { delete c.verdict; delete c.why; }
  });
  v.adapter = sha;
  write(root, v);
  return { ok: true, lines: [`The reference answered ${records.filter((r) => !r.dropped).length} of ${records.length} samples${records.some((r) => r.dropped) ? ` (${records.filter((r) => r.dropped).length} dropped: it cannot answer them)` : ''}.`, ...lines(root)] };
}

/** The vetter's verdict on sample n: agree, or disagree with the brief's words (a disagreement is a doubt). */
function judge(root, n, verdict, why) {
  const v = read(root);
  const c = /^\d+$/.test(String(n)) ? v.cases[Number(n) - 1] : null;
  const usage = `Usage: eccode ref vet judge <n> agree | eccode ref vet judge <n> disagree --why '<what is wrong in the reference's answer; ${quoteRule}>'`;
  if (!c) return { ok: false, lines: [`No sample ${n === undefined ? '' : n}.`, usage] };
  if (c.want === undefined) return { ok: false, lines: ['The reference has not answered this sample yet: eccode ref vet run.'] };
  if (verdict === 'agree') { c.verdict = 'agree'; delete c.why; write(root, v); return { ok: true, lines: [`Sample ${n}: agree.`] }; }
  if (verdict !== 'disagree') return { ok: false, lines: [usage] };
  if (!ref.quotesBrief(why, briefOf(root))) return { ok: false, lines: [`Not recorded: --why must ${quoteRule}.`] };
  c.verdict = 'disagree';
  c.why = squash(why);
  write(root, v);
  const d = ref.addDoubt(root, c.input, `Vet sample ${n}: ${c.why}`);
  return { ok: true, lines: [`Sample ${n}: disagree. ${d.lines[0]}`] };
}

function briefOf(root) {
  let map = null;
  try { map = JSON.parse(fs.readFileSync(path.join(root, ref.REF_DIR, 'map.json'), 'utf8')); } catch (e) { map = null; }
  const f = path.join(root, map && typeof map.brief === 'string' && map.brief ? map.brief : 'PROMPT.md');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
}

/**
 * Where the vet stands: {passed, need, lines}. need: "samples" (the vetter writes more), "run" (ECCode asks the
 * reference), "judge" (the vetter judges), "doubts" (the mapper answers), "explain" (a disagreement whose doubt
 * cannot be recorded: the build is refused), null when passed.
 */
function status(root) {
  const v = read(root);
  const out = (passed, need, extra) => ({ passed, need, lines: [`vet of the reference: ${v.cases.length} samples, ${v.cases.filter((c) => c.verdict === 'agree').length} agree, ${v.cases.filter((c) => c.verdict === 'disagree').length} disagree`, ...extra] });
  const quotes = new Set(v.cases.map((c) => c.quote)).size;
  if (v.cases.length < LIMITS.cases || quotes < LIMITS.quotes) return out(false, 'samples', [`  needs at least ${LIMITS.cases} samples quoting at least ${LIMITS.quotes} different parts of the brief (now ${v.cases.length} samples, ${quotes} quotes)`]);
  if (v.adapter !== adapterSha(root) || v.cases.some((c) => c.want === undefined && !c.dropped)) return out(false, 'run', ['  the reference has not answered every sample with the adapter as it is now']);
  const dropped = v.cases.filter((c) => c.dropped).length;
  if (dropped) return out(false, 'samples', [`  ${dropped} sample(s) the reference cannot answer: replace them (a sample must be one the reference answers at once)`]);
  if (v.cases.some((c) => !c.verdict)) return out(false, 'judge', [`  ${v.cases.filter((c) => !c.verdict).length} sample(s) not judged yet`]);
  const doubts = ref.readDoubts(root);
  const doubtOf = (c) => doubts.find((d) => squash(d.input) === squash(c.input));
  const bad = v.cases.filter((c) => c.verdict === 'disagree');
  const open = bad.filter((c) => { const d = doubtOf(c); return d && !d.answer; });
  const lost = bad.filter((c) => !doubtOf(c));
  // A "fixed" answer changes adapter.js, so the samples are run again and a changed answer is judged again
  // (run). A disagreement still standing after that is explained only by a "kept" answer.
  const unexplained = bad.filter((c) => { const d = doubtOf(c); return d && d.answer && !/^kept:/.test(d.answer); });
  if (open.length) return out(false, 'doubts', [`  ${open.length} disagreement(s) wait for the mapper (eccode ref doubts)`]);
  if (lost.length || unexplained.length) return out(false, 'explain', [`  ${lost.length + unexplained.length} disagreement(s) with no answer that explains them: the build is refused until the adapter is repaired or the vetter's verdict is changed`]);
  return out(true, null, bad.length ? [`  ${bad.length} disagreement(s) explained by the mapper ("kept", quoting the brief)`] : []);
}

function lines(root) {
  const v = read(root);
  const st = status(root);
  const rows = v.cases.map((c, i) => `${i + 1}. [${c.verdict || (c.dropped ? 'dropped' : c.want === undefined ? 'not run' : 'to judge')}] input: ${squash(c.input).slice(0, 200)}\n   brief demands: ${c.expect.slice(0, 200)}\n   reference: ${c.dropped ? `(dropped: ${c.dropped})` : c.want === undefined ? '(not run)' : String(c.want).slice(0, 300)}`);
  return [...st.lines, ...rows, st.passed ? 'The vet passes.' : `Next: ${({ samples: 'eccode ref vet add (from the brief alone)', run: 'eccode ref vet run', judge: 'eccode ref vet judge <n> agree|disagree', doubts: 'the mapper answers the doubts (eccode ref next sends it)', explain: 'the build is refused: eccode ref doubts shows the disagreements' })[st.need]}`];
}

module.exports = { VET, LIMITS, read, add, run, judge, status, lines, adapterSha };

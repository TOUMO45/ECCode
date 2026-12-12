'use strict';
/**
 * The coordinator's driver for the reference-match path (/eccode:ref-build, PROTOCOL A97).
 *
 * `eccode ref next` prints the one thing to do now: the agents to start and the line to give each. Why: a
 * coordinator's whole context is paid again after every agent it starts. A96's coordinator wrote the map, read
 * the listings, split the items among the testers and chose each fix group itself; its context reached 238K
 * tokens and cost more than the builder. Here the split of the items into shares, the choice of the next items
 * to fix, the count of tries and the second round are made in code, from the files on disk, so the coordinator
 * holds a few lines per step and no part of the brief.
 *
 * State: .eccode/ref/next.json
 *   {brief, asks: {<key>: {n, stamp, prints}}, items: {<id>: {count, fails, asked, pending, at}},
 *    round2: {shares, cases, done}, report: {asked}, done}
 */
const fs = require('fs');
const path = require('path');
const ref = require('./refmatch');
const refrun = require('./refrun');
const vet = require('./refvet');

const STATE = 'next.json';
const REPORT = 'ref-build-report.md';
const NAMES = 'ABCDEF';
// shares: testers in round 1; perMessage: agents started at once; group*: one fixer's load; fails: fixers an
// item may defeat before it is set aside; reprints: times one ask is shown again while nothing changed on disk.
// repairs: times in a row the mapper is sent to check the reference after a fixer's doubt (lib/refmatch.js)
// without answering one; repairsTotal: times in one build.
const LIMITS = { shares: 6, shareItems: 25, perMessage: 4, groupItems: 10, groupCases: 40, fails: 2, reprints: 2, mapper: 4, builder: 3, tester: 3, extra: 2, fixers: 60, round2Shares: 3, round2: 2, repairs: 3, repairsTotal: 8, vetter: 3 };

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; } };
const stateFile = (root) => path.join(root, ref.REF_DIR, STATE);

function readState(root) {
  const s = readJson(stateFile(root));
  const o = s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  o.asks = o.asks && typeof o.asks === 'object' ? o.asks : {};
  o.items = o.items && typeof o.items === 'object' ? o.items : {};
  return o;
}
function writeState(root, state) {
  try {
    fs.mkdirSync(path.join(root, ref.REF_DIR), { recursive: true });
    fs.writeFileSync(stateFile(root), JSON.stringify(state, null, 1) + '\n');
  } catch (e) { /* the next call works from the files again */ }
}

/** The brief's file: the one given with --brief, else the map's, else PROMPT.md or BRIEF.md if there. */
function briefOf(root, state) {
  if (state.brief && fs.existsSync(path.join(root, state.brief))) return state.brief;
  const map = readJson(path.join(root, ref.REF_DIR, 'map.json'));
  if (map && typeof map.brief === 'string' && map.brief && fs.existsSync(path.join(root, map.brief))) return map.brief;
  for (const f of ['PROMPT.md', 'BRIEF.md']) if (fs.existsSync(path.join(root, f))) return f;
  return null;
}

/**
 * The testers' shares: the map's items in order, in at most 6 shares of about equal size (A, B, ...). A
 * section stays in one share unless it is larger than a share. The same map always gives the same shares.
 */
function shares(map) {
  const items = (map && Array.isArray(map.items) ? map.items : []).filter((it) => it && it.id);
  if (!items.length) return [];
  const n = Math.min(LIMITS.shares, Math.max(1, Math.ceil(items.length / LIMITS.shareItems)));
  const target = Math.ceil(items.length / n);
  const pieces = [];
  for (const it of items) {
    const sec = String(it.section || '');
    const last = pieces[pieces.length - 1];
    if (last && last.section === sec && last.items.length < target) last.items.push(it);
    else pieces.push({ section: sec, items: [it] });
  }
  const out = [[]];
  for (const p of pieces) {
    const cur = out[out.length - 1];
    if (cur.length && out.length < n && cur.length + p.items.length / 2 > target) out.push([]);
    out[out.length - 1].push(...p.items);
  }
  return out.map((its, i) => ({ name: NAMES[i], items: its }));
}

/** The item ids of a share ("A".."F"); null when the map has no such share. */
function shareItems(root, name) {
  const s = shares(readJson(path.join(root, ref.REF_DIR, 'map.json'))).find((x) => x.name === String(name || '').toUpperCase());
  return s ? s.items.map((it) => it.id) : null;
}

/** `eccode ref share [A]`: a tester's items, with the text of the brief's rules they list. */
function shareText(root, name) {
  const map = readJson(path.join(root, ref.REF_DIR, 'map.json'));
  const all = shares(map);
  if (!all.length) return { ok: false, lines: [`no item in ${ref.REF_DIR}/map.json yet`] };
  const span = (s) => `${s.items[0].id}..${s.items[s.items.length - 1].id}`;
  if (!name || name === true) return { ok: true, lines: all.map((s) => `Share ${s.name}: ${s.items.length} items (${span(s)}), ${s.items.filter((it) => it.gen === true).length} gen; sections: ${[...new Set(s.items.map((it) => it.section))].join('; ').slice(0, 200)}`) };
  const s = all.find((x) => x.name === String(name).toUpperCase());
  if (!s) return { ok: false, lines: [`no share ${name}: the shares are ${all.map((x) => x.name).join(', ')}`] };
  const briefFile = path.join(root, (map && typeof map.brief === 'string' && map.brief) || 'PROMPT.md');
  const rules = fs.existsSync(briefFile) ? ref.briefRules(fs.readFileSync(briefFile, 'utf8')) : [];
  const want = new Set(s.items.flatMap((it) => (Array.isArray(it.rules) ? it.rules : [])));
  const lines = [`Share ${s.name}: ${s.items.length} items (${span(s)}). One line per item: id [section] feature | probe | gen | rules`];
  for (const it of s.items) lines.push(`${it.id} [${it.section || ''}] ${it.feature || ''} | probe ${JSON.stringify(String(it.probe || ''))}${it.gen === true ? ' | gen' : ''}${Array.isArray(it.rules) && it.rules.length ? ` | ${it.rules.join(',')}` : ''}`);
  const mine = rules.filter((r) => want.has(r.id));
  if (mine.length) lines.push(`The ${mine.length} rules of the brief these items test (one hand case each, for the rule's exact words):`, ...mine.map((r) => `${r.id} [${r.section || 'top'}] ${r.text}`));
  lines.push(`Check this share: eccode ref check --share ${s.name} | tail -20   (run only its cases: eccode ref run --share ${s.name} | tail -8)`);
  return { ok: true, lines };
}

/**
 * One ask (an agent started for a job) and how many times it was made. While nothing changed on disk (the
 * same stamp) the same ask is shown again without counting, at most LIMITS.reprints times: a coordinator that
 * runs `eccode ref next` twice gets the same answer, and an agent that changed nothing counts as a try.
 */
function ask(state, key, stamp) {
  const a = state.asks[key] || (state.asks[key] = { n: 0, stamp: null, prints: 0 });
  if (a.n > 0 && a.stamp === stamp && a.prints < LIMITS.reprints) { a.prints++; return a.n; }
  a.n++; a.stamp = stamp; a.prints = 0;
  return a.n;
}
const asked = (state, key) => (state.asks[key] ? state.asks[key].n : 0);
/** ask(), or 0 when the job was already asked `max` times (a repeat of the last ask is still shown). */
function tryAsk(state, key, stamp, max) {
  const a = state.asks[key];
  const repeat = a && a.n > 0 && a.stamp === stamp && a.prints < LIMITS.reprints;
  if (!repeat && a && a.n >= max) return 0;
  return ask(state, key, stamp);
}

/** The build is over: `eccode ref next` said so, or it asked for the report and the report is there. */
function finished(root, state = readState(root)) {
  if (state.done === true) return true;
  return Boolean(state.report && state.report.asked && fs.existsSync(path.join(root, ref.REF_DIR, REPORT)));
}

/** Does the last whole run still hold? Not when files changed since, or when it covered part of the suite. */
function stale(root) {
  const meta = readJson(path.join(root, ref.REF_DIR, 'last-run.meta.json'));
  if (!meta || meta.full !== true || !meta.tree) return true;
  return meta.tree !== refrun.treeStamp(root);
}

/** The sections the builder's checklist in DESIGN.md still lists as not done ("- [ ] ..."). */
function unticked(root) {
  try { return (fs.readFileSync(path.join(root, 'DESIGN.md'), 'utf8').match(/^[ \t]*[-*][ \t]+\[ \][ \t]+\S/gm) || []).length; } catch (e) { return 0; }
}

function render(st, agents, todo) {
  const lines = [`Step ${st.step} of 6: ${st.name}${st.passed ? '' : ' (not passed)'}`, ...st.lines.map((l) => `  ${l}`)];
  if (agents.length) {
    lines.push(agents.length === 1
      ? 'Do this now: start 1 agent in the foreground (Agent tool, run_in_background: false). Its whole prompt is the text after the arrow:'
      : `Do this now: start these ${agents.length} agents in ONE message, in the foreground (Agent tool, run_in_background: false). Each one's whole prompt is the text after its arrow:`);
    for (const a of agents) lines.push(`  ${a.type} -> ${a.prompt}`);
    lines.push('Add nothing to a prompt and do none of this work yourself. When every agent has replied, run `eccode ref next` again (Bash timeout 600000).');
  }
  return lines.concat(todo || []);
}

/**
 * What to do now. Runs the cases first when the last whole run no longer holds. Resolves
 * {kind, step, name, passed, done, agents: [{type, prompt}], lines}; kind: brief | vetter | mapper | builder |
 * testers | fixer | round2 | report | done. opts.brief: the brief's file (the first call).
 */
async function next(root, opts = {}) {
  const state = readState(root);
  if (opts.brief && opts.brief !== true) state.brief = String(opts.brief);
  const brief = briefOf(root, state);
  let st = ref.status(root);
  const reply = (kind, agents, todo) => {
    writeState(root, state);
    return { kind, step: st.step, name: st.name, passed: st.passed, done: kind === 'done', agents, lines: render(st, agents, todo) };
  };
  if (finished(root, state)) {
    state.done = true;
    return reply('done', [], [`Done: the report is written${st.passed ? ' and the gate passes' : '; the gate does not pass, and the report says what is left'}. End your turn now with one line.`]);
  }
  if (!brief) return reply('brief', [], ['The brief\'s file is not known. Run: eccode ref next --brief <the file that holds the brief>']);
  const B = ` Brief: ${brief}.`;
  const stamp = refrun.treeStamp(root) || `t${Date.now()}`;
  const report = (why) => {
    state.report = { asked: true };
    const g = st.step >= 4 ? ref.gate(root, { run: false }) : null;
    const s = g && g.summary && 'cases' in g.summary ? g.summary : null;
    const chk = refrun.hasAdapter(root) ? refrun.checkAdapter(root) : {};
    return reply('report', [], [
      ...(why ? [`  ${why}`] : []),
      `Do this now: write ${ref.REF_DIR}/${REPORT} yourself, at most 30 lines, from these facts and nothing else:`,
      `  the gate: ${st.passed ? 'PASSES' : 'FAILS'}${s ? `: ${s.cases} cases (${s.hand} hand, ${s.generated} generated), ${s.items} items, ${s.open} open mismatches, ${s.accepted} accepted, ${s.dropped} dropped` : ''}`,
      ...(st.passed ? [] : st.lines.slice(0, 3).map((l) => `  left: ${l}`)),
      `  the product's command: ${Array.isArray(chk.product) ? chk.product.join(' ') : '(no adapter yet)'}; README.md says how to run it`,
      '  run the cases: eccode ref run; the gate: eccode ref check',
      `  accepted mismatches are in ${ref.REF_DIR}/accepted.json, each with the brief's words; the cases cover only what the map lists`,
      ...(() => {
        const ds = ref.readDoubts(root);
        if (!ds.length) return [];
        const n = (re) => ds.filter((d) => re.test(String(d.answer || ''))).length;
        return [`  doubts about the reference (eccode ref doubts): ${ds.length}; the adapter was repaired for ${n(/^fixed:/)}, kept for ${n(/^kept:/)}, ${ds.filter((d) => !d.answer).length} not answered`];
      })(),
      'Then run `eccode ref next` once more.',
    ]);
  };
  // A stop the lead asked for and ECCode accepted (eccode ref stop): the report, then the end.
  if (state.stopRequest && state.stopRequest.accepted) return report(`stopped at the lead's request, accepted by ECCode: ${state.stopRequest.reason}`);
  // Steps 1-3: the map and the adapter (one mapper), then the product (one builder).
  const early = () => {
    if (st.step <= 2) {
      const n = tryAsk(state, 'mapper', stamp, LIMITS.mapper);
      if (!n) return report(`the map and the adapter are not right after ${LIMITS.mapper} mapper agents`);
      const job = st.step === 2 ? 'The map is done: write the adapter.' : n === 1 ? 'Write the map and the adapter.' : 'Go on with the map and the adapter (eccode ref check --map-only | tail -20 says what the map lacks).';
      return reply('mapper', [{ type: 'ref-mapper', prompt: `${job}${B}` }]);
    }
    if (st.step === 3) {
      const n = tryAsk(state, 'builder', stamp, LIMITS.builder);
      if (!n) return report(`the product does not start after ${LIMITS.builder} builder agents`);
      return reply('builder', [{ type: 'ref-builder', prompt: `${n === 1 ? 'Build the whole product.' : 'Go on with the product: it does not start yet. Read DESIGN.md and git log first.'}${B}` }]);
    }
    return null;
  };
  // The vet of the reference (PROTOCOL A102): before the first builder starts, an independent vetter checks the
  // adapter's reference side on sample cases written from the brief alone. A disagreement is a doubt for the
  // mapper; the builder waits until each one is explained (repaired, or kept with the brief's words).
  if (st.step === 3 && !asked(state, 'builder')) {
    let vs = vet.status(root);
    if (vs.need === 'run') { await vet.run(root); vs = vet.status(root); }
    if (!vs.passed) {
      const left = vs.lines.slice(1).map((l) => l.trim()).join('; ');
      if (vs.need === 'samples' || vs.need === 'judge') {
        const n = tryAsk(state, 'vetter', `${stamp}:${vs.need}`, LIMITS.vetter);
        if (!n) return report(`the build is refused: the reference is not vetted after ${LIMITS.vetter} vetter agents (${left})`);
        return reply('vetter', [{ type: 'ref-vetter', prompt: `${!vet.read(root).cases.length ? 'Vet the reference.' : `Go on vetting the reference: ${left}.`}${B}` }]);
      }
      if (vs.need === 'doubts') {
        const n = tryAsk(state, 'mapper-vet', `${stamp}:${ref.readDoubts(root).length}`, LIMITS.repairs);
        if (!n) return report(`the build is refused: the mapper did not answer the vetter's disagreements (${left})`);
        return reply('mapper', [{ type: 'ref-mapper', prompt: `Check the reference: the vetter disagrees with its answers (eccode ref doubts lists them; eccode ref vet shows the samples).${B}` }]);
      }
      // need "explain": a disagreement the mapper did not explain. The vetter judges once more, then the build is refused.
      if (tryAsk(state, 'vetter-explain', stamp, 1)) return reply('vetter', [{ type: 'ref-vetter', prompt: `Judge again: the mapper answered your disagreements but the reference's answer did not change (eccode ref vet, eccode ref doubts).${B}` }]);
      return report(`the build is refused: disagreements between the brief and the reference are not explained (${left})`);
    }
  }
  let out = early();
  if (out) return out;

  // From step 4 on: run the cases when files changed since the last whole run, then judge.
  let cases = refrun.listCases(root).cases;
  // The builder's own checklist first: a builder that stopped with sections of DESIGN.md unticked goes on,
  // before any tester starts. Testers and fixers are a dear way to write a missing section.
  if (!cases.length && !Object.keys(state.asks).some((k) => k.startsWith('tester:'))) {
    const left = unticked(root);
    if (left && tryAsk(state, 'builder', stamp, LIMITS.builder)) {
      return reply('builder', [{ type: 'ref-builder', prompt: `Go on with the product: ${left} section${left === 1 ? '' : 's'} of DESIGN.md ${left === 1 ? 'is' : 'are'} not ticked. Read DESIGN.md and git log first.${B}` }]);
    }
  }
  if (cases.length && stale(root)) {
    await refrun.run(root, {});
    st = ref.status(root);
    out = early();
    if (out) return out;
  }
  const map = readJson(path.join(root, ref.REF_DIR, 'map.json'));
  const all = shares(map);
  const g = ref.gate(root, { run: false });
  const per = g.per || {};
  const handNeed = (it) => Math.max(ref.LIMITS.handPerItem, Array.isArray(it.rules) ? new Set(it.rules).size : 0);
  const thin = (s) => s.items.filter((it) => { const c = per[it.id] || { hand: 0, gen: 0 }; return c.hand < handNeed(it) || (it.gen === true && c.gen < ref.LIMITS.genPerItem); });
  const has = (re) => g.problems.find((p) => re.test(p));
  const short = (p) => String(p).split('\n')[0].slice(0, 160);

  // Testers: every share with thin items, at most 4 at once (the least asked first), each share at most 3 times.
  const need = all.filter((s) => !cases.length || thin(s).length).sort((a, b) => asked(state, `tester:${a.name}`) - asked(state, `tester:${b.name}`));
  const testers = [];
  for (const s of need) {
    if (testers.length >= LIMITS.perMessage) break;
    const n = tryAsk(state, `tester:${s.name}`, stamp, LIMITS.tester);
    if (n) testers.push({ name: s.name, type: 'ref-tester', prompt: `${n === 1 ? `Share ${s.name}.` : `Share ${s.name} again: ${thin(s).length} of its items are thin (eccode ref check --share ${s.name} --no-run | tail -8 names them).`}${B}` });
  }
  if (testers.length) return reply('testers', testers.sort((a, b) => (a.name < b.name ? -1 : 1)).map(({ type, prompt }) => ({ type, prompt })));
  // The suite's other needs, one at a time: more "gen" items in the map, dropped cases, more generated cases.
  const genShare = has(/items are marked "gen"/);
  if (genShare && tryAsk(state, 'mapper-gen', stamp, LIMITS.extra)) return reply('mapper', [{ type: 'ref-mapper', prompt: `Mark more items "gen" in the map: ${short(genShare)}.${B}` }]);
  const droppedP = has(/dropped case\(s\): at most/);
  if (droppedP && tryAsk(state, 'dropped', stamp, LIMITS.extra)) return reply('testers', [{ type: 'ref-tester', prompt: `Dropped cases: fix or delete each case the reference cannot answer (eccode ref run | tail -20 names them).${B}` }]);
  const genTotal = has(/generated cases: at least|generated cases come from/);
  if (genTotal && cases.length) {
    const gens = (s) => s.items.filter((it) => it.gen === true).length;
    const more = [];
    for (const s of all.slice().sort((a, b) => gens(b) - gens(a)).slice(0, 2)) if (tryAsk(state, `gen:${s.name}`, stamp, LIMITS.extra)) more.push({ type: 'ref-tester', prompt: `Share ${s.name}: more generated cases. ${short(genTotal)}.${B}` });
    if (more.length) return reply('testers', more);
  }

  // Doubts about the reference: a fixer found an answer of the reference that the brief's words contradict
  // (A98: an adapter that answered 0 changed rows for every write). The mapper checks the adapter before
  // another fixer starts. After a repair the items earlier fixers could not move get their tries back.
  const doubts = ref.readDoubts(root);
  const repaired = doubts.filter((d) => /^fixed:/.test(String(d.answer || ''))).length;
  if (repaired > (state.repaired || 0)) {
    state.repaired = repaired;
    state.sweeps = 0;
    for (const v of Object.values(state.items)) { v.fails = 0; v.pending = false; }
  }
  const openDoubts = doubts.filter((d) => !d.answer).length;
  // A mapper that answers a doubt may be sent again for a later one; one that answers nothing is sent at
  // most LIMITS.repairs times in a row, and the fixers go on.
  if (doubts.length - openDoubts > (state.answered || 0)) { state.answered = doubts.length - openDoubts; delete state.asks['mapper-doubt']; }
  if (openDoubts && cases.length) {
    const dstamp = `${stamp}:${doubts.length}`;
    const a = state.asks['mapper-doubt'];
    const repeat = Boolean(a && a.n > 0 && a.stamp === dstamp && a.prints < LIMITS.reprints);
    const before = asked(state, 'mapper-doubt');
    if ((repeat || (state.repairAsks || 0) < LIMITS.repairsTotal) && tryAsk(state, 'mapper-doubt', dstamp, LIMITS.repairs)) {
      if (asked(state, 'mapper-doubt') > before) state.repairAsks = (state.repairAsks || 0) + 1;
      return reply('mapper', [{ type: 'ref-mapper', prompt: `Check the reference: ${openDoubts} ${openDoubts === 1 ? 'doubt' : 'doubts'} about its answers (eccode ref doubts lists them).${B}` }]);
    }
  }

  // Fixers: one at a time, on the worst items, section by section; an item two fixers in a row could not move
  // is set aside. When none is left to try, every item still failing gets one last try (once per round).
  const open = g.summary && g.summary.open > 0 ? g.summary.open : 0;
  let why = null;
  if (open) {
    const meta = readJson(path.join(root, ref.REF_DIR, 'last-run.meta.json')) || {};
    const rows = ref.worst(root, { limit: 100000, examples: 0 }).items;
    const count = (id) => { const r = rows.find((x) => x.id === id); return r ? r.mismatches : 0; };
    const failsOf = (r) => (state.items[r.id] && state.items[r.id].fails) || 0;
    // Judge the items of the last ask: a run since then shows whether their mismatches went down.
    const pending = Object.entries(state.items).filter(([, v]) => v.pending);
    const sameRun = pending.length && pending.every(([, v]) => v.at === meta.at);
    const again = Boolean(sameRun && state.asks.fixer && state.asks.fixer.prints < LIMITS.reprints);
    if (!again) for (const [id, v] of pending) { v.fails = !sameRun && count(id) < v.count ? 0 : (v.fails || 0) + 1; v.pending = false; }
    let group = again ? pending.map(([id]) => rows.find((r) => r.id === id) || { id, mismatches: 0 }) : [];
    let last = Boolean(again && state.asks.fixer.last);
    if (again) state.asks.fixer.prints++;
    else if (asked(state, 'fixer') < LIMITS.fixers) {
      let cand = rows.filter((r) => failsOf(r) < LIMITS.fails);
      if (!cand.length && rows.length && (state.sweeps || 0) < (state.round2 && state.round2.shares ? 2 : 1)) {
        state.sweeps = (state.sweeps || 0) + 1;
        last = true;
        for (const r of rows) if (state.items[r.id]) state.items[r.id].fails = LIMITS.fails - 1;
        cand = rows;
      }
      // The worst section first, then the next ones, until the fixer's load is full: sections with one or two
      // failing items would each cost a whole agent otherwise.
      const named = cand.filter((r) => r.id !== '(no item)');
      const sec = (r) => String(r.section || '');
      const weight = {};
      for (const r of named) weight[sec(r)] = (weight[sec(r)] || 0) + r.mismatches;
      const order = [...new Set(named.map(sec))].sort((a, b) => weight[b] - weight[a]);
      let total = 0;
      pick: for (const name of order) {
        for (const r of named) {
          if (sec(r) !== name) continue;
          group.push(r); total += r.mismatches;
          if (group.length >= LIMITS.groupItems || total >= LIMITS.groupCases) break pick;
        }
      }
      if (!group.length && cand.length) group = [cand[0]];       // only the cases that fit no item are left
      for (const r of group) { const v = state.items[r.id] || (state.items[r.id] = { fails: 0, asked: 0 }); v.count = r.mismatches; v.pending = true; v.at = meta.at || null; v.asked = (v.asked || 0) + 1; }
      if (group.length) {
        state.asks.fixer = { n: asked(state, 'fixer') + 1, stamp, prints: 0, last };
        // The open mismatches at each new fixer ask: `eccode ref stop` reads them to see whether the rounds stalled.
        state.openLog = [...(Array.isArray(state.openLog) ? state.openLog : []), open].slice(-20);
      }
    }
    if (group.length) {
      const total = group.reduce((a, r) => a + r.mismatches, 0);
      const what = group[0].id === '(no item)' ? `the ${total} mismatches of cases that fit no item (eccode ref worst --limit 40 lists them under "(no item)")` : `${group.length === 1 ? 'item' : 'items'} ${group.map((r) => r.id).join(',')} (${total} ${total === 1 ? 'mismatch' : 'mismatches'})`;
      const prompt = last
        ? `Last try for ${what}: fix them, or, for a mismatch the brief itself puts out of scope, add it to accepted.json with the brief's words.${B}`
        : `Fix ${what}.${B}`;
      return reply('fixer', [{ type: 'ref-fixer', prompt }]);
    }
    why = `${open} mismatches are left on items the fixers could not move`;
  }

  // The gate passes, or nothing but mismatches no fixer could move is left. A second round, once: fresh
  // testers on the shares that needed the most fixes. A suite that is thin elsewhere gets no second round.
  const onlyMismatches = open > 0 && g.problems.every((p) => /disagree with the reference/.test(p));
  if (!st.passed && !onlyMismatches) return report(why || 'the gate does not pass and no agent is left to try');
  const r2 = state.round2 || (state.round2 = { shares: null, cases: cases.length, done: false });
  if (!r2.done) {
    if (!r2.shares) {
      const fixes = (s) => s.items.reduce((a, it) => a + ((state.items[it.id] && state.items[it.id].asked) || 0), 0);
      const gens = (s) => s.items.filter((it) => it.gen === true).length;
      r2.shares = all.slice().sort((a, b) => fixes(b) - fixes(a) || gens(b) - gens(a)).slice(0, Math.min(LIMITS.round2Shares, all.length)).map((s) => s.name).sort();
    }
    cases = refrun.listCases(root).cases;
    if (cases.length > r2.cases || !r2.shares.length || !tryAsk(state, 'round2', stamp, LIMITS.round2)) r2.done = true;
    else return reply('round2', r2.shares.map((n) => ({ type: 'ref-tester', prompt: `Round 2, share ${n}.${B}` })));
  }
  return report(why);
}

/**
 * `eccode ref stop '<why>'`: the lead asks to end the build because it is blocked (PROTOCOL A102). A98's lead was
 * right that no fixer could help, and the stop gate sent it back twelve times. ECCode accepts the request only
 * when its own records show the block: the fix rounds stalled (open mismatches fell by less than 1% over the
 * last STALL fixer asks) and no doubt waits for the mapper. Then `eccode ref next` asks for the report, the report
 * names the reason, and the stop gate lets the session end. Otherwise it says why not and what to do.
 */
const STALL = 3;
function stopRequest(root, why) {
  const reason = String(why || '').replace(/\s+/g, ' ').trim();
  if (reason.length < 12) return { ok: false, accepted: false, lines: ["Usage: eccode ref stop '<what blocks the build, in a sentence>'"] };
  const state = readState(root);
  if (finished(root, state)) return { ok: true, accepted: true, lines: ['The build is already over: end your turn with one line.'] };
  const log = Array.isArray(state.openLog) ? state.openLog : [];
  const openDoubts = ref.readDoubts(root).filter((d) => !d.answer).length;
  const recent = log.slice(-(STALL + 1));
  const stalled = recent.length === STALL + 1 && recent[recent.length - 1] >= recent[0] * 0.99;
  if (openDoubts) return { ok: false, accepted: false, lines: [`Not accepted: ${openDoubts} doubt(s) about the reference wait for the mapper. Run \`eccode ref next\`: it sends the mapper.`] };
  if (!stalled) {
    const seen = recent.length < STALL + 1 ? `only ${Math.max(0, log.length)} fixer round(s) are recorded; a stall needs ${STALL + 1}` : `open mismatches fell from ${recent[0]} to ${recent[recent.length - 1]} over the last ${STALL} fixer rounds`;
    return { ok: false, accepted: false, lines: [`Not accepted: the build is not stalled (${seen}). Run \`eccode ref next\` and do what it prints. If a reference answer breaks the brief, a fixer records it: eccode ref doubt.`] };
  }
  state.stopRequest = { accepted: true, reason, at: new Date().toISOString(), open: recent[recent.length - 1] };
  writeState(root, state);
  return { ok: true, accepted: true, lines: [`Accepted: the fix rounds stalled (open mismatches ${recent[0]} -> ${recent[recent.length - 1]} over the last ${STALL} rounds). Run \`eccode ref next\`: it asks for the report, which names your reason. Then end your turn.`] };
}

module.exports = { STALL, stopRequest, LIMITS, STATE, REPORT, shares, shareItems, shareText, next, finished, readState, stale };

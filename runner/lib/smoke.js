'use strict';
// Browser smoke checks. A slice's builder checks its work with requests to the API, and
// the API can be right while the page is wrong: in the two slices-only runs the cart API
// worked, and in one the cart counter was never refreshed after "add to cart", in the other
// the button stayed disabled after the first click. Both show only when a user clicks in a
// browser, twice, and they took cart, order and payment down with them (PROTOCOL A42).
//
// With --gates smoke, a slice that changes what a browser shows writes a small playwright
// script, .eccode/smoke/<slice id>.js, that does what a user does and reads what the page
// then shows. No tester and no second conversation: when the builder says DONE the harness
// itself runs that script and every earlier slice's (so a slice that breaks an earlier
// page is told at once), and refuses the DONE with the output while one fails, at most
// `maxRounds` times.

const fs = require('fs');
const path = require('path');

const SMOKE_DIR = '.eccode/smoke';
// What a browser loads: templates, pages, client scripts and styles.
const UI_FILE = /(^|\/)(views|public|templates|pages|components|static|client|src\/(pages|components|views))\/|\.(pug|ejs|hbs|html?|jsx|tsx|vue|svelte|css|scss)$/i;
const SKIP_DIR = new Set(['node_modules', '.git', '.eccode', '.eccode-qa', 'dist', 'build', 'coverage']);

/** What a slice's builder is told. */
const SMOKE_NOTE = (id) => [
  `Browser check. If this slice adds or changes anything a user sees or clicks in a browser, also write ${SMOKE_DIR}/${id}.js before you reply DONE: a short Node script (CommonJS) that uses playwright (installed: const { chromium } = require('playwright')) against the running app at process.env.URL.`,
  `- Its first line is a comment with the command that starts the app on a fresh database, listening on $PORT, exactly as you pass it to /tmp/with-app: // start: <command>`,
  '- It does what a user does in this slice, in a real page: open the page, type, click. Every action a user can repeat (add, remove, submit, toggle) it does TWICE, and after each action it reads what the page shows then (a counter, a list, a message), without reloading the page, and compares it with what a user must see.',
  '- It goes through the pages of earlier slices where this slice shows up on them (a button or a counter in a shared header, a link on the home page).',
  '- It can run again and again: it creates its own data with unique names (Date.now()), 5 to 15 checks, a timeout of 5 seconds per wait. On a failure it prints what it expected and what the page showed and exits with code 1; it always closes the browser.',
  `- Run it: /tmp/with-app '<start command>' 'node ${SMOKE_DIR}/${id}.js'. It must pass, and the checks of earlier slices in ${SMOKE_DIR}/ must still pass: they are all run when you reply DONE.`,
  'A slice with nothing in the browser (only an API, only the database) needs no browser check.',
].join('\n');

/** The same check written with the harness's kit (PROTOCOL A48): short, on a fresh database, output trimmed. */
const KIT_NOTE = (id) => [
  `Browser check. If this slice adds or changes anything a user sees or clicks in a browser, also write ${SMOKE_DIR}/${id}.js before you reply DONE, with the harness's kit, like this:`,
  '```',
  '// start: DB_FILE=$SMOKE_DB npm start',
  "const { smoke } = require('/tmp/smoke-kit.js');",
  'smoke(async ({ go, click, fill, see, gone, text, count, hover, at, expect, uid, page, newPage }) => {',
  "  await go('/signup'); await fill('#name', 'u' + uid); await fill('#password', 'pw123456'); await click('.signup-button');",
  "  await go('/items/1'); await click('.like-button'); await text('.like-count', '1');",
  "  await click('.like-button'); await text('.like-count', '2');   // a repeatable action, done twice",
  '});',
  '```',
  '- First line: `// start: <command>` that starts the app on the fresh database file in $SMOKE_DB, listening on $PORT (adapt the example to how this app starts).',
  '- Helpers (each waits up to 5 s, and on failure prints what it expected and what the page showed): go(path), click(sel), fill(sel, value), hover(sel), see(sel), gone(sel), text(sel, part), count(sel, n), at(urlPart), expect(what, condition, actual); page is the playwright page, newPage() starts a second user. uid makes names unique.',
  '- Check what a user of this slice does and sees, without reloading where the brief expects the page to update: every repeatable action twice. Data it needs, it makes itself (register, add a product as admin) or takes from the seed data in the code.',
  `- Run it with /tmp/smoke-run ${SMOKE_DIR}/${id}.js (a fresh database every run; prints PASS or the first failed check). It must pass, and so must the checks of earlier slices in ${SMOKE_DIR}/: all are run when you reply DONE. When a check fails, first decide whether the app or the check is wrong.`,
  'A slice with nothing in the browser (only an API, only the database) needs no browser check.',
].join('\n');

/**
 * A budget of browser-check runs for one step (PROTOCOL A51). In rounds 0-1b most of a gated
 * slice's tokens came after its first check run: the builder ran its own check 20-28 times per
 * replay, mostly piped through tail or into a file (so the exit code said nothing), and spent up
 * to 50 turns mending the check script itself. With `--check-runs N` the harness counts the
 * builder's runs of a check; each result says how many are left; past N a run is not made and the
 * builder is asked to reply DONE. The done gate then runs the checks once, records what fails,
 * and accepts.
 */
const CHECK_RUN = /(?:\bnode|smoke-run)\s+['"]?(?:\.\/)?\.eccode\/smoke\//;
const isCheckRun = (command) => CHECK_RUN.test(String(command || ''));
const RUNS_NOTE = (id, cap) => {
  const base = SMOKE_NOTE(id);
  if (!base.includes('5 to 15 checks')) throw new Error('SMOKE_NOTE changed: update RUNS_NOTE');
  return `${base.replace('5 to 15 checks', '3 to 6 checks (under 80 lines)')}\n- You can run browser checks at most ${cap} times in this step; the harness counts them. Write the check once the slice's code is built, then run it.`;
};
const capNote = (cap) => `Not run: this step has used its ${cap} runs of a browser check. Do not change the check further; reply DONE now and say in one line what still fails, if anything.`;

/** The step's executor with its runs of a browser check counted against state.cap. */
function capRuns(execute, state) {
  return async (name, input) => {
    if (name !== 'bash' || !input || !isCheckRun(input.command)) return execute(name, input);
    if (state.runs >= state.cap) {
      state.refused = (state.refused || 0) + 1;
      return { content: capNote(state.cap), isError: true, full: capNote(state.cap), meta: { checkRunCap: true } };
    }
    state.runs += 1;
    const out = await execute(name, input);
    const left = state.cap - state.runs;
    const note = left > 0 ? `\n[browser check run ${state.runs} of ${state.cap} in this step]` : `\n[that was the last of this step's ${state.cap} browser-check runs: reply DONE next and say what still fails, if anything]`;
    return { ...out, content: typeof out.content === 'string' ? out.content + note : out.content, meta: { ...(out.meta || {}), checkRun: state.runs } };
  };
}

/**
 * Checks written first and frozen (PROTOCOL A53, `--gates frozen`). In rounds 0-2 the builder
 * wrote its own browser check inside its long conversation and spent 20-59% of a replay's tokens
 * on turns that only touched the check (writing it, reading it, mending it). Here a short step of
 * its own writes the slice's check from the criteria before the slice is built; the builder may
 * run it but not change it (the harness undoes any change to .eccode/smoke/); after the gate's
 * rounds, one fresh short step may fix the check or the app.
 */
const CHECK_TASK = ({ design, slice, criteria, done, files }) => [
  `You write the browser check of one slice of a product before the slice is built. The plan is in .eccode/plan/ (brief.md, spec.md, and design.md, which follows).`,
  '',
  design,
  '',
  files ? `Files in the repository now (lines):\n${files}\n` : '',
  `The slice: ${slice.id} "${slice.title}". Its acceptance criteria, in the spec's exact words:`,
  ...criteria.map((c) => `- ${c.id}: ${c.text}`),
  done.length ? `Already built: ${done.join(', ')}.` : 'Nothing is built yet.',
  `Write ${SMOKE_DIR}/${slice.id}.js: a short Node script (CommonJS) that uses playwright (installed: const { chromium } = require('playwright')) against the running app at process.env.URL.`,
  `- Its first line is a comment with the command that starts the app on a fresh database, listening on $PORT, as design.md says it runs: // start: <command>`,
  '- For each criterion above that a user sees or does in a browser, it does what the user does in a real page (open, type, click) and reads what the page then shows, without reloading where the page must update. A repeatable action (add, remove, submit, toggle) it does twice.',
  '- It uses the exact names the criteria give (element classes and ids, texts, routes); where they name none, the names design.md gives. It does not invent other names.',
  '- It makes the data it needs itself (unique names with Date.now()), through the pages or routes the earlier slices built: read how they work in the files (sign-up, log-in, log-out and where each one leads), so the script follows them as they are.',
  '- 3 to 8 checks, under 100 lines, a timeout of 5 seconds per wait. On a failure it prints what it expected and what the page showed, and exits with code 1; it always closes the browser.',
  `- The slice is not built, so the check must fail now, at the first thing this slice adds. Run it once: /tmp/with-app '<start command>' 'node ${SMOKE_DIR}/${slice.id}.js'. If it fails earlier (a mistake in the script, a log-in that does not work as written, a page of an earlier slice), fix the script and run it again. Do not build any part of the slice.`,
  'If nothing in this slice is seen or done in a browser, write no file and reply DONE: no browser check. Otherwise reply DONE.',
].filter((l) => l !== '').join('\n');

/** What the builder of a slice is told when its check was written first. */
const FROZEN_NOTE = (id) => [
  `Browser checks. ${SMOKE_DIR}/${id}.js (if it is there) was written from this slice's criteria before your code; the checks of the earlier slices are in ${SMOKE_DIR}/ too. They are frozen: the harness undoes any change to ${SMOKE_DIR}/. Make the app pass them.`,
  `- Read ${SMOKE_DIR}/${id}.js first, once: it names the pages, elements and texts the slice must have.`,
  `- When the slice is built, run it with /tmp/with-app '<its // start: command>' 'node ${SMOKE_DIR}/${id}.js', then reply DONE; the harness then runs every check in ${SMOKE_DIR}/.`,
  '- If you are sure the check asks for something the criteria do not, say so in your DONE reply, in one line that starts with CHECK DISPUTE:.',
].join('\n');

/** The fresh step after the gate's rounds, when checks still fail. */
const CHECKFIX_TASK = ({ slice, criteria, failed, output, said }) => [
  `Slice ${slice.id} "${slice.title}" is built, but these browser checks still fail: ${failed.map((x) => `${SMOKE_DIR}/${x}.js`).join(', ')}.`,
  'The slice\'s acceptance criteria, in the spec\'s exact words:',
  ...criteria.map((c) => `- ${c.id}: ${c.text}`),
  said ? `The builder's last words: ${String(said).slice(0, 800)}` : '',
  `What the harness saw when it ran them:\n${String(output || '').slice(-3000)}`,
  `Decide, by the criteria, whether the app or a check is wrong. ${failed.includes(slice.id) ? `${SMOKE_DIR}/${slice.id}.js is this slice's check: if it asks for something the criteria do not, or follows a flow the app does not have, fix the check. ` : ''}A check of an earlier slice is frozen: when it fails, this slice's change broke that page, so fix the app.`,
  'Fix the app with small edits where it is wrong. Run the failing checks with /tmp/with-app, then reply DONE. At most 15 tool calls.',
].filter(Boolean).join('\n');

/** The done gate of a check step: the script parses, and it fails now (fail before the build). */
function makeCheckGate({ id, maxRounds = 2, timeoutMs = 180000, log = () => {} }) {
  const gate = ({ root, shell }) => {
    const report = { kind: 'check', id, rounds: 0, written: false, failsBefore: null, resolved: true };
    return async (text) => {
      const file = path.join(root, SMOKE_DIR, `${id}.js`);
      const refuse = (message) => {
        if (report.rounds >= maxRounds) { report.resolved = false; log({ type: 'check_gate', id, accepted: 'rounds' }); return { report }; }
        report.rounds += 1;
        return { message, report };
      };
      if (!fs.existsSync(file)) {
        report.written = false;
        if (/no browser check/i.test(String(text || ''))) return { report };
        return refuse(`Not done yet: there is no ${SMOKE_DIR}/${id}.js. Write it as your task says, or reply DONE: no browser check if nothing in this slice is seen in a browser.`);
      }
      report.written = true;
      const src = fs.readFileSync(file, 'utf8');
      const start = startOf(src);
      if (!start) return refuse(`Not done yet: the first line of ${SMOKE_DIR}/${id}.js must be a comment with the command that starts the app on a fresh database on $PORT: // start: <command>.`);
      const cwd = shell.cwd;
      if (typeof cwd === 'string' && shell.root) shell.cwd = shell.root;
      const syntax = await shell.run(`node --check ${quote(`${SMOKE_DIR}/${id}.js`)}`, { timeoutMs: 30000 });
      const r = syntax.exitCode === 0 ? await shell.run(`/tmp/with-app ${quote(start)} ${quote(`node ${SMOKE_DIR}/${id}.js`)}`, { timeoutMs }) : null;
      if (typeof cwd === 'string' && shell.root) shell.cwd = cwd;
      if (syntax.exitCode !== 0) return refuse(`Not done yet: ${SMOKE_DIR}/${id}.js does not parse:\n${tail(syntax.output, 1200)}`);
      report.failsBefore = r.exitCode !== 0;
      log({ type: 'check_gate', id, failsBefore: report.failsBefore, round: report.rounds });
      if (report.failsBefore) return { report };
      return refuse(`Not done yet: ${SMOKE_DIR}/${id}.js passes before the slice is built, so it does not check what the slice adds. Make it check each criterion of this slice in the page, run it again (it must fail now), then reply DONE.\n${tail(r.output, 800)}`);
    };
  };
  gate.needsShell = true;
  return gate;
}

/** The files under .eccode/smoke/ (name -> text), to restore them. */
function snapshot(root) {
  const dir = path.join(root, SMOKE_DIR);
  const out = new Map();
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (fs.statSync(p).isFile()) out.set(f, fs.readFileSync(p)); }
  return out;
}

/**
 * The step's executor with .eccode/smoke/ frozen: after each call, any change there (an edit, a
 * new file, a deletion) is undone and the result says so. `except` names a check the step may change.
 */
function freezeChecks(execute, root, { except = null } = {}) {
  let frozen = null;
  return async (name, input) => {
    if (!frozen) frozen = snapshot(root);
    const out = await execute(name, input);
    const now = snapshot(root);
    const changed = [];
    const dir = path.join(root, SMOKE_DIR);
    for (const [f, buf] of now) {
      if (except && f.replace(/\.(js|json)$/, '') === except) continue;
      const was = frozen.get(f);
      if (!was) { fs.rmSync(path.join(dir, f), { force: true }); changed.push(f); } else if (!was.equals(buf)) { fs.writeFileSync(path.join(dir, f), was); changed.push(f); }
    }
    for (const [f, buf] of frozen) {
      if (except && f.replace(/\.(js|json)$/, '') === except) continue;
      if (!now.has(f)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, f), buf); changed.push(f); }
    }
    if (except) for (const ext of ['js', 'json']) { const own = now.get(`${except}.${ext}`); if (own) frozen.set(`${except}.${ext}`, own); else frozen.delete(`${except}.${ext}`); }
    if (!changed.length) return out;
    const note = `\n[the checks in ${SMOKE_DIR}/ are frozen: the change to ${changed.join(', ')} was undone. Make the app pass them as they are.]`;
    return { ...out, content: typeof out.content === 'string' ? out.content + note : out.content, meta: { ...(out.meta || {}), frozenUndone: changed } };
  };
}

/** The UI files under root with their size and time of change: to see later which ones a step changed. */
function uiState(root) {
  const out = new Map();
  const walk = (dir, rel) => {
    let names = [];
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of names) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(path.join(dir, e.name), r); continue; }
      if (!e.isFile() || !UI_FILE.test(r)) continue;
      try { const s = fs.statSync(path.join(dir, e.name)); out.set(r, `${s.size}:${s.mtimeMs}`); } catch { /* gone */ }
    }
  };
  walk(root, '');
  return out;
}

function changedUi(before, root) {
  const now = uiState(root);
  return [...now].filter(([f, v]) => before.get(f) !== v).map(([f]) => f);
}

/** The smoke scripts there are, by slice id. */
function scripts(root) {
  const dir = path.join(root, SMOKE_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /\.(js|json)$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map((f) => ({ id: f.replace(/\.(js|json)$/, ''), file: `${SMOKE_DIR}/${f}`, json: f.endsWith('.json'), text: fs.readFileSync(path.join(dir, f), 'utf8') }));
}

/** The start command a script names in its "// start: <command>" line, or null. */
function startOf(text) {
  const t = String(text || '').trim();
  if (t.startsWith('{')) { try { const j = JSON.parse(t); return typeof j.start === 'string' && j.start.trim() ? j.start.trim() : null; } catch { return null; } }
  const m = /^\s*\/\/\s*start:\s*(.+?)\s*$/m.exec(String(text || '').split('\n').slice(0, 5).join('\n'));
  return m ? m[1] : null;
}

const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const tail = (s, n) => (String(s).length > n ? `...${String(s).slice(-n)}` : String(s));

/**
 * The done gate of one step. `id` is a slice's id (its script is asked for when the step
 * changed UI files) or another step's (a wave's integration, the whole product: only the
 * scripts there are are run). Returns a function {root, shell} => onDone.
 */
function makeSmokeGate({ id, slice = true, maxRounds = 2, timeoutMs = 180000, kit = false, runCap = 0, fuse = false, dispute = false, log = () => {} }) {
  const runs = runCap > 0 ? { cap: runCap, runs: 0 } : null;
  const gate = ({ root, shell }) => {
    const before = uiState(root);
    const report = { kind: 'smoke', id, rounds: 0, ui: [], ran: [], failed: [], missing: false, resolved: true };
    let lastFlows = null;
    return async (text) => {
      const ui = changedUi(before, root);
      report.ui = ui.slice(0, 20);
      const all = scripts(root);
      const own = all.find((s) => s.id === id);
      const refuse = (message) => {
        if (runs && runs.runs >= runs.cap) {
          report.resolved = false;
          log({ type: 'smoke_gate', id, accepted: 'check_runs', failed: report.failed, missing: report.missing });
          return { report };
        }
        if (report.rounds >= maxRounds) {
          report.resolved = false;
          log({ type: 'smoke_gate', id, accepted: 'rounds', failed: report.failed, missing: report.missing });
          return { report };
        }
        report.rounds += 1;
        return { message, report };
      };
      report.missing = Boolean(slice && ui.length && !own);
      if (report.missing) {
        return refuse(`Not done yet: this slice changed what a browser shows (${ui.slice(0, 6).join(', ')}) and there is no browser check for it. Write ${SMOKE_DIR}/${id}.js as your task describes (first line: // start: <command>), run it with /tmp/with-app until it passes, then reply DONE.`);
      }
      const start = (own && startOf(own.text)) || all.map((s) => startOf(s.text)).find(Boolean);
      if (own && !startOf(own.text)) {
        return refuse(`Not done yet: the first line of ${own.file} must be a comment with the command that starts the app on a fresh database on $PORT: // start: <command>. Add it, run the check with /tmp/with-app, then reply DONE.`);
      }
      report.ran = [];
      report.failed = [];
      const outputs = [];
      // Run from the repository root, not wherever the builder last cd'd to (A53); its directory is kept.
      const cwd = shell.cwd;
      if (typeof cwd === 'string' && shell.root) shell.cwd = shell.root;
      for (const s of start ? all : []) {
        const cmd = s.json ? `/tmp/check ${quote(s.file)}` : kit ? `/tmp/smoke-run ${quote(s.file)}` : `/tmp/with-app ${quote(startOf(s.text) || start)} ${quote(`node ${s.file}`)}`;
        const r = await shell.run(cmd, { timeoutMs });
        report.ran.push(s.id);
        if (r.exitCode !== 0) {
          report.failed.push(s.id);
          // The same output for several checks (the app does not start) is sent once (A53).
          const body = tail(r.output, 1500).replace(/\b(listening on|port) \d+/gi, '$1 N');
          const same = outputs.find((o) => o.body === body);
          if (same) same.files.push(s.file);
          else outputs.push({ files: [s.file], own: s.id === id, body });
        }
      }
      if (typeof cwd === 'string' && shell.root) shell.cwd = cwd;
      log({ type: 'smoke_gate', id, ran: report.ran, failed: report.failed, round: report.rounds });
      report.output = outputs.map((o) => `[${o.files.join(', ')}]\n${o.body}`).join('\n\n').slice(-4000);
      if (!report.failed.length) { report.resolved = true; report.output = ''; return { report }; }
      // A55: the failing flows of JSON checks, counted from the runner's FAIL lines.
      const flows = (report.output.match(/^FAIL "/gm) || []).length;
      report.flowsFailing = (report.flowsFailing || []).concat(flows);
      // Dispute fast path (A55): the builder says its own check is wrong while it fails: no more
      // rounds, the checkfix step decides.
      if (dispute && report.failed.includes(id) && /^\s*CHECK DISPUTE:/m.test(String(text || ''))) {
        report.resolved = false;
        report.disputed = true;
        log({ type: 'smoke_gate', id, accepted: 'dispute', failed: report.failed });
        return { report };
      }
      // Progress fuse (A55): a round that did not lower the failing flows ends the gate.
      if (fuse && lastFlows !== null && flows >= lastFlows && report.rounds > 0) {
        report.resolved = false;
        report.fused = true;
        log({ type: 'smoke_gate', id, accepted: 'no_progress', failed: report.failed, flows });
        return { report };
      }
      lastFlows = flows;
      const earlier = report.failed.filter((x) => x !== id);
      return refuse([
        `Not done yet: the browser check${report.failed.length > 1 ? 's' : ''} ${report.failed.map((x) => `${SMOKE_DIR}/${x}.js`).join(', ')} failed when the harness ran ${report.failed.length > 1 ? 'them' : 'it'} just now.`,
        outputs.map((o) => `[${o.files.join(', ')}${o.files.length > 1 ? ': the same output' : ''}${o.own ? '' : ' (an earlier slice\'s check)'}]\n${o.body}`).join('\n\n').slice(-6000),
        earlier.length ? `A check of an earlier slice failed: your change broke that page, so fix your code and leave that check as it is (change it only where this slice's criteria change what the page must show).` : '',
        kit ? `Find the cause in the code, fix it, run the check again with /tmp/smoke-run, then reply DONE.` : all.some((x) => x.json) ? `Find the cause in the code, fix it, run the check again with /tmp/check ${id}, then reply DONE.${dispute ? ' If the failing step itself is wrong by the criteria, reply DONE with a line that starts with CHECK DISPUTE: (flow, step, why).' : ''}` : 'Find the cause in the code, fix it, run the check again with /tmp/with-app, then reply DONE.',
      ].filter(Boolean).join('\n\n'));
    };
  };
  gate.needsShell = true;
  gate.runs = runs;
  return gate;
}

// ---- A55: checks as data (--check-format json) --------------------------------------------
const checkrun = require('./checkrun');
const projmap = require('./projmap');

const STEP_GUIDE = [
  'Steps (each step has exactly one of these keys; selectors are CSS; ${run} is unique per run; ${name} is a value saved by "save"):',
  '  {"goto": "/login"}   {"reload": true}   {"acceptDialogs": true}',
  '  {"fill": "#username", "value": "u${run}"}   {"select": "#sort", "value": "price"}   {"check": "#agree"}   {"press": "#q", "key": "Enter"}   {"click": ".add-to-cart"}',
  '  {"waitFor": ".cart-popover"}   {"expectVisible": ".order-row"}   {"expectHidden": ".cart-empty"}',
  '  {"expectText": ".order-status", "equals": "Failed"}   {"expectText": "h1", "contains": "Orders"}   (add "not": true to negate)',
  '  {"expectCount": ".cart-item", "is": 2}   (or "min" / "max")   {"expectValue": "#qty", "equals": "1"}   {"expectUrl": "", "contains": "/order/"}',
  '  {"request": "/api/auth/register", "method": "POST", "json": {"username": "u${run}", "password": "p"}, "expectStatus": 200, "save": {"uid": "id"}, "expectJson": {"ok": true}}',
  'A request runs with the flow\'s cookies (log in through the page or a request first). Each flow starts in a fresh browser with no login.',
  'How the runner works (this is all of it; you need not read /tmp/check-run.js):',
  '- The app is started with "start" on a fresh $PORT and database, the flows run in order, then the app is stopped. A flow stops at its first failing step; the next flow still runs.',
  '- ${run} and every value kept with "save" are shared by all flows of one run.',
  '- A selector acts on its first match. fill, select, check, click and press wait up to 5 s for the element to be visible; click and press then wait for the page to load.',
  '- Every expect step retries for up to 5 s, so a page that updates without a reload passes. expectText compares the visible text with spaces collapsed and trimmed: "equals" exact, "contains" a part.',
  '- goto and request take a path ("/order/${oid}"). "json" sends a JSON body, "form" a form body. "expectStatus" checks the status; "expectJson" {"path": value} checks values at paths like "id", "order.status", "items.0.id" (exact JSON equality); "save" {"name": "path"} keeps a value as ${name}.',
  '- expectUrl checks the path and query only.',
].join('\n');

const CHECK_TASK_JSON = ({ design, slice, criteria, done, files, root, map = root ? projmap.projectMap(root) : '' }) => [
  `You write the browser check of one slice of a product before the slice is built. The plan is in .eccode/plan/ (brief.md, spec.md, and design.md, which follows).`,
  '',
  design,
  '',
  map ? `Project map (made by a script from the code now):\n${map}\n` : '',
  files ? `Files in the repository now (lines):\n${files}\n` : '',
  `The slice: ${slice.id} "${slice.title}". Its acceptance criteria, in the spec's exact words:`,
  ...criteria.map((c) => `- ${c.id}: ${c.text}`),
  done.length ? `Already built: ${done.join(', ')}.` : 'Nothing is built yet.',
  `Write ${SMOKE_DIR}/${slice.id}.json, a check as data that the harness's fixed runner carries out (you write no test code):`,
  `{"start": "<command that starts the app on a fresh database, listening on $PORT, as design.md says>", "flows": [{"name": "...", "criteria": ["${(criteria[0] || { id: 'AC1' }).id}"], "steps": [...]}], "skip": {"<criterion id>": "<why no browser shows it>"}}`,
  STEP_GUIDE,
  '- One flow per user journey: it does what the user does in a real page and reads what the page then shows, without reloading where the page must update. A repeatable action (add, remove, submit, toggle) it does twice.',
  '- Every criterion above is in the "criteria" of a flow, or in "skip" with the reason.',
  '- It uses the exact names the criteria give (element classes and ids, texts, routes); where they name none, the names design.md gives or the map shows. The harness refuses a selector name found neither in the code nor in the plan.',
  '- It makes the data it needs itself (names with ${run}), through the pages or routes the earlier slices built, as the map and the files show them.',
  '- 2 to 6 flows, at most 15 steps each.',
  `- The slice is not built, so the check must fail now, at the first thing this slice adds. Run it once: /tmp/check ${slice.id}. If it fails earlier (a log-in that does not work as written, a page of an earlier slice), fix the check and run it again. Do not build any part of the slice.`,
  'If nothing in this slice is seen or done in a browser, write no file and reply DONE: no browser check. Otherwise reply DONE.',
].filter((l) => l !== '').join('\n');

const FROZEN_NOTE_JSON = (id, root, { planned = false } = {}) => [
  `Browser checks. ${SMOKE_DIR}/${id}.json (if it is there) was written from this slice's criteria before your code; the checks of the earlier slices are in ${SMOKE_DIR}/ too. They are frozen: the harness undoes any change to ${SMOKE_DIR}/. Make the app pass them.`,
  `- Read ${SMOKE_DIR}/${id}.json first, once: its flows name the pages, elements and texts the slice must have.`,
  `- When the slice is built, run /tmp/check ${id} (it prints, for each failing flow, the step, what it expected and what the page showed), then reply DONE; the harness then runs every check.`,
  '- If a step of the check asks for something the criteria do not, or cannot pass whatever the app does, do not work around it: reply DONE at once with one line that starts with CHECK DISPUTE: (flow, step, why). A fix step follows.',
  planned ? '- This check was written from the plan alone, before any code existed. Where it assumes what the spec does not say (data that is already there, a reply shape, a field name, an id), the check is wrong, not the app: do not change working code to fit it; dispute it as above.' : '',
  root ? `\nProject map (made by a script from the code now):\n${projmap.projectMap(root, 3500)}` : '',
].filter(Boolean).join('\n');

const CHECKFIX_TASK_JSON = ({ slice, criteria, failed, output, said, root }) => [
  `Slice ${slice.id} "${slice.title}" is built, but these browser checks still fail: ${failed.map((x) => `${SMOKE_DIR}/${x}.json`).join(', ')}.`,
  'The slice\'s acceptance criteria, in the spec\'s exact words:',
  ...criteria.map((c) => `- ${c.id}: ${c.text}`),
  said ? `The builder's last words: ${String(said).slice(0, 800)}` : '',
  `What the harness saw when it ran them:\n${String(output || '').slice(-3000)}`,
  `Decide, by the criteria, whether the app or a check is wrong. ${failed.includes(slice.id) ? `${SMOKE_DIR}/${slice.id}.json is this slice's check: if a step asks for something the criteria do not, or follows a flow the app does not have, fix that step. ` : ''}A check of an earlier slice is frozen: when it fails, this slice's change broke that page, so fix the app.`,
  STEP_GUIDE,
  root ? `Project map:\n${projmap.projectMap(root, 3000)}` : '',
  `Fix with small edits where it is wrong. Run /tmp/check ${failed.join(' ')}, then reply DONE. At most 15 tool calls.`,
].filter(Boolean).join('\n');

// ---- A57: checks written once, at plan time, from the plan only (--check-time plan) -----------
/** Where plan-time checks wait until their slice starts (the done gate runs only .eccode/smoke/). */
const PLANNED_DIR = '.eccode/planned';

const PLAN_CHECKS_TASK = ({ design, items, done }) => [
  'You write the browser checks of the next slices of a product before any of them is built. You work in a copy that holds the plan only: .eccode/plan/ has brief.md, spec.md, plan.json and design.md, which follows. There is no code here and you need none: write from the criteria and the design.',
  '',
  design,
  '',
  done.length ? `Already built in the real product, as design.md describes it: ${done.join(', ')}.` : 'Nothing is built yet.',
  'The slices, with their acceptance criteria in the spec\'s exact words:',
  ...items.flatMap(({ slice, criteria }) => [`${slice.id} "${slice.title}":`, ...criteria.map((c) => `- ${c.id}: ${c.text}`)]),
  `For each slice write ${items.map((i) => `${SMOKE_DIR}/${i.slice.id}.json`).join(', ')}: a check as data that the harness's fixed runner carries out (you write no test code):`,
  `{"start": "<command that starts the app on a fresh database, listening on $PORT, as design.md says>", "flows": [{"name": "...", "criteria": ["${((items[0] || {}).criteria || [{ id: 'AC1' }])[0].id}"], "steps": [...]}], "skip": {"<criterion id>": "<why no browser shows it>"}}`,
  STEP_GUIDE,
  '- One flow per user journey: it does what the user does in a real page and reads what the page then shows, without reloading where the page must update. A repeatable action (add, remove, submit, toggle) it does twice.',
  '- Every criterion above is in the "criteria" of a flow of its slice, or in that slice\'s "skip" with the reason.',
  '- Use only the names the criteria or design.md give (element classes and ids, texts, routes, request fields). The harness refuses a selector name that is in neither.',
  '- A flow makes the data it needs itself (names with ${run}), through the pages and routes design.md lists (register or log in, create a product, add to the cart...).',
  '- 2 to 6 flows a slice, at most 15 steps each. The same "start" for every slice.',
  items.length === 1
    ? `Do not read anything: all you need is above. Write ${SMOKE_DIR}/${items[0].slice.id}.json in your first reply, with one tool call, then reply DONE. The harness checks it then.`
    : 'Do not read anything: all you need is above. Write the first file in your first reply, then one file per reply, then reply DONE. The harness checks them then.',
].filter((l) => l !== '').join('\n');

/** Track B: every plan-time check goes into .eccode/smoke/ for the final verification (the builders never saw them). */
function placePlanned(root) {
  const from = path.join(root, PLANNED_DIR);
  if (!fs.existsSync(from)) return [];
  const to = path.join(root, SMOKE_DIR);
  fs.mkdirSync(to, { recursive: true });
  const ids = fs.readdirSync(from).filter((f) => f.endsWith('.json'));
  for (const f of ids) fs.copyFileSync(path.join(from, f), path.join(to, f));
  return ids.map((f) => f.replace(/\.json$/, ''));
}

/** The done gate of the plan-time check step: every file there, well formed, criteria covered, names planned. */
function makePlanChecksGate({ items, maxRounds = 2, log = () => {} }) {
  const gate = ({ root }) => {
    const ids = items.map((i) => i.id);
    const report = { kind: 'plancheck', ids, rounds: 0, written: [], valid: [], flows: {}, steps: {}, invented: {}, skipped: {}, resolved: true };
    return async () => {
      const problems = [];
      report.written = [];
      report.valid = [];
      for (const { id, criteria } of items) {
        const file = path.join(root, SMOKE_DIR, `${id}.json`);
        if (!fs.existsSync(file)) { problems.push(`${id}: there is no ${SMOKE_DIR}/${id}.json`); continue; }
        report.written.push(id);
        let spec;
        try { spec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { problems.push(`${id}: ${SMOKE_DIR}/${id}.json is not valid JSON: ${e.message}`); continue; }
        const bad = checkrun.validate(spec);
        if (bad.length) { problems.push(...bad.slice(0, 8).map((b) => `${id}: ${b}`)); continue; }
        report.valid.push(id);
        report.flows[id] = spec.flows.length;
        report.steps[id] = spec.flows.reduce((n, f) => n + f.steps.length, 0);
        report.skipped[id] = Object.keys(spec.skip || {});
        const left = uncovered(spec, criteria);
        if (left.length) problems.push(`${id}: ${left.join(', ')} ${left.length > 1 ? 'are' : 'is'} in no flow's "criteria" and not in "skip"`);
        const inv = inventedNames(spec, root);
        report.invented[id] = inv;
        if (inv.length) problems.push(`${id}: these selector names are neither in spec.md nor in design.md: ${inv.join(' ')}`);
      }
      log({ type: 'plancheck_gate', ids, round: report.rounds, written: report.written, valid: report.valid, problems: problems.slice(0, 12) });
      if (!problems.length) { report.resolved = true; return { report }; }
      if (report.rounds >= maxRounds) { report.resolved = false; log({ type: 'plancheck_gate', ids, accepted: 'rounds', problems }); return { report }; }
      report.rounds += 1;
      return { message: `Not done yet. Fix these, then reply DONE:\n- ${problems.slice(0, 20).join('\n- ')}`, report };
    };
  };
  gate.needsShell = true;
  return gate;
}

/** The plan's text (spec, design), to tell a planned name from an invented one. */
function planText(root) {
  return ['spec.md', 'design.md', 'brief.md'].map((f) => { try { return fs.readFileSync(path.join(root, '.eccode/plan', f), 'utf8'); } catch { return ''; } }).join('\n');
}

/** Selector names of a check found neither in the code nor in the plan. */
function inventedNames(spec, root) {
  const n = checkrun.names(spec);
  const code = projmap.allNames(root);
  const plan = planText(root);
  // A plan name with a placeholder (cart_item_{product_id}, order-{id}) stands for every name of that
  // shape: cart_item_1 and cart_item_42 are planned names, not invented ones.
  const shapes = [...plan.matchAll(/([A-Za-z_][\w-]*?)\{[\w-]+\}([\w-]*)/g)].map((m) => new RegExp(`^${m[1].replace(/-/g, '\\-')}[\\w-]+${m[2].replace(/-/g, '\\-')}$`));
  const inPlan = (x) => new RegExp(`(^|[^\\w-])${x.replace(/[-]/g, '\\-')}($|[^\\w-])`).test(plan) || shapes.some((r) => r.test(x));
  return [
    ...n.ids.filter((x) => !code.ids.has(x) && !inPlan(x)).map((x) => `#${x}`),
    ...n.classes.filter((x) => !code.classes.has(x) && !inPlan(x)).map((x) => `.${x}`),
  ];
}

/** Criteria of the slice in no flow and not skipped. */
function uncovered(spec, ids) {
  const seen = new Set();
  for (const f of spec.flows || []) for (const c of f.criteria || []) seen.add(String(c));
  for (const c of Object.keys(spec.skip || {})) seen.add(c);
  return (ids || []).filter((x) => !seen.has(x));
}

/** The done gate of a JSON check step: well formed, names not invented, criteria covered, fails now. */
function makeCheckGateJson({ id, criteria = [], maxRounds = 2, timeoutMs = 180000, log = () => {} }) {
  const gate = ({ root, shell }) => {
    const report = { kind: 'check', id, format: 'json', rounds: 0, written: false, failsBefore: null, resolved: true, flows: 0, steps: 0, invented: [], skipped: [] };
    return async (text) => {
      const file = path.join(root, SMOKE_DIR, `${id}.json`);
      const refuse = (message) => {
        if (report.rounds >= maxRounds) { report.resolved = false; log({ type: 'check_gate', id, accepted: 'rounds' }); return { report }; }
        report.rounds += 1;
        return { message, report };
      };
      if (!fs.existsSync(file)) {
        report.written = false;
        if (/no browser check/i.test(String(text || ''))) return { report };
        return refuse(`Not done yet: there is no ${SMOKE_DIR}/${id}.json. Write it as your task says, or reply DONE: no browser check if nothing in this slice is seen in a browser.`);
      }
      report.written = true;
      let spec;
      try { spec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return refuse(`Not done yet: ${SMOKE_DIR}/${id}.json is not valid JSON: ${e.message}`); }
      const bad = checkrun.validate(spec);
      if (bad.length) return refuse(`Not done yet: ${SMOKE_DIR}/${id}.json is not a well-formed check:\n- ${bad.slice(0, 12).join('\n- ')}`);
      report.flows = spec.flows.length;
      report.steps = spec.flows.reduce((n, f) => n + f.steps.length, 0);
      report.skipped = Object.keys(spec.skip || {});
      const left = uncovered(spec, criteria);
      if (left.length) return refuse(`Not done yet: ${left.join(', ')} ${left.length > 1 ? 'are' : 'is'} in no flow's "criteria" and not in "skip". Check each criterion in a flow, or put it in "skip" with why no browser shows it.`);
      const inv = inventedNames(spec, root);
      report.invented = inv;
      if (inv.length) { log({ type: 'check_gate', id, invented: inv }); return refuse(`Not done yet: these selector names appear neither in the code nor in .eccode/plan/ (spec.md, design.md): ${inv.join(' ')}. Use the names the criteria, design.md or the project map give.`); }
      const cwd = shell.cwd;
      if (typeof cwd === 'string' && shell.root) shell.cwd = shell.root;
      const r = await shell.run(`/tmp/check ${quote(`${SMOKE_DIR}/${id}.json`)}`, { timeoutMs });
      if (typeof cwd === 'string' && shell.root) shell.cwd = cwd;
      if ([2, 64, 70].includes(r.exitCode)) return refuse(`Not done yet: the check did not run (a malformed check, or the app did not start):\n${tail(r.output, 1200)}`);
      report.failsBefore = r.exitCode !== 0;
      log({ type: 'check_gate', id, failsBefore: report.failsBefore, round: report.rounds, flows: report.flows, steps: report.steps });
      if (report.failsBefore) return { report };
      return refuse(`Not done yet: ${SMOKE_DIR}/${id}.json passes before the slice is built, so it does not check what the slice adds. Make its flows check each criterion of this slice in the page, run /tmp/check ${id} again (it must fail now), then reply DONE.\n${tail(r.output, 800)}`);
    };
  };
  gate.needsShell = true;
  return gate;
}

module.exports = { placePlanned, PLANNED_DIR, PLAN_CHECKS_TASK, makePlanChecksGate, CHECK_TASK_JSON, FROZEN_NOTE_JSON, CHECKFIX_TASK_JSON, makeCheckGateJson, inventedNames, uncovered, STEP_GUIDE, CHECK_TASK, FROZEN_NOTE, CHECKFIX_TASK, makeCheckGate, freezeChecks, snapshot, CHECK_RUN, isCheckRun, RUNS_NOTE, capRuns, SMOKE_DIR, SMOKE_NOTE, KIT_NOTE, UI_FILE, uiState, changedUi, scripts, startOf, makeSmokeGate };

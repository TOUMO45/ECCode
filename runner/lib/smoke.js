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
      if (except && f === `${except}.js`) continue;
      const was = frozen.get(f);
      if (!was) { fs.rmSync(path.join(dir, f), { force: true }); changed.push(f); } else if (!was.equals(buf)) { fs.writeFileSync(path.join(dir, f), was); changed.push(f); }
    }
    for (const [f, buf] of frozen) {
      if (except && f === `${except}.js`) continue;
      if (!now.has(f)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, f), buf); changed.push(f); }
    }
    if (except) { const own = now.get(`${except}.js`); if (own) frozen.set(`${except}.js`, own); }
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
  return fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map((f) => ({ id: f.replace(/\.js$/, ''), file: `${SMOKE_DIR}/${f}`, text: fs.readFileSync(path.join(dir, f), 'utf8') }));
}

/** The start command a script names in its "// start: <command>" line, or null. */
function startOf(text) {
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
function makeSmokeGate({ id, slice = true, maxRounds = 2, timeoutMs = 180000, kit = false, runCap = 0, log = () => {} }) {
  const runs = runCap > 0 ? { cap: runCap, runs: 0 } : null;
  const gate = ({ root, shell }) => {
    const before = uiState(root);
    const report = { kind: 'smoke', id, rounds: 0, ui: [], ran: [], failed: [], missing: false, resolved: true };
    return async () => {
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
        const r = await shell.run(kit ? `/tmp/smoke-run ${quote(s.file)}` : `/tmp/with-app ${quote(startOf(s.text) || start)} ${quote(`node ${s.file}`)}`, { timeoutMs });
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
      const earlier = report.failed.filter((x) => x !== id);
      return refuse([
        `Not done yet: the browser check${report.failed.length > 1 ? 's' : ''} ${report.failed.map((x) => `${SMOKE_DIR}/${x}.js`).join(', ')} failed when the harness ran ${report.failed.length > 1 ? 'them' : 'it'} just now.`,
        outputs.map((o) => `[${o.files.join(', ')}${o.files.length > 1 ? ': the same output' : ''}${o.own ? '' : ' (an earlier slice\'s check)'}]\n${o.body}`).join('\n\n').slice(-6000),
        earlier.length ? `A check of an earlier slice failed: your change broke that page, so fix your code and leave that check as it is (change it only where this slice's criteria change what the page must show).` : '',
        kit ? `Find the cause in the code, fix it, run the check again with /tmp/smoke-run, then reply DONE.` : 'Find the cause in the code, fix it, run the check again with /tmp/with-app, then reply DONE.',
      ].filter(Boolean).join('\n\n'));
    };
  };
  gate.needsShell = true;
  gate.runs = runs;
  return gate;
}

module.exports = { CHECK_TASK, FROZEN_NOTE, CHECKFIX_TASK, makeCheckGate, freezeChecks, snapshot, CHECK_RUN, isCheckRun, RUNS_NOTE, capRuns, SMOKE_DIR, SMOKE_NOTE, KIT_NOTE, UI_FILE, uiState, changedUi, scripts, startOf, makeSmokeGate };

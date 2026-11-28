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
function makeSmokeGate({ id, slice = true, maxRounds = 2, timeoutMs = 180000, log = () => {} }) {
  const gate = ({ root, shell }) => {
    const before = uiState(root);
    const report = { kind: 'smoke', id, rounds: 0, ui: [], ran: [], failed: [], missing: false, resolved: true };
    return async () => {
      const ui = changedUi(before, root);
      report.ui = ui.slice(0, 20);
      const all = scripts(root);
      const own = all.find((s) => s.id === id);
      const refuse = (message) => {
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
      for (const s of start ? all : []) {
        const r = await shell.run(`/tmp/with-app ${quote(startOf(s.text) || start)} ${quote(`node ${s.file}`)}`, { timeoutMs });
        report.ran.push(s.id);
        if (r.exitCode !== 0) { report.failed.push(s.id); outputs.push(`[${s.file}${s.id === id ? '' : ' (an earlier slice\'s check)'}] exit code ${r.exitCode}\n${tail(r.output, 1500)}`); }
      }
      log({ type: 'smoke_gate', id, ran: report.ran, failed: report.failed, round: report.rounds });
      if (!report.failed.length) { report.resolved = true; return { report }; }
      const earlier = report.failed.filter((x) => x !== id);
      return refuse([
        `Not done yet: the browser check${report.failed.length > 1 ? 's' : ''} ${report.failed.map((x) => `${SMOKE_DIR}/${x}.js`).join(', ')} failed when the harness ran ${report.failed.length > 1 ? 'them' : 'it'} just now.`,
        outputs.join('\n\n'),
        earlier.length ? `A check of an earlier slice failed: your change broke that page, so fix your code and leave that check as it is (change it only where this slice's criteria change what the page must show).` : '',
        'Find the cause in the code, fix it, run the check again with /tmp/with-app, then reply DONE.',
      ].filter(Boolean).join('\n\n'));
    };
  };
  gate.needsShell = true;
  return gate;
}

module.exports = { SMOKE_DIR, SMOKE_NOTE, UI_FILE, uiState, changedUi, scripts, startOf, makeSmokeGate };

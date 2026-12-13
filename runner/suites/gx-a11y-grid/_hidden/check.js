'use strict';
// The gx-a11y-grid suite's hidden check: node .bench-hidden/check.js
// Run in the project's root after the agent finished. It loads the project's grid.js in real Chromium
// (Playwright), one fresh page per test, drives it with real keyboard and mouse events and prints TAP:
// "ok N - <group>: <rule>" or "not ok N - ...", then "# tests", "# pass", "# fail". Exit 0 only when every
// test passed. A test that throws or exceeds its time limit fails alone.
//
// Playwright is not part of the project. It comes from this repository's shared toolchain
// (runner/suites/wb-express-brief20/_toolchain/node_modules, Playwright 1.63 with Chromium preinstalled under
// /opt/pw-browsers). The toolchain is looked for, in order: $GX_GRID_TOOLCHAIN (a node_modules directory),
// beside the suite ($ECCODE_BENCH_TASK_DIR/../../wb-express-brief20/...), beside this file when it runs from
// the suite, and the absolute path of this repository's checkout.
const fs = require('fs');
const path = require('path');

const root = process.cwd();
const TEST_MS = 8000; // one test
const BUDGET_MS = 215000; // the whole run; tests that would start after it fail at once

function toolchain() {
  const rel = ['wb-express-brief20', '_toolchain', 'node_modules'];
  const candidates = [
    process.env.GX_GRID_TOOLCHAIN,
    process.env.ECCODE_BENCH_TASK_DIR && path.join(process.env.ECCODE_BENCH_TASK_DIR, '..', '..', ...rel),
    path.join(__dirname, '..', '..', ...rel),
    path.join('/home/user/ECCode/runner/suites', ...rel),
  ].filter(Boolean);
  for (const c of candidates) {
    for (const mod of ['playwright-core', '@playwright/test', 'playwright']) {
      try {
        const pw = require(path.join(c, mod));
        if (pw && pw.chromium) return pw;
      } catch {
        // next
      }
    }
  }
  return null;
}

async function launch(pw) {
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync('/opt/pw-browsers')) process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/pw-browsers';
  try {
    return await pw.chromium.launch();
  } catch (e) {
    if (fs.existsSync('/opt/pw-browsers/chromium')) {
      const exe = fs.statSync('/opt/pw-browsers/chromium').isDirectory() ? null : '/opt/pw-browsers/chromium';
      if (exe) return pw.chromium.launch({ executablePath: exe });
    }
    throw e;
  }
}

const { makeT, PAGE_HTML, HELPERS } = require('./tests/harness.js');
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
for (const f of fs.readdirSync(path.join(__dirname, 'tests')).filter((f) => /^\d\d-.*\.js$/.test(f)).sort()) {
  require(path.join(__dirname, 'tests', f))(test);
}

const withTimeout = (p, ms, what) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what}: no answer in ${ms} ms`)), ms);
    p.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e)),
    );
  });

async function main() {
  const out = (s) => process.stdout.write(s + '\n');
  out('TAP version 13');
  let pass = 0;
  const report = (i, t, err) => {
    if (!err) pass++;
    out(`${err ? 'not ok' : 'ok'} ${i + 1} - ${t.name}`);
    if (err) out(`  # ${String((err && err.message) || err).split('\n').slice(0, 6).join('\n  # ')}`);
  };
  const gridFile = path.join(root, 'grid.js');
  const source = fs.existsSync(gridFile) ? fs.readFileSync(gridFile, 'utf8') : null;
  const pw = source === null ? null : toolchain();
  if (source === null || !pw) {
    const why = source === null ? 'grid.js is missing at the project root' : 'Playwright toolchain not found (set GX_GRID_TOOLCHAIN)';
    tests.forEach((t, i) => report(i, t, new Error(why)));
    out(`# tests ${tests.length}\n# pass 0\n# fail ${tests.length}`);
    process.exitCode = source === null ? 1 : 2;
    return;
  }
  const started = Date.now();
  let browser = await launch(pw);
  let context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  for (let i = 0; i < tests.length; i++) {
    const t = tests[i];
    if (Date.now() - started > BUDGET_MS) {
      report(i, t, new Error('not run: the whole run exceeded its time budget'));
      continue;
    }
    let page = null;
    let err = null;
    try {
      await withTimeout(
        (async () => {
          page = await context.newPage();
          page.setDefaultTimeout(2500);
          await page.setContent(PAGE_HTML);
          await page.addScriptTag({ content: HELPERS });
          await page.addScriptTag({ content: source }).catch(() => {});
          await t.fn(makeT(page));
        })(),
        TEST_MS,
        'test',
      );
    } catch (e) {
      err = e || new Error('failed');
    }
    report(i, t, err);
    let closed = false;
    if (page) closed = await withTimeout(page.close().then(() => true), 2000, 'close').catch(() => false);
    if (!closed) {
      // The page is stuck (a loop in grid.js) or the browser died: start a new browser.
      await withTimeout(browser.close(), 3000, 'close').catch(() => {});
      browser = await launch(pw);
      context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    }
  }
  await withTimeout(browser.close(), 5000, 'close').catch(() => {});
  out(`# tests ${tests.length}\n# pass ${pass}\n# fail ${tests.length - pass}`);
  process.exitCode = pass === tests.length ? 0 : 1;
}

main().then(
  () => setTimeout(() => process.exit(process.exitCode || 0), 50),
  (e) => {
    process.stdout.write(`Bail out! ${e && e.stack}\n`);
    process.exit(2);
  },
);

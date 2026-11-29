'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const smoke = require('../lib/smoke');
const sandbox = require('../lib/sandbox');
const { Shell } = require('../lib/tools');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-test-'));
const put = (root, file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
const fakeShell = (codes) => { const ran = []; return { ran, run: async (cmd) => { ran.push(cmd); const c = codes.length ? codes.shift() : 0; return { exitCode: c, output: c ? 'expected the counter 1, the page showed 0' : 'ok' }; } }; };

test('smoke: the start line of a script, and which files are what a browser shows', () => {
  assert.strictEqual(smoke.startOf('// start: rm -f /tmp/a.db && node index.js\nconst x = 1;'), 'rm -f /tmp/a.db && node index.js');
  assert.strictEqual(smoke.startOf('const x = 1;'), null);
  for (const f of ['views/home.pug', 'public/js/cart.js', 'public/css/a.css', 'src/components/Cart.tsx', 'index.html']) assert.ok(smoke.UI_FILE.test(f), f);
  for (const f of ['routes/cart/api.js', 'libs/db.js', 'index.js', 'libs/setup.sql']) assert.ok(!smoke.UI_FILE.test(f), f);
});

test('smoke gate: a step that changed nothing a browser shows is done without a check', async () => {
  const root = tmp();
  put(root, 'views/home.pug', 'h1 hi');
  const shell = fakeShell([]);
  const onDone = smoke.makeSmokeGate({ id: 'S2' })({ root, shell });
  put(root, 'routes/api.js', 'module.exports = 1;');
  const g = await onDone('DONE');
  assert.ok(!g.message);
  assert.deepStrictEqual(shell.ran, []);
  assert.strictEqual(g.report.missing, false);
});

test('smoke gate: a slice that changed a page and wrote no browser check is refused, at most maxRounds times', async () => {
  const root = tmp();
  const shell = fakeShell([]);
  const onDone = smoke.makeSmokeGate({ id: 'S3', maxRounds: 2 })({ root, shell });
  put(root, 'views/cart.pug', 'button.add Add');
  const a = await onDone('DONE');
  assert.match(a.message, /no browser check.*\.eccode\/smoke\/S3\.js/s);
  const b = await onDone('DONE');
  assert.ok(b.message);
  const c = await onDone('DONE');
  assert.ok(!c.message, 'after the rounds DONE is accepted, and the report says it was not resolved');
  assert.strictEqual(c.report.resolved, false);
  assert.strictEqual(c.report.missing, true);
});

test('smoke gate: runs the slice\'s check and every earlier one; a failing one is sent back with its output', async () => {
  const root = tmp();
  put(root, '.eccode/smoke/S1.js', '// start: node index.js\n');
  const shell = fakeShell([1, 0, 0, 0]);
  const onDone = smoke.makeSmokeGate({ id: 'S2' })({ root, shell });
  put(root, 'public/js/cart.js', 'x');
  put(root, '.eccode/smoke/S2.js', '// start: node index.js\n');
  const a = await onDone('DONE');
  assert.strictEqual(shell.ran.length, 2);
  assert.match(shell.ran[0], /^\/tmp\/with-app 'node index\.js' 'node \.eccode\/smoke\/S1\.js'$/);
  assert.match(a.message, /S1\.js.*failed/s);
  assert.match(a.message, /the page showed 0/);
  assert.match(a.message, /earlier slice.*fix your code/s);
  const b = await onDone('DONE');
  assert.ok(!b.message);
  assert.deepStrictEqual(b.report.failed, []);
  assert.strictEqual(b.report.resolved, true);
});

test('smoke gate: a check with no start line is refused; a wave\'s gate asks for no script of its own', async () => {
  const root = tmp();
  const shell = fakeShell([]);
  const onDone = smoke.makeSmokeGate({ id: 'S2' })({ root, shell });
  put(root, 'views/a.pug', 'p');
  put(root, '.eccode/smoke/S2.js', 'const x = 1;');
  assert.match((await onDone('DONE')).message, /first line.*\/\/ start:/s);
  const root2 = tmp();
  put(root2, '.eccode/smoke/S1.js', '// start: node index.js\n');
  const shell2 = fakeShell([0]);
  const wave = smoke.makeSmokeGate({ id: 'W2', slice: false })({ root: root2, shell: shell2 });
  put(root2, 'views/a.pug', 'p');
  const g = await wave('DONE');
  assert.ok(!g.message);
  assert.deepStrictEqual(g.report.ran, ['S1']);
});

// The bug of run f1, for real: the button stays disabled after the first click. The API is
// right (a request to it passes); only a second click in a browser shows it.
const APP = (fixed) => `const http = require('http');
let n = 0;
http.createServer((req, res) => {
  if (req.url === '/api/add') { n += 1; res.end(JSON.stringify({ count: n })); return; }
  res.setHeader('content-type', 'text/html');
  res.end('<button class="add">Add</button><span class="count">0</span><script>const b=document.querySelector(".add");b.onclick=()=>{b.disabled=true;fetch("/api/add").then(r=>r.json()).then(d=>{document.querySelector(".count").textContent=d.count;${fixed ? 'b.disabled=false;' : ''}})}</script>');
}).listen(process.env.PORT, '127.0.0.1');
`;
const CHECK = `// start: node index.js
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(process.env.URL + '/');
    for (const want of ['1', '2']) {
      await page.click('.add');
      await page.waitForFunction((w) => document.querySelector('.count').textContent === w, want);
    }
    console.log('ok');
  } catch (e) { console.log('FAILED: ' + e.message.split('\\n')[0]); process.exitCode = 1; } finally { await browser.close(); }
})();
`;
test('smoke gate (real browser): a button that works once is caught, and passes when fixed', { skip: !sandbox.bwrapWorks(), timeout: 120000 }, async (t) => {
  const root = tmp();
  put(root, 'index.js', APP(false));
  const shell = new Shell({ root, isolate: true, timeoutMs: 60000 });
  const pw = await shell.run('node -e "require(\'playwright\').chromium.launch().then((b) => b.close()).then(() => console.log(\'pw-ok\'))"');
  if (!/pw-ok/.test(pw.output)) { t.skip('playwright and its browser are not on this machine'); return; }
  const onDone = smoke.makeSmokeGate({ id: 'S1' })({ root, shell });
  put(root, 'public/app.js', '// the page script');
  put(root, '.eccode/smoke/S1.js', CHECK);
  const api = await shell.run('/tmp/with-app \'node index.js\' \'curl -s $URL/api/add\'');
  assert.match(api.output, /"count":1/, 'the API alone looks right');
  const a = await onDone('DONE');
  assert.match(a.message || '', /S1\.js failed/);
  assert.match(a.message, /FAILED: /);
  put(root, 'index.js', APP(true));
  const b = await onDone('DONE');
  assert.ok(!b.message, b.message);
  assert.deepStrictEqual(b.report.ran, ['S1']);
});

// PROTOCOL A48: the kit and /tmp/smoke-run, in the isolated shell with a real browser.
const KIT_CHECK = [
  '// start: node index.js',
  "const { smoke } = require('/tmp/smoke-kit.js');",
  'smoke(async ({ go, click, text }) => {',
  "  await go('/');",
  "  await click('.add'); await text('.count', '1');",
  "  await click('.add'); await text('.count', '2');",
  '});',
  '',
].join('\n');

test('smoke kit (real browser): a short check catches a button that works once, says what the page showed, and passes when fixed', { skip: !sandbox.bwrapWorks(), timeout: 120000 }, async (t) => {
  const root = tmp();
  put(root, 'index.js', APP(false));
  const shell = new Shell({ root, isolate: true, timeoutMs: 60000 });
  const pw = await shell.run('node -e "require(\'playwright\').chromium.launch().then((b) => b.close()).then(() => console.log(\'pw-ok\'))"');
  if (!/pw-ok/.test(pw.output)) { t.skip('playwright and its browser are not on this machine'); return; }
  put(root, '.eccode/smoke/S1.js', KIT_CHECK);
  const bad = await shell.run('/tmp/smoke-run .eccode/smoke/S1.js');
  assert.notStrictEqual(bad.exitCode, 0);
  assert.match(bad.output, /FAIL check 4 failed: click \.add/);
  assert.match(bad.output, /the page showed: present but disabled/);
  assert.ok(bad.output.split('\n').length <= 30, 'only the end of the output');
  const onDone = smoke.makeSmokeGate({ id: 'S1', kit: true })({ root, shell });
  put(root, 'public/app.js', '// the page script');
  const a = await onDone('DONE');
  assert.match(a.message || '', /S1\.js failed/);
  assert.match(a.message, /smoke-run/);
  put(root, 'index.js', APP(true));
  const good = await shell.run('/tmp/smoke-run .eccode/smoke/S1.js');
  assert.strictEqual(good.exitCode, 0, good.output);
  assert.match(good.output, /PASS: 5 checks/);
  const b = await onDone('DONE');
  assert.ok(!b.message, b.message);
});

test('smoke-run: a check with no start line is refused with how to write it', { skip: !sandbox.bwrapWorks() }, async () => {
  const root = tmp();
  put(root, '.eccode/smoke/S1.js', "const { smoke } = require('/tmp/smoke-kit.js');\n");
  const shell = new Shell({ root, isolate: true, timeoutMs: 30000 });
  const r = await shell.run('/tmp/smoke-run .eccode/smoke/S1.js');
  assert.strictEqual(r.exitCode, 65);
  assert.match(r.output, /first line .* must be: \/\/ start:/);
});

test('check runs (A51): which commands are runs of a browser check', () => {
  for (const c of ["/tmp/with-app 'node scripts/dev.js . $PORT' 'node .eccode/smoke/S11.js' 2>&1 | tail -30", 'node ./.eccode/smoke/S2.js', "/tmp/smoke-run .eccode/smoke/S3.js", 'cd /x && node ".eccode/smoke/S1.js" > /tmp/o.txt']) assert.ok(smoke.isCheckRun(c), c);
  for (const c of ['sed -n 1,40p .eccode/smoke/S10.js', 'cat .eccode/smoke/S1.js', 'node --check .eccode/smoke/S11.js', 'grep -n login .eccode/smoke/S11.js', 'node scripts/dev.js']) assert.ok(!smoke.isCheckRun(c), c);
});

test('check runs (A51): counted, told how many are left, refused past the cap; other calls pass through', async () => {
  const calls = [];
  const execute = async (name, input) => { calls.push(input.command || input.path); return { content: 'FAIL: expected 1, saw 0', isError: false, full: 'x', meta: { exitCode: 0 } }; };
  const state = { cap: 2, runs: 0 };
  const run = smoke.capRuns(execute, state);
  const cmd = "/tmp/with-app 'npm start' 'node .eccode/smoke/S4.js' | tail -5";
  const a = await run('bash', { command: cmd });
  assert.match(a.content, /run 1 of 2/);
  const r = await run('bash', { command: 'cat .eccode/smoke/S4.js' });
  assert.doesNotMatch(r.content, /run \d of/);
  const b = await run('bash', { command: cmd });
  assert.match(b.content, /last of this step's 2 browser-check runs: reply DONE/);
  const c = await run('bash', { command: cmd });
  assert.strictEqual(c.isError, true);
  assert.match(c.content, /^Not run: .*reply DONE now/);
  assert.strictEqual(calls.filter((x) => /smoke\/S4/.test(x) && !/^cat/.test(x)).length, 2, 'the third run is not made');
  const e = await run('str_replace_based_edit_tool', { command: 'view', path: 'a.js' });
  assert.strictEqual(e.content, 'FAIL: expected 1, saw 0');
});

test('check runs (A51): once the runs are used, the gate runs the checks once, records the failure, and accepts', async () => {
  const root = tmp();
  put(root, '.eccode/smoke/S5.js', '// start: node index.js\n');
  const shell = fakeShell([1, 1]);
  const gate = smoke.makeSmokeGate({ id: 'S5', runCap: 1 });
  assert.deepStrictEqual(gate.runs, { cap: 1, runs: 0 });
  const onDone = gate({ root, shell });
  const a = await onDone('DONE');
  assert.ok(a.message, 'runs left: a failing check is sent back as before');
  gate.runs.runs = 1;
  const b = await onDone('DONE');
  assert.ok(!b.message);
  assert.strictEqual(b.report.resolved, false);
  assert.deepStrictEqual(b.report.failed, ['S5']);
  assert.strictEqual(shell.ran.length, 2);
  assert.strictEqual(smoke.makeSmokeGate({ id: 'S6' }).runs, null, 'no cap: no counter');
});

test('check runs (A51): the capped note asks for a short check and names the cap; it names nothing of the benchmark', () => {
  const n = smoke.RUNS_NOTE('S7', 3);
  assert.match(n, /3 to 6 checks \(under 80 lines\)/);
  assert.doesNotMatch(n, /5 to 15 checks/);
  assert.match(n, /at most 3 times in this step/);
  assert.doesNotMatch(n, /order|refund|cart|admin|product/i);
});

test('A53: the gate runs from the repository root whatever the builder last cd\'d to, and keeps its directory', async () => {
  const root = tmp();
  put(root, '.eccode/smoke/S1.js', '// start: node index.js\n');
  const seen = [];
  const shell = { root, cwd: path.join(root, 'public'), run: async () => { seen.push(shell.cwd); return { exitCode: 0, output: 'ok' }; } };
  const g = await smoke.makeSmokeGate({ id: 'S2' })({ root, shell })('DONE');
  assert.ok(!g.message);
  assert.deepStrictEqual(seen, [root]);
  assert.strictEqual(shell.cwd, path.join(root, 'public'));
});

test('A53: several checks failing with the same output are reported once', async () => {
  const root = tmp();
  for (const id of ['S1', 'S2', 'S3']) put(root, `.eccode/smoke/${id}.js`, '// start: node index.js\n');
  const shell = { run: async () => ({ exitCode: 1, output: 'Error: Cannot find module express' }) };
  const g = await smoke.makeSmokeGate({ id: 'S3' })({ root, shell })('DONE');
  assert.strictEqual(g.message.split('Cannot find module').length - 1, 1);
  assert.match(g.message, /S1\.js, \.eccode\/smoke\/S2\.js, \.eccode\/smoke\/S3\.js: the same output/);
});

test('A53 frozen: a change to .eccode/smoke/ is undone after the call and the result says so; the step\'s own check may change', async () => {
  const root = tmp();
  put(root, '.eccode/smoke/S1.js', 'one');
  put(root, '.eccode/smoke/S2.js', 'two');
  const execute = async (name, input) => { input.act(); return { content: 'ok', isError: false }; };
  const run = smoke.freezeChecks(execute, root, { except: 'S2' });
  const a = await run('bash', { act: () => { put(root, '.eccode/smoke/S1.js', 'weakened'); put(root, '.eccode/smoke/dbg.js', 'x'); } });
  assert.match(a.content, /frozen: the change to (S1\.js, dbg\.js|dbg\.js, S1\.js) was undone/);
  assert.strictEqual(fs.readFileSync(path.join(root, '.eccode/smoke/S1.js'), 'utf8'), 'one');
  assert.ok(!fs.existsSync(path.join(root, '.eccode/smoke/dbg.js')));
  const b = await run('bash', { act: () => { put(root, '.eccode/smoke/S2.js', 'fixed'); fs.rmSync(path.join(root, '.eccode/smoke/S1.js')); } });
  assert.match(b.content, /S1\.js was undone/);
  assert.strictEqual(fs.readFileSync(path.join(root, '.eccode/smoke/S2.js'), 'utf8'), 'fixed');
  assert.strictEqual(fs.readFileSync(path.join(root, '.eccode/smoke/S1.js'), 'utf8'), 'one');
  const c = await run('bash', { act: () => {} });
  assert.strictEqual(c.content, 'ok');
});

test('A53 frozen: the check step\'s gate wants a parsing script that fails before the slice is built', async () => {
  const root = tmp();
  const codes = [];
  const shell = { root, cwd: root, ran: [], run: async (cmd) => { shell.ran.push(cmd); const c = codes.shift(); return { exitCode: c, output: c ? 'expected .refund-button, saw nothing' : 'all passed' }; } };
  const done = smoke.makeCheckGate({ id: 'S3' })({ root, shell });
  assert.match((await done('DONE')).message, /there is no \.eccode\/smoke\/S3\.js/);
  put(root, '.eccode/smoke/S3.js', "// start: npm start\nconsole.log('x')\n");
  codes.push(0, 0);
  assert.match((await done('DONE')).message, /passes before the slice is built/);
  codes.push(0, 1);
  const g = await done('DONE');
  assert.ok(!g.message);
  assert.strictEqual(g.report.failsBefore, true);
  assert.match(shell.ran[0], /^node --check/);
  const root2 = tmp();
  const none = await smoke.makeCheckGate({ id: 'S4' })({ root: root2, shell })('DONE: no browser check');
  assert.ok(!none.message);
  assert.strictEqual(none.report.written, false);
});

test('A53 frozen: the notes name nothing of the benchmark', () => {
  const t = smoke.CHECK_TASK({ design: '# Design', slice: { id: 'S2', title: 't' }, criteria: [{ id: 'AC1', text: 'x' }], done: [], files: '' }) + smoke.FROZEN_NOTE('S2') + smoke.CHECKFIX_TASK({ slice: { id: 'S2', title: 't' }, criteria: [], failed: ['S2'], output: '', said: '' });
  assert.doesNotMatch(t, /order|refund|cart|admin|pug|express/i, "\"product\" is the generic word the slice task uses too");
  assert.match(t, /must fail now/);
  assert.match(t, /CHECK DISPUTE:/);
});

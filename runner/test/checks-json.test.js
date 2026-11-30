'use strict';
// PROTOCOL A55: browser checks as data, the fixed runner, the project map, and the gates around them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const checkrun = require('../lib/checkrun');
const projmap = require('../lib/projmap');
const smoke = require('../lib/smoke');
const sandbox = require('../lib/sandbox');
const { Shell } = require('../lib/tools');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'checks-json-'));
const put = (root, file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
const fakeShell = (results) => { const ran = []; return { ran, run: async (cmd) => { ran.push(cmd); return results.length ? results.shift() : { exitCode: 0, output: 'ok' }; } }; };

const SPEC = {
  start: 'node index.js',
  flows: [{ name: 'add twice', criteria: ['AC1'], steps: [{ goto: '/' }, { click: '.add' }, { expectText: '.count', equals: '1' }, { click: '.add' }, { expectText: '.count', equals: '2' }] }],
};

test('A55 runner: a malformed check is named step by step', () => {
  assert.deepStrictEqual(checkrun.validate(SPEC), []);
  const bad = checkrun.validate({ flows: [{ name: 'x', criteria: [], steps: [{ goto: '/', click: '.a' }, { fill: '#u' }, { expectText: '.c' }, { tap: '.b' }] }] });
  const text = bad.join('\n');
  assert.match(text, /"start" must be/);
  assert.match(text, /"criteria" must list/);
  assert.match(text, /step 1: exactly one of/);
  assert.match(text, /step 2: fill needs "value"/);
  assert.match(text, /step 3: expectText needs "equals" or "contains"/);
  assert.match(text, /step 4: exactly one of/);
  assert.deepStrictEqual(checkrun.validate([]), ['the file is not a JSON object']);
});

test('A55 runner: the names a check uses, without the texts in its selectors', () => {
  const n = checkrun.names({ flows: [{ steps: [{ click: 'button.add-to-cart:has-text("Add .x")' }, { expectText: '#order_7 .price', equals: '9' }, { goto: '/a.b' }, { fill: 'input[name="q.z"]', value: '1' }, { click: '#product_in_order_${pid} .title' }] }] });
  assert.deepStrictEqual(n.ids.sort(), ['order_7']);
  assert.deepStrictEqual(n.classes.sort(), ['add-to-cart', 'price', 'title']);
  assert.strictEqual(checkrun.fill('u${run}-${id}', { run: 'r1', id: 7 }), 'ur1-7');
  assert.strictEqual(checkrun.pick({ order: { items: [{ id: 3 }] } }, '$.order.items.0.id'), 3);
});

test('A55 project map: routes, tables with columns, and the names each view uses', () => {
  const root = tmp();
  put(root, 'index.js', "app.use('/api/orders', require('./routes/orders'));\napp.get('/login', (q, s) => s.render('login'));");
  put(root, 'routes/orders.js', "router.post('/:id/pay', pay);\nrouter.get('/', list);");
  put(root, 'libs/setup.sql', 'CREATE TABLE IF NOT EXISTS orders (\n  id INTEGER PRIMARY KEY,\n  status TEXT CHECK(status IN (\'a\',\'b\')),\n  total REAL,\n  FOREIGN KEY (id) REFERENCES x(id)\n);\n');
  put(root, 'views/order.pug', 'div.order-row#order-main\n  span.order-status= status\n  button.pay-my-order Pay');
  put(root, 'public/js/order.js', "document.querySelector('.order-price'); el.classList.add('paid');");
  put(root, 'node_modules/x/index.js', "app.get('/hidden', f)");
  const map = projmap.projectMap(root);
  assert.match(map, /USE \/api\/orders {2}\(index\.js\)/);
  assert.match(map, /POST \/:id\/pay {2}\(routes\/orders\.js\)/);
  assert.match(map, /orders\(id, status, total\)/);
  assert.match(map, /views\/order\.pug: #order-main .*\.order-row.*\.order-status.*\.pay-my-order/);
  assert.match(map, /public\/js\/order\.js: .*\.order-price.*\.paid/);
  assert.doesNotMatch(map, /hidden/);
  const all = projmap.allNames(root);
  assert.ok(all.classes.has('pay-my-order') && all.ids.has('order-main'));
});

function checkRoot() {
  const root = tmp();
  put(root, 'views/home.pug', 'button.add Add\nspan.count 0');
  put(root, '.eccode/plan/spec.md', '- AC1: clicking .add raises .count\n- AC2: the total shows in #cart-total');
  return root;
}

test('A55 check gate: uncovered criteria and invented names are refused before any run', async () => {
  const root = checkRoot();
  const shell = fakeShell([{ exitCode: 1, output: 'FAIL "add twice"' }]);
  const onDone = smoke.makeCheckGateJson({ id: 'S1', criteria: ['AC1', 'AC2'] })({ root, shell });
  put(root, '.eccode/smoke/S1.json', JSON.stringify(SPEC));
  const a = await onDone('DONE');
  assert.match(a.message, /AC2 is in no flow's "criteria" and not in "skip"/);
  put(root, '.eccode/smoke/S1.json', JSON.stringify({ ...SPEC, flows: [...SPEC.flows, { name: 'total', criteria: ['AC2'], steps: [{ goto: '/' }, { expectText: '.cart-sum', contains: '9' }] }] }));
  const b = await onDone('DONE');
  assert.match(b.message, /appear neither in the code nor in \.eccode\/plan\/.*\.cart-sum/);
  assert.deepStrictEqual(shell.ran, []);
  put(root, '.eccode/smoke/S1.json', JSON.stringify({ ...SPEC, flows: [...SPEC.flows, { name: 'total', criteria: ['AC2'], steps: [{ goto: '/' }, { expectText: '#cart-total', contains: '9' }] }] }));
  const c = await onDone('DONE');
  assert.ok(!c.message, c.message);
  assert.strictEqual(c.report.failsBefore, true);
  assert.strictEqual(c.report.flows, 2);
  assert.match(shell.ran[0], /^\/tmp\/check '\.eccode\/smoke\/S1\.json'$/);
});

test('A55 check gate: a check that passes before the build, or does not run, is refused; skip covers a criterion', async () => {
  const root = checkRoot();
  const shell = fakeShell([{ exitCode: 70, output: 'with-app: the app did not answer' }, { exitCode: 0, output: '1 of 1 flows pass' }, { exitCode: 1, output: 'FAIL' }]);
  const onDone = smoke.makeCheckGateJson({ id: 'S1', criteria: ['AC1', 'AC2'], maxRounds: 3 })({ root, shell });
  put(root, '.eccode/smoke/S1.json', JSON.stringify({ ...SPEC, skip: { AC2: 'a total computed on the server only' } }));
  assert.match((await onDone('DONE')).message, /did not run/);
  assert.match((await onDone('DONE')).message, /passes before the slice is built/);
  const r = await onDone('DONE');
  assert.ok(!r.message);
  assert.deepStrictEqual(r.report.skipped, ['AC2']);
  put(root, '.eccode/smoke/S1.json', '{ not json');
  assert.match((await smoke.makeCheckGateJson({ id: 'S1', criteria: ['AC1'] })({ root, shell: fakeShell([]) })('DONE')).message, /not valid JSON/);
});

test('A55 slice gate: a dispute while the own check fails ends the gate at once', async () => {
  const root = tmp();
  put(root, '.eccode/smoke/S1.json', JSON.stringify(SPEC));
  const fail = { exitCode: 1, output: 'FAIL "add twice" (AC1) at step 3' };
  const shell = fakeShell([fail, fail]);
  const onDone = smoke.makeSmokeGate({ id: 'S1', slice: false, fuse: true, dispute: true })({ root, shell });
  const a = await onDone('DONE');
  assert.match(a.message, /run the check again with \/tmp\/check S1/);
  assert.match(a.message, /CHECK DISPUTE:/);
  assert.match(shell.ran[0], /^\/tmp\/check '\.eccode\/smoke\/S1\.json'$/);
  const b = await onDone('DONE\nCHECK DISPUTE: flow "add twice" step 3 compares a string with a number');
  assert.ok(!b.message);
  assert.strictEqual(b.report.disputed, true);
  assert.strictEqual(b.report.resolved, false);
});

test('A55 slice gate: a round that does not lower the failing flows ends the gate; one that does goes on', async () => {
  const root = tmp();
  put(root, '.eccode/smoke/S1.json', JSON.stringify(SPEC));
  const two = { exitCode: 1, output: 'FAIL "a"\nFAIL "b"' };
  const one = { exitCode: 1, output: 'FAIL "a"' };
  const shell = fakeShell([two, one, one]);
  const onDone = smoke.makeSmokeGate({ id: 'S1', slice: false, maxRounds: 5, fuse: true, dispute: true })({ root, shell });
  assert.ok((await onDone('DONE')).message, 'round 1 refuses');
  assert.ok((await onDone('DONE')).message, '2 -> 1 failing flows: progress, another round');
  const c = await onDone('DONE');
  assert.ok(!c.message);
  assert.strictEqual(c.report.fused, true);
  assert.deepStrictEqual(c.report.flowsFailing, [2, 1, 1]);
});

test('A55 freeze: the own JSON check may change in its step, the others are restored', async () => {
  const root = tmp();
  put(root, '.eccode/smoke/S1.json', '{"a":1}');
  put(root, '.eccode/smoke/S2.json', '{"b":1}');
  const exec = smoke.freezeChecks(async () => { put(root, '.eccode/smoke/S1.json', '{"a":2}'); put(root, '.eccode/smoke/S2.json', '{"b":2}'); return { content: 'ok' }; }, root, { except: 'S2' });
  const out = await exec('bash', {});
  assert.strictEqual(fs.readFileSync(path.join(root, '.eccode/smoke/S1.json'), 'utf8'), '{"a":1}');
  assert.strictEqual(fs.readFileSync(path.join(root, '.eccode/smoke/S2.json'), 'utf8'), '{"b":2}');
  assert.match(out.content, /the change to S1\.json was undone/);
  assert.deepStrictEqual(smoke.scripts(root).map((x) => [x.id, x.json]), [['S1', true], ['S2', true]]);
  assert.strictEqual(smoke.startOf(JSON.stringify(SPEC)), 'node index.js');
});

test('A55 tasks: the check task asks for JSON and gives the map; the note and checkfix name /tmp/check', () => {
  const root = checkRoot();
  const t = smoke.CHECK_TASK_JSON({ design: 'DESIGN', slice: { id: 'S1', title: 'Cart' }, criteria: [{ id: 'AC1', text: 'x' }], done: [], files: '', root });
  assert.match(t, /Write \.eccode\/smoke\/S1\.json/);
  assert.match(t, /Project map/);
  assert.match(t, /\/tmp\/check S1/);
  assert.doesNotMatch(t, /require\('playwright'\)/);
  assert.match(smoke.FROZEN_NOTE_JSON('S1', root), /CHECK DISPUTE: \(flow, step, why\)/);
  assert.match(smoke.CHECKFIX_TASK_JSON({ slice: { id: 'S1', title: 'Cart' }, criteria: [], failed: ['S1'], output: 'FAIL', root }), /\/tmp\/check S1/);
});

// The fixed runner against a real page, in the isolated shell, with /tmp/check.
const APP = `const http = require('http');
let n = 0;
http.createServer((req, res) => {
  req.url = req.url.split('?')[0];
  if (req.url === '/api/add' && req.method === 'POST') { n += 1; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ count: n, id: 'x' + n })); return; }
  if (req.url === '/api/add') { res.statusCode = 405; res.end('no'); return; }
  res.setHeader('content-type', 'text/html');
  res.end('<button class="add">Add</button><span class="count">0</span><script>const b=document.querySelector(".add");b.onclick=()=>{b.disabled=true;fetch("/api/add",{method:"POST"}).then(r=>r.json()).then(d=>{document.querySelector(".count").textContent=d.count})}</script>');
}).listen(process.env.PORT, '127.0.0.1');
`;
test('A55 runner (real browser): a button that works once fails at the exact step; requests save values', { skip: !sandbox.bwrapWorks(), timeout: 120000 }, async (t) => {
  const root = tmp();
  put(root, 'index.js', APP);
  const shell = new Shell({ root, isolate: true, timeoutMs: 90000 });
  const pw = await shell.run('node -e "require(\'playwright\').chromium.launch().then((b) => b.close()).then(() => console.log(\'pw-ok\'))"');
  if (!/pw-ok/.test(pw.output)) { t.skip('playwright and its browser are not on this machine'); return; }
  put(root, '.eccode/smoke/S1.json', JSON.stringify({
    start: 'node index.js',
    flows: [
      SPEC.flows[0],
      { name: 'api', criteria: ['AC2'], steps: [{ request: '/api/add', method: 'POST', expectStatus: 200, save: { got: 'id' } }, { request: '/api/add?x=${got}', expectStatus: 405 }, { request: '/api/add', expectStatus: 200 }] },
    ],
  }));
  const r = await shell.run('/tmp/check S1');
  assert.strictEqual(r.exitCode, 1, r.output);
  assert.match(r.output, /FAIL "add twice" \(AC1\) at step 4: \{"click":"\.add"\}/);
  assert.match(r.output, /expected: click on \.add to work|expected: \.add/);
  assert.match(r.output, /FAIL "api" \(AC2\) at step 3/);
  assert.match(r.output, /expected: GET \/api\/add status 200\n {2}saw: 405/);
  assert.match(r.output, /0 of 2 flows pass/);
  put(root, '.eccode/smoke/S1.json', JSON.stringify(SPEC).replace('"equals":"2"', '"equals":"1"').replace(/,\{"click":"\.add"\},\{"expectText":"\.count","equals":"1"\}\]/, ']'));
  const ok = await shell.run('/tmp/check S1');
  assert.strictEqual(ok.exitCode, 0, ok.output);
  assert.match(ok.output, /1 of 1 flows pass/);
  put(root, '.eccode/smoke/S1.json', '{"flows": 3}');
  const bad = await shell.run('/tmp/check S1');
  assert.strictEqual(bad.exitCode, 2, bad.output);
});

test('round 5 runner fixes (real browser): a goto after a login that redirects by script; a saved value inside {"data": ...}', { timeout: 120000 }, async (t) => {
  let chromium;
  try { chromium = require('playwright').chromium; const b = await chromium.launch(); await b.close(); } catch { t.skip('playwright and its browser are not on this machine'); return; }
  const http = require('http');
  const page = (h, script = '') => `<!doctype html><html><body><h1>${h}</h1>${script}</body></html>`;
  const server = http.createServer((q, s) => {
    const send = (code, type, body) => { s.writeHead(code, { 'content-type': type }); s.end(body); };
    if (q.url === '/login') return send(200, 'text/html', page('Login', '<button id="go">go</button><script>document.getElementById("go").onclick=async()=>{await fetch("/api/login",{method:"POST"});location.assign("/home")}</script>'));
    if (q.url === '/api/login') return setTimeout(() => send(200, 'application/json', '{"ok":true}'), 400);
    if (q.url === '/home') return send(200, 'text/html', page('Home'));
    if (q.url === '/products') return setTimeout(() => send(200, 'text/html', page('Products')), 900);
    if (q.url === '/api/item') return send(200, 'application/json', '{"success":true,"data":{"id":7,"status":"new"}}');
    const m = /^\/p\/(\w+)$/.exec(q.url);
    if (m) return send(200, 'text/html', page(m[1]));
    return send(404, 'text/html', page('none'));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const spec = { start: 'x', flows: [{ name: 'login then products, then a saved id', criteria: ['AC1'], steps: [
      { goto: '/login' }, { click: '#go' }, { goto: '/products' }, { expectText: 'h1', equals: 'Products' }, { expectUrl: '', equals: '/products' },
      { request: '/api/item', method: 'POST', expectStatus: 200, save: { iid: 'id' }, expectJson: { status: 'new' } },
      { goto: '/p/${iid}' }, { expectText: 'h1', equals: '7' },
    ] }] };
    const r = await checkrun.runSpec(spec, base, { chromium });
    assert.deepStrictEqual(r.failed, [], r.lines.join('\n'));
  } finally { server.close(); }
});

test('round 5: "not" on expectVisible means hidden; "not" where it means nothing is refused', { timeout: 120000 }, async (t) => {
  assert.match(checkrun.validate({ start: 'x', flows: [{ name: 'f', criteria: ['AC1'], steps: [{ click: '.a', not: true }] }] }).join('\n'), /"not" works only with expectText, expectVisible and expectHidden/);
  assert.deepStrictEqual(checkrun.validate({ start: 'x', flows: [{ name: 'f', criteria: ['AC1'], steps: [{ expectVisible: '.a', not: true }] }] }), []);
  let chromium;
  try { chromium = require('playwright').chromium; const b = await chromium.launch(); await b.close(); } catch { t.skip('playwright and its browser are not on this machine'); return; }
  const http = require('http');
  const server = http.createServer((q, s) => { s.writeHead(200, { 'content-type': 'text/html' }); s.end('<h1>Product</h1><form class="comment-form" hidden></form>'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const r = await checkrun.runSpec({ start: 'x', flows: [
      { name: 'hidden form', criteria: ['AC1'], steps: [{ goto: '/' }, { expectVisible: '.comment-form', not: true }] },
      { name: 'visible title', criteria: ['AC1'], steps: [{ goto: '/' }, { expectVisible: 'h1', not: true }] },
    ] }, base, { chromium, timeout: 1500 });
    assert.deepStrictEqual(r.failed.map((f) => f.flow), ['visible title'], r.lines.join('\n'));
  } finally { server.close(); }
});

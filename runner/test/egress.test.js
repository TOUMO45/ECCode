'use strict';
// The network of a Claude Code build (PROTOCOL A87): the filtering proxy and the loopback-to-socket bridge.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { execFile } = require('child_process');
const { DENY, denied, denyList, connectHost, proxy, bridge } = require('../lib/egress');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'egress-'));
const listen = (srv, where = 0) => new Promise((r) => (typeof where === 'string' ? srv.listen(where, r) : srv.listen(where, '127.0.0.1', r)));

/** CONNECT through the proxy's socket; resolves to {status, body, socket}. */
function connect(sock, target) {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: sock, method: 'CONNECT', path: target });
    req.on('connect', (res, socket, head) => {
      if (res.statusCode !== 200) {
        // The body of a refused CONNECT arrives as the "head" bytes, then on the socket.
        let body = String(head || ''); socket.on('data', (d) => { body += d; }); socket.on('end', () => resolve({ status: res.statusCode, body })); socket.on('close', () => resolve({ status: res.statusCode, body }));
        return;
      }
      resolve({ status: 200, socket });
    });
    req.on('error', reject);
    req.end();
  });
}

const echoServer = async () => { const s = net.createServer((c) => c.pipe(c)); await listen(s); return s; };
const say = (socket, text) => new Promise((r) => { socket.once('data', (d) => r(String(d))); socket.write(text); });

test('A87 the filter denies GitHub, the model providers and Anthropic, with their subdomains, and nothing else', () => {
  for (const h of ['github.com', 'API.GitHub.com.', 'codeload.github.com', 'raw.githubusercontent.com', 'openrouter.ai', 'inference.dahl.global', 'api.anthropic.com', 'claude.ai']) assert.ok(denied(h), h);
  for (const h of ['registry.npmjs.org', 'notgithub.com', 'github.com.evil.example', 'pypi.org', 'localhost']) assert.ok(!denied(h), h);
  assert.strictEqual(connectHost('github.com:443'), 'github.com');
  assert.strictEqual(connectHost('[::1]:8080'), '::1');
});

test('A91 --deny-also adds hosts to the default list; --deny replaces it', () => {
  const also = denyList(null, ['registry.npmjs.org', 'unpkg.com', 'github.com']);
  for (const h of DENY) assert.ok(also.includes(h), h);
  assert.strictEqual(also.filter((h) => h === 'github.com').length, 1);
  assert.ok(denied('registry.npmjs.org', also));
  assert.ok(denied('cdn.unpkg.com', also));
  assert.ok(denied('api.anthropic.com', also));
  assert.ok(!denied('pypi.org', also));
  const only = denyList(['example.com'], ['unpkg.com']);
  assert.deepStrictEqual(only, ['example.com', 'unpkg.com']);
  assert.ok(!denied('github.com', only));
});

test('A87 the proxy refuses a tunnel to a denied host and passes one to an allowed host', async () => {
  const d = tmp();
  const echo = await echoServer();
  const p = await proxy({ socket: path.join(d, 'egress.sock'), logFile: path.join(d, 'egress.log') });
  try {
    const bad = await connect(p.address, 'github.com:443');
    assert.strictEqual(bad.status, 403);
    assert.match(bad.body, /Blocked by the build's network filter: github.com/);
    const ok = await connect(p.address, `127.0.0.1:${echo.address().port}`);
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(await say(ok.socket, 'ping'), 'ping');
    ok.socket.destroy();
    assert.deepStrictEqual(p.counts, { passed: 1, blocked: 1 });
    assert.match(fs.readFileSync(path.join(d, 'egress.log'), 'utf8'), /"blocked":"github.com","method":"CONNECT"/);
  } finally { await p.close(); echo.close(); }
});

test('A87 plain HTTP through the proxy: an allowed host is fetched, a denied one is refused', async () => {
  const d = tmp();
  const site = http.createServer((req, res) => res.end(`hello ${req.url}`));
  await listen(site);
  const p = await proxy({ socket: path.join(d, 'egress.sock') });
  const get = (url) => new Promise((resolve, reject) => {
    http.get({ socketPath: p.address, path: url, headers: { host: new URL(url).host } }, (res) => { let b = ''; res.on('data', (x) => { b += x; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); }).on('error', reject);
  });
  try {
    const ok = await get(`http://127.0.0.1:${site.address().port}/a?b=1`);
    assert.deepStrictEqual(ok, { status: 200, body: 'hello /a?b=1' });
    const bad = await get('http://raw.githubusercontent.com/x/y/main/z');
    assert.strictEqual(bad.status, 403);
  } finally { await p.close(); site.close(); }
});

test('A87 with an upstream proxy, a tunnel is asked of it, and its answer and data come back unchanged', async () => {
  const d = tmp();
  const seen = [];
  const upstream = net.createServer((c) => {
    c.once('data', (first) => {
      seen.push(String(first).split('\r\n')[0]);
      c.write('HTTP/1.1 200 Connection established\r\n\r\n');
      c.on('data', (x) => c.write(`up:${x}`));
    });
  });
  await listen(upstream);
  const p = await proxy({ upstream: `http://127.0.0.1:${upstream.address().port}`, socket: path.join(d, 'egress.sock') });
  try {
    const ok = await connect(p.address, 'registry.npmjs.org:443');
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(await say(ok.socket, 'x'), 'up:x');
    ok.socket.destroy();
    assert.deepStrictEqual(seen, ['CONNECT registry.npmjs.org:443 HTTP/1.1']);
    const bad = await connect(p.address, 'api.github.com:443');
    assert.strictEqual(bad.status, 403);
    assert.strictEqual(seen.length, 1, 'a denied host never reaches the upstream proxy');
  } finally { await p.close(); upstream.close(); }
});

test('A87 the bridge forwards a loopback port to a socket, then runs the command and returns its exit code', async () => {
  const d = tmp();
  const sock = path.join(d, 'router.sock');
  const srv = http.createServer((req, res) => res.end('via socket'));
  await listen(srv, sock);
  const port = await new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const b = await bridge([[port, sock]]);
  try {
    const body = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.strictEqual(body, 'via socket');
  } finally { await b.close(); }
  const cli = path.join(__dirname, '..', 'lib', 'egress.js');
  const code = `fetch('http://127.0.0.1:${port}/').then(r=>r.text()).then(t=>{console.log(t);process.exit(t==='via socket'?7:1)})`;
  const r = await new Promise((resolve) => execFile(process.execPath, [cli, 'bridge', `${port}=${sock}`, '--', process.execPath, '-e', code], (err, stdout) => resolve({ code: err ? err.code : 0, stdout })));
  assert.strictEqual(r.stdout.trim(), 'via socket');
  assert.strictEqual(r.code, 7);
  srv.close();
});

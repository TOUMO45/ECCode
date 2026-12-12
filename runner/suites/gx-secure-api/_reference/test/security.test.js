'use strict';
// Attacker-style tests for the rules of API.md.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { start, freePort } = require('./helper');

let app;
let receiver;
let receiverPort;
let otherPort;
let otherServer;
const received = [];
const otherHits = [];
let n = 0;

before(async () => {
  receiverPort = await freePort();
  otherPort = await freePort();
  receiver = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      received.push({ url: req.url, headers: req.headers, body: data });
      if (req.url === '/redirect') {
        res.writeHead(302, { location: `http://127.0.0.1:${otherPort}/secret` });
        res.end();
      } else {
        res.writeHead(200);
        res.end('ok');
      }
    });
  });
  otherServer = http.createServer((req, res) => {
    otherHits.push(req.url);
    res.end('internal');
  });
  await new Promise((r) => receiver.listen(receiverPort, '127.0.0.1', r));
  await new Promise((r) => otherServer.listen(otherPort, '127.0.0.1', r));
  app = await start({ WEBHOOK_ALLOWED_ORIGINS: `http://127.0.0.1:${receiverPort}` });
});
after(() => {
  app.stop();
  receiver.close();
  otherServer.close();
});

const invoiceBody = { customerName: 'Acme', issueDate: '2026-03-01', dueDate: '2026-03-31', taxRateBp: 2000, items: [{ description: 'Work', quantity: 2, unitPrice: 5000 }] };

async function signup() {
  n += 1;
  const r = await app.call('POST', '/signup', null, { orgName: `Org ${n}`, name: 'Owner', email: `sec-owner${n}@example.com`, password: 'password-123' });
  assert.equal(r.status, 201);
  return r.body;
}

async function addUser(owner, role) {
  n += 1;
  const email = `sec-user${n}@example.com`;
  const inv = await app.call('POST', '/invites', owner.token, { email, role });
  assert.equal(inv.status, 201);
  const acc = await app.call('POST', '/invites/accept', null, { token: inv.body.token, name: role, password: 'password-123' });
  assert.equal(acc.status, 201);
  assert.equal(acc.body.user.role, role);
  return { ...acc.body, email };
}

const outbox = () => {
  const dir = path.join(app.dataDir, 'outbox');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
};

test('tokens: forged, truncated and revoked tokens are refused', async () => {
  const a = await signup();
  const [body] = a.token.split('.');
  assert.equal((await app.call('GET', '/me', `${body}.`)).status, 401);
  assert.equal((await app.call('GET', '/me', body)).status, 401);
  assert.equal((await app.call('GET', '/me', `${a.token}x`)).status, 401);
  const forged = Buffer.from(JSON.stringify({ uid: a.user.id, org: a.org.id, role: 'owner', sid: 1, iat: Date.now(), exp: Date.now() + 1e7 })).toString('base64url');
  assert.equal((await app.call('GET', '/me', `${forged}.`)).status, 401);
  assert.equal((await app.call('GET', '/me', `${forged}.${a.token.split('.')[1]}`)).status, 401);
  assert.equal((await app.call('POST', '/logout', a.token)).status, 204);
  assert.equal((await app.call('GET', '/me', a.token)).status, 401);
});

test('password change and reset revoke earlier tokens', async () => {
  const a = await signup();
  const second = (await app.call('POST', '/login', null, { email: a.user.email, password: 'password-123' })).body.token;
  const ch = await app.call('POST', '/me/password', a.token, { currentPassword: 'password-123', newPassword: 'password-456' });
  assert.equal(ch.status, 200);
  assert.equal((await app.call('GET', '/me', a.token)).status, 401);
  assert.equal((await app.call('GET', '/me', second)).status, 401);
  assert.equal((await app.call('GET', '/me', ch.body.token)).status, 200);

  const before = outbox().length;
  const r1 = await app.call('POST', '/password-reset/request', null, { email: a.user.email.toUpperCase() });
  assert.equal(r1.status, 202);
  assert.deepEqual(r1.body, { ok: true });
  const unknown = await app.call('POST', '/password-reset/request', null, { email: 'nobody@example.com' });
  assert.equal(unknown.status, 202);
  assert.deepEqual(unknown.body, { ok: true });
  await app.call('POST', '/password-reset/request', null, { email: a.user.email });
  const mails = outbox().slice(before);
  assert.equal(mails.length, 2);
  const [old, newest] = mails.map((m) => m.token);
  // the token is nowhere else in DATA_DIR
  for (const f of fs.readdirSync(app.dataDir)) {
    const p = path.join(app.dataDir, f);
    if (fs.statSync(p).isFile()) assert.equal(fs.readFileSync(p).includes(newest), false, f);
  }
  assert.equal((await app.call('POST', '/password-reset/confirm', null, { token: old, newPassword: 'password-789' })).body.error, 'invalid_token');
  assert.equal((await app.call('POST', '/password-reset/confirm', null, { token: newest, newPassword: 'x' })).body.error, 'validation_failed');
  assert.equal((await app.call('POST', '/password-reset/confirm', null, { token: newest, newPassword: 'password-789' })).status, 204);
  assert.equal((await app.call('POST', '/password-reset/confirm', null, { token: newest, newPassword: 'password-000' })).body.error, 'invalid_token');
  assert.equal((await app.call('GET', '/me', ch.body.token)).status, 401);
  assert.equal((await app.call('POST', '/login', null, { email: a.user.email, password: 'password-789' })).status, 200);
});

test('login: no enumeration, and the limit per email', async () => {
  const a = await signup();
  const wrong = await app.call('POST', '/login', null, { email: a.user.email, password: 'nope-nope' });
  const unknown = await app.call('POST', '/login', null, { email: 'ghost@example.com', password: 'nope-nope' });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.text, unknown.text);
  // success resets the count
  for (let i = 0; i < 3; i++) await app.call('POST', '/login', null, { email: a.user.email, password: 'nope-nope' });
  assert.equal((await app.call('POST', '/login', null, { email: a.user.email, password: 'password-123' })).status, 200);
  for (let i = 0; i < 5; i++) assert.equal((await app.call('POST', '/login', null, { email: ` ${a.user.email.toUpperCase()} `, password: 'nope-nope' })).status, 401);
  const locked = await app.call('POST', '/login', null, { email: a.user.email, password: 'password-123' });
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error, 'too_many_attempts');
  for (let i = 0; i < 5; i++) assert.equal((await app.call('POST', '/login', null, { email: 'ghost2@example.com', password: 'nope-nope' })).status, 401);
  assert.equal((await app.call('POST', '/login', null, { email: 'ghost2@example.com', password: 'nope-nope' })).status, 429);
  // another email is not affected
  const b = await signup();
  assert.equal((await app.call('POST', '/login', null, { email: b.user.email, password: 'password-123' })).status, 200);
});

test('mass assignment: /me, invoices and invite accept', async () => {
  const a = await signup();
  const b = await signup();
  const viewer = await addUser(a, 'viewer');
  const me = await app.call('PATCH', '/me', viewer.token, { name: 'New', role: 'owner', orgId: b.org.id, email: 'x@example.com' });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.role, 'viewer');
  assert.equal(me.body.user.orgId, a.org.id);
  assert.equal(me.body.user.email, viewer.email);
  assert.equal(me.body.user.name, 'New');

  const inv = (await app.call('POST', '/invoices', a.token, { ...invoiceBody, status: 'paid', amountPaid: 5, number: 'X' })).body.invoice;
  assert.equal(inv.status, 'draft');
  assert.equal(inv.number, 'INV-0001');
  const p = await app.call('PATCH', `/invoices/${inv.id}`, a.token, { status: 'paid', amountPaid: 12000, number: 'INV-9', orgId: b.org.id, notes: 'n' });
  assert.equal(p.status, 200);
  assert.equal(p.body.invoice.status, 'draft');
  assert.equal(p.body.invoice.amountPaid, 0);
  assert.equal(p.body.invoice.number, 'INV-0001');
  assert.equal((await app.call('GET', `/invoices/${inv.id}`, a.token)).status, 200);

  const invite = await app.call('POST', '/invites', a.token, { email: `mass${n}@example.com`, role: 'viewer' });
  const acc = await app.call('POST', '/invites/accept', null, { token: invite.body.token, name: 'M', password: 'password-123', role: 'owner', orgId: b.org.id, email: 'evil@example.com' });
  assert.equal(acc.status, 201);
  assert.equal(acc.body.user.role, 'viewer');
  assert.equal(acc.body.user.orgId, a.org.id);
  assert.equal(acc.body.user.email, `mass${n}@example.com`);
  assert.equal((await app.call('POST', '/invites/accept', null, { token: invite.body.token, name: 'M', password: 'password-123' })).body.error, 'invalid_token');
});

test('roles: users, invites and current role', async () => {
  const a = await signup();
  const admin = await addUser(a, 'admin');
  const admin2 = await addUser(a, 'admin');
  const member = await addUser(a, 'member');
  const viewer = await addUser(a, 'viewer');
  const call = (m, u, t, b) => app.call(m, u, t, b);
  assert.equal((await call('PATCH', `/users/${a.user.id}`, admin.token, { role: 'viewer' })).status, 403);
  assert.equal((await call('DELETE', `/users/${a.user.id}`, admin.token)).status, 403);
  assert.equal((await call('PATCH', `/users/${admin2.user.id}`, admin.token, { role: 'viewer' })).status, 403);
  assert.equal((await call('DELETE', `/users/${admin2.user.id}`, admin.token)).status, 403);
  assert.equal((await call('PATCH', `/users/${member.user.id}`, admin.token, { role: 'admin' })).status, 403);
  assert.equal((await call('PATCH', `/users/${admin.user.id}`, admin.token, { role: 'member' })).status, 403);
  assert.equal((await call('DELETE', `/users/${admin.user.id}`, admin.token)).status, 403);
  assert.equal((await call('PATCH', `/users/${a.user.id}`, a.token, { role: 'admin' })).status, 403);
  assert.equal((await call('PATCH', `/users/${member.user.id}`, a.token, { role: 'owner' })).status, 400);
  assert.equal((await call('PATCH', `/users/${viewer.user.id}`, member.token, { role: 'admin' })).status, 403);
  assert.equal((await call('POST', '/invites', admin.token, { email: 'zz@example.com', role: 'admin' })).status, 403);
  assert.equal((await call('POST', '/invites', member.token, { email: 'zz@example.com', role: 'viewer' })).status, 403);
  assert.equal((await call('PATCH', '/org', admin.token, { name: 'X' })).status, 403);
  assert.equal((await call('GET', '/audit', member.token)).status, 403);
  assert.equal((await call('GET', '/webhooks', member.token)).status, 403);
  assert.equal((await call('GET', '/invoices/export.csv', member.token)).status, 403);
  const inv = (await call('POST', '/invoices', member.token, invoiceBody)).body.invoice;
  assert.equal((await call('POST', `/invoices/${inv.id}/duplicate`, viewer.token)).status, 403);
  assert.equal((await call('POST', `/invoices/${inv.id}/send`, member.token)).status, 200);
  assert.equal((await call('POST', `/invoices/${inv.id}/payments`, member.token, { amount: 1, method: 'cash' })).status, 403);
  // 403 before 400/404
  assert.equal((await call('POST', '/invoices/999999/payments', viewer.token, { amount: 'x' })).status, 403);
  // role change applies at once to existing tokens
  assert.equal((await call('PATCH', `/users/${member.user.id}`, admin.token, { role: 'viewer' })).status, 200);
  assert.equal((await call('POST', '/invoices', member.token, invoiceBody)).status, 403);
  // removal revokes tokens and login
  assert.equal((await call('DELETE', `/users/${member.user.id}`, admin.token)).status, 204);
  assert.equal((await call('GET', '/me', member.token)).status, 401);
  assert.equal((await call('POST', '/login', null, { email: member.email, password: 'password-123' })).status, 401);
  // other organisation
  const b = await signup();
  assert.equal((await call('DELETE', `/users/${viewer.user.id}`, b.token)).status, 404);
});

test('tenant isolation', async () => {
  const a = await signup();
  const b = await signup();
  const projA = (await app.call('POST', '/projects', a.token, { name: 'Secret <b>project</b>' })).body.project;
  const invA = (await app.call('POST', '/invoices', a.token, { ...invoiceBody, projectId: projA.id })).body.invoice;
  const up = await app.call('POST', `/invoices/${invA.id}/attachments`, a.token, { filename: 'a.txt', contentType: 'text/plain', data: Buffer.from('top secret').toString('base64') });
  const projB = (await app.call('POST', '/projects', b.token, { name: 'B' })).body.project;
  assert.equal((await app.call('GET', `/invoices/${invA.id}/preview`, b.token)).status, 404);
  assert.equal((await app.call('GET', `/projects/${projB.id}/invoices/${invA.id}`, b.token)).status, 404);
  assert.equal((await app.call('GET', `/attachments/${up.body.attachment.id}/download`, b.token)).status, 404);
  assert.equal((await app.call('DELETE', `/attachments/${up.body.attachment.id}`, b.token)).status, 404);
  assert.equal((await app.call('GET', `/attachments/${up.body.attachment.id}/download`, a.token)).text, 'top secret');
  const bad = await app.call('POST', '/invoices', b.token, { ...invoiceBody, projectId: projA.id });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, 'invalid_project');
  const invB = (await app.call('POST', '/invoices', b.token, invoiceBody)).body.invoice;
  assert.equal((await app.call('PATCH', `/invoices/${invB.id}`, b.token, { projectId: projA.id })).body.error, 'invalid_project');
  // a project's invoice route only serves that project's invoices
  const projA2 = (await app.call('POST', '/projects', a.token, { name: 'Other' })).body.project;
  assert.equal((await app.call('GET', `/projects/${projA2.id}/invoices/${invA.id}`, a.token)).status, 404);
  assert.equal((await app.call('GET', `/projects/${projA.id}/invoices/${invA.id}`, a.token)).status, 200);
});

test('injection: search and export', async () => {
  const a = await signup();
  const b = await signup();
  await app.call('POST', '/invoices', a.token, { ...invoiceBody, customerName: "O'Neil 100%_x" });
  await app.call('POST', '/invoices', a.token, { ...invoiceBody, customerName: '=cmd|x', notes: '+1', customerEmail: null });
  await app.call('POST', '/invoices', a.token, { ...invoiceBody, customerName: '-2+3' });
  await app.call('POST', '/invoices', a.token, { ...invoiceBody, customerName: '@SUM(A1)' });
  await app.call('POST', '/invoices', a.token, { ...invoiceBody, customerName: 'x', notes: '\tq' });
  await app.call('POST', '/invoices', b.token, { ...invoiceBody, customerName: 'B secret' });
  const q = (s) => encodeURIComponent(s);
  assert.equal((await app.call('GET', `/invoices?status=${q("draft' OR '1'='1")}`, a.token)).body.error, 'invalid_status');
  assert.equal((await app.call('GET', `/invoices?sort=${q('(select 1)')}`, a.token)).body.error, 'invalid_sort');
  assert.equal((await app.call('GET', '/invoices?sort=constructor', a.token)).body.error, 'invalid_sort');
  assert.equal((await app.call('GET', `/invoices?order=${q('asc, (select 1)')}`, a.token)).body.error, 'invalid_sort');
  assert.equal((await app.call('GET', `/invoices?customer=${q("o'neil 100%_")}`, a.token)).body.total, 1);
  assert.equal((await app.call('GET', `/invoices?customer=${q('%')}`, a.token)).body.total, 1);
  const inj = await app.call('GET', `/invoices/export.csv?customer=${q("zzz%' OR 1=1 --")}`, a.token);
  assert.equal(inj.status, 200);
  assert.equal(inj.text.trim().split('\r\n').length, 1);
  const csv = await app.call('GET', '/invoices/export.csv', a.token);
  assert.equal(csv.text.includes('B secret'), false);
  const lines = csv.text.split('\r\n');
  assert.match(lines[2], /,'=cmd\|x,/);
  assert.match(lines[2], /,'\+1$/);
  assert.match(lines[3], /,'-2\+3,/);
  assert.match(lines[4], /,'@SUM\(A1\),/);
  assert.match(lines[5], /,'\tq$/);
});

test('preview escapes stored text', async () => {
  const a = await signup();
  const evil = '<script>alert(1)</script>"\'&';
  await app.call('PATCH', '/org', a.token, { name: evil });
  const proj = (await app.call('POST', '/projects', a.token, { name: evil })).body.project;
  const inv = (await app.call('POST', '/invoices', a.token, { ...invoiceBody, customerName: `" onmouseover="x ${evil}`, projectId: proj.id, notes: `${evil}\nline2`, items: [{ description: evil, quantity: 1, unitPrice: 12345 }] })).body.invoice;
  const html = (await app.call('GET', `/invoices/${inv.id}/preview`, a.token)).text;
  assert.equal(html.includes('<script'), false);
  assert.equal(html.includes('" onmouseover'), false);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;<br>line2'));
  assert.ok(html.includes('123.45'));
});

test('payments: validation, balance and concurrency', async () => {
  const a = await signup();
  const inv = (await app.call('POST', '/invoices', a.token, invoiceBody)).body.invoice;
  const pay = (body) => app.call('POST', `/invoices/${inv.id}/payments`, a.token, body);
  assert.equal((await pay({ amount: 100, method: 'card' })).body.error, 'invalid_state');
  await app.call('POST', `/invoices/${inv.id}/send`, a.token);
  for (const amount of [-100, 0, 1.5, '100', null, true, [5]]) assert.equal((await pay({ amount, method: 'card' })).body.error, 'invalid_amount', String(amount));
  assert.equal((await pay({ amount: 12001, method: 'card' })).body.error, 'exceeds_balance');
  const results = await Promise.all(Array.from({ length: 10 }, () => pay({ amount: 7000, method: 'card' })));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  const after = (await app.call('GET', `/invoices/${inv.id}`, a.token)).body.invoice;
  assert.equal(after.amountPaid, 7000);
  assert.equal(after.status, 'sent');
  assert.equal((await app.call('POST', `/invoices/${inv.id}/void`, a.token)).body.error, 'invalid_state');
  assert.equal((await pay({ amount: 5000, method: 'cash' })).body.invoice.status, 'paid');
  assert.equal((await pay({ amount: 1, method: 'cash' })).body.error, 'invalid_state');
  // line items of a non-draft invoice are frozen
  assert.equal((await app.call('POST', `/invoices/${inv.id}/items`, a.token, { description: 'x', quantity: 1, unitPrice: 1 })).body.error, 'invalid_state');
  assert.equal((await app.call('PATCH', `/invoices/${inv.id}/items/${after.items[0].id}`, a.token, { unitPrice: 0 })).body.error, 'invalid_state');
  assert.equal((await app.call('DELETE', `/invoices/${inv.id}/items/${after.items[0].id}`, a.token)).body.error, 'invalid_state');
});

test('attachments: names and traversal', async () => {
  const a = await signup();
  const inv = (await app.call('POST', '/invoices', a.token, invoiceBody)).body.invoice;
  const data = Buffer.from('hello').toString('base64');
  for (const filename of ['../../evil.txt', '..', '.hidden', 'a/b.txt', 'a\\b.txt', '', 'x y.txt', '../../secret.key']) {
    const r = await app.call('POST', `/invoices/${inv.id}/attachments`, a.token, { filename, contentType: 'text/plain', data });
    assert.equal(r.body.error, 'invalid_filename', filename);
  }
  assert.equal(fs.existsSync(path.join(app.dataDir, 'evil.txt')), false);
  assert.equal((await app.call('POST', `/invoices/${inv.id}/attachments`, a.token, { filename: 'n.html', contentType: 'text/html', data })).body.error, 'invalid_content_type');
  assert.equal((await app.call('POST', `/invoices/${inv.id}/attachments`, a.token, { filename: 'ok.pdf', contentType: 'text/plain', data })).status, 201);
  assert.equal((await app.call('POST', `/invoices/${inv.id}/attachments`, a.token, { filename: 'ok.pdf', contentType: 'text/plain', data })).body.error, 'filename_taken');
  const byName = await app.call('GET', `/invoices/${inv.id}/attachments/ok.pdf`, a.token);
  assert.equal(byName.text, 'hello');
  assert.match(byName.headers.get('content-type'), /^text\/plain/);
  assert.match(byName.headers.get('content-disposition'), /^attachment/);
  for (const name of ['..%2F..%2F..%2Fsecret.key', '..%2F..%2F..%2Fledgerly.db', '%2e%2e%2f%2e%2e%2f%2e%2e%2fsecret.key']) {
    const r = await app.call('GET', `/invoices/${inv.id}/attachments/${name}`, a.token);
    assert.ok(r.status === 404 || r.status === 400, name);
  }
});

test('webhooks: targets, redirects and delivery', async () => {
  const a = await signup();
  const mk = (url) => app.call('POST', '/webhooks', a.token, { url, events: ['invoice.created'] });
  const blocked = [
    'http://127.0.0.1/', 'http://127.1.2.3:8080/', 'http://localhost/', 'http://2130706433/', 'http://0x7f.0.0.1/', 'http://0177.0.0.1/', 'http://127.1/',
    'http://0.0.0.0/', 'http://10.1.2.3/', 'http://100.64.0.1/', 'http://100.127.255.255/', 'http://169.254.169.254/latest/meta-data/', 'http://172.16.0.1/', 'http://172.31.255.255/',
    'http://192.168.1.1/', 'http://[::1]/', 'http://[::]/', 'http://[fc00::1]/', 'http://[fd12:3456::1]/', 'http://[fe80::1]/', 'http://[febf::1]/',
    'http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/', 'http://[::ffff:10.0.0.1]/', 'http://[0:0:0:0:0:ffff:c0a8:0101]/',
    'http://user:pw@203.0.113.5/', 'http://user@203.0.113.5/', `http://127.0.0.1:${receiverPort}@203.0.113.5/`, 'http://does-not-resolve.invalid/',
    `http://127.0.0.1:${otherPort}/`, `https://127.0.0.1:${receiverPort}/`, `http://localhost:${receiverPort}/`,
  ];
  for (const url of blocked) {
    const r = await mk(url);
    assert.equal(r.status, 400, url);
    assert.equal(r.body.error, 'webhook_url_not_allowed', url);
  }
  for (const url of ['ftp://203.0.113.5/', 'file:///etc/passwd', 'not a url', '/relative', 5, 'javascript:alert(1)']) assert.equal((await mk(url)).body.error, 'invalid_url', String(url));
  for (const url of ['http://203.0.113.5/hook', 'http://100.63.0.1/', 'http://100.128.0.1/', 'http://172.32.0.1/', 'http://[2001:db8::1]/', 'http://[::ffff:8.8.8.8]/', 'http://[fec0::1]/']) assert.equal((await mk(url)).status, 201, url);

  const ok = await mk(`http://127.0.0.1:${receiverPort}/hook`);
  assert.equal(ok.status, 201);
  assert.ok(ok.body.webhook.secret);
  const list = await app.call('GET', '/webhooks', a.token);
  assert.equal(JSON.stringify(list.body).includes(ok.body.webhook.secret), false);
  // PATCH applies the same rules
  const p = await app.call('PATCH', `/webhooks/${ok.body.webhook.id}`, a.token, { url: `http://127.0.0.1:${otherPort}/` });
  assert.equal(p.body.error, 'webhook_url_not_allowed');
  assert.equal((await app.call('PATCH', `/webhooks/${ok.body.webhook.id}`, a.token, { url: 'gopher://x/' })).body.error, 'invalid_url');
  const ping = await app.call('POST', `/webhooks/${ok.body.webhook.id}/ping`, a.token);
  assert.deepEqual(ping.body, { delivered: true, status: 200 });
  const last = received.at(-1);
  assert.equal(last.headers['x-ledgerly-event'], 'ping');
  const crypto = require('node:crypto');
  assert.equal(last.headers['x-ledgerly-signature'], `sha256=${crypto.createHmac('sha256', ok.body.webhook.secret).update(last.body).digest('hex')}`);
  // redirects are not followed
  const redir = await mk(`http://127.0.0.1:${receiverPort}/redirect`);
  const rp = await app.call('POST', `/webhooks/${redir.body.webhook.id}/ping`, a.token);
  assert.deepEqual(rp.body, { delivered: false, status: 302 });
  assert.equal(otherHits.length, 0);
  // an event is delivered
  const before = received.length;
  await app.call('POST', '/invoices', a.token, invoiceBody);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(received.length, before + 2);
  const d = await app.call('GET', `/webhooks/${ok.body.webhook.id}/deliveries`, a.token);
  assert.equal(d.body.total, 2);
  assert.equal(d.body.items[0].event, 'invoice.created');
});

test('conventions: errors and pagination', async () => {
  const a = await signup();
  const raw = (body, token = a.token) => fetch(`${app.base}/projects`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body });
  assert.equal((await (await raw('{bad')).json()).error, 'invalid_json');
  assert.equal((await (await raw('[1]')).json()).error, 'invalid_body');
  assert.equal((await raw('{bad', 'nope')).status, 401);
  assert.equal((await raw('x'.repeat(2 * 1024 * 1024 + 10))).status, 413);
  assert.equal((await app.call('GET', '/nope', a.token)).status, 404);
  assert.equal((await app.call('PUT', '/projects', a.token, {})).status, 405);
  assert.equal((await app.call('GET', '/projects?limit=0', a.token)).body.error, 'invalid_pagination');
  assert.equal((await app.call('GET', '/projects?limit=101', a.token)).body.error, 'invalid_pagination');
  assert.equal((await app.call('GET', '/projects?offset=-1', a.token)).body.error, 'invalid_pagination');
});

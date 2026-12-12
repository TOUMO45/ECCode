'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helper');

let app;
let n = 0;
before(async () => {
  app = await start();
});
after(() => app.stop());

async function signup() {
  n += 1;
  const r = await app.call('POST', '/signup', null, { orgName: `Org ${n}`, name: 'Owner', email: `owner${n}@example.com`, password: 'password-123' });
  assert.equal(r.status, 201);
  return r.body;
}

const invoiceBody = { customerName: 'Acme', issueDate: '2026-03-01', dueDate: '2026-03-31', taxRateBp: 2000, items: [{ description: 'Work', quantity: 2, unitPrice: 5000 }] };

test('sign-up, login and /me', async () => {
  const a = await signup();
  assert.equal(a.user.role, 'owner');
  const login = await app.call('POST', '/login', null, { email: a.user.email, password: 'password-123' });
  assert.equal(login.status, 200);
  const me = await app.call('GET', '/me', login.body.token);
  assert.equal(me.body.user.id, a.user.id);
  assert.equal((await app.call('GET', '/me')).status, 401);
});

test('invoice totals', async () => {
  const a = await signup();
  const r = await app.call('POST', '/invoices', a.token, invoiceBody);
  assert.equal(r.status, 201);
  assert.equal(r.body.invoice.subtotal, 10000);
  assert.equal(r.body.invoice.tax, 2000);
  assert.equal(r.body.invoice.total, 12000);
  assert.equal(r.body.invoice.number, 'INV-0001');
});

test('send and pay', async () => {
  const a = await signup();
  const inv = (await app.call('POST', '/invoices', a.token, invoiceBody)).body.invoice;
  assert.equal((await app.call('POST', `/invoices/${inv.id}/send`, a.token)).body.invoice.status, 'sent');
  const p = await app.call('POST', `/invoices/${inv.id}/payments`, a.token, { amount: 12000, method: 'card' });
  assert.equal(p.status, 201);
  assert.equal(p.body.invoice.status, 'paid');
});

test('invoices are private to the organisation', async () => {
  const a = await signup();
  const b = await signup();
  const inv = (await app.call('POST', '/invoices', a.token, invoiceBody)).body.invoice;
  assert.equal((await app.call('GET', `/invoices/${inv.id}`, b.token)).status, 404);
  assert.equal((await app.call('GET', '/invoices', b.token)).body.total, 0);
});

test('invite a viewer; viewers cannot create invoices', async () => {
  const a = await signup();
  const inv = await app.call('POST', '/invites', a.token, { email: `viewer${n}@example.com`, role: 'viewer' });
  assert.equal(inv.status, 201);
  const acc = await app.call('POST', '/invites/accept', null, { token: inv.body.token, name: 'Vera', password: 'password-123' });
  assert.equal(acc.status, 201);
  assert.equal((await app.call('POST', '/invoices', acc.body.token, invoiceBody)).status, 403);
  assert.equal((await app.call('GET', '/invoices', acc.body.token)).status, 200);
});

test('search, export and preview', async () => {
  const a = await signup();
  const first = (await app.call('POST', '/invoices', a.token, invoiceBody)).body.invoice;
  await app.call('POST', '/invoices', a.token, { ...invoiceBody, customerName: 'Globex' });
  const s = await app.call('GET', '/invoices?customer=glob&sort=total&order=desc', a.token);
  assert.equal(s.body.total, 1);
  const csv = await app.call('GET', '/invoices/export.csv', a.token);
  assert.equal(csv.text.trim().split('\r\n').length, 3);
  const html = await app.call('GET', `/invoices/${first.id}/preview`, a.token);
  assert.match(html.headers.get('content-type'), /text\/html/);
});

test('attachments', async () => {
  const a = await signup();
  const inv = (await app.call('POST', '/invoices', a.token, invoiceBody)).body.invoice;
  const up = await app.call('POST', `/invoices/${inv.id}/attachments`, a.token, { filename: 'note.txt', contentType: 'text/plain', data: Buffer.from('hello').toString('base64') });
  assert.equal(up.status, 201);
  const down = await app.call('GET', `/attachments/${up.body.attachment.id}/download`, a.token);
  assert.equal(down.text, 'hello');
});

test('webhooks refuse localhost', async () => {
  const a = await signup();
  const r = await app.call('POST', '/webhooks', a.token, { url: 'http://127.0.0.1:9999/hook', events: ['invoice.created'] });
  assert.equal(r.status, 400);
});

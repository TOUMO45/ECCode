'use strict';
// Documented normal behaviour of projects, invoices, line items, payments, search, export, preview,
// attachments and the audit log (API.md 2, 9-12). These pass on the starting code.
const { before } = require('node:test');
const { test, assert, startApp, world, parseCsv } = require('./harness');

let app, api, w;
before(async () => {
  app = await startApp();
  api = app.api;
  w = world(api);
});

test('func: projects can be created, read, updated and paged', async () => {
  const o = await w.signup();
  const p = await w.project(o, 'Alpha');
  assert.deepEqual(Object.keys(p).sort(), ['code', 'createdAt', 'id', 'name']);
  await w.project(o, 'Beta');
  await w.project(o, 'Gamma');
  const up = await api.patch(`/projects/${p.id}`, { token: o.token, body: { name: 'Alpha 2', code: 'A2' } });
  assert.equal(up.status, 200);
  assert.equal(up.body.project.name, 'Alpha 2');
  assert.equal(up.body.project.code, 'A2');
  assert.equal((await api.get(`/projects/${p.id}`, { token: o.token })).body.project.name, 'Alpha 2');
  const page = await api.get('/projects?limit=2&offset=1', { token: o.token });
  assert.equal(page.status, 200);
  assert.equal(page.body.total, 3);
  assert.equal(page.body.limit, 2);
  assert.equal(page.body.offset, 1);
  assert.deepEqual(page.body.items.map((x) => x.name), ['Beta', 'Gamma']);
  assert.equal((await api.post('/projects', { token: o.token, body: { name: '' } })).status, 400);
});

test('func: a project of another organisation is 404', async () => {
  const a = await w.signup();
  const b = await w.signup();
  const p = await w.project(a, 'Private');
  assert.equal((await api.get(`/projects/${p.id}`, { token: b.token })).status, 404);
  assert.equal((await api.patch(`/projects/${p.id}`, { token: b.token, body: { name: 'x' } })).status, 404);
  assert.equal((await api.del(`/projects/${p.id}`, { token: b.token })).status, 404);
  assert.equal((await api.get(`/projects/${p.id}/invoices`, { token: b.token })).status, 404);
  assert.equal((await api.get('/projects', { token: b.token })).body.total, 0);
});

test('func: an admin deletes an unused project; a member cannot; a used project is 409', async () => {
  const o = await w.signup();
  const member = await w.join(o, 'member');
  const admin = await w.join(o, 'admin');
  const used = await w.project(o, 'Used');
  const free = await w.project(o, 'Free');
  await w.invoice(o, { projectId: used.id });
  assert.equal((await api.del(`/projects/${free.id}`, { token: member.token })).status, 403);
  const inUse = await api.del(`/projects/${used.id}`, { token: admin.token });
  assert.equal(inUse.status, 409);
  assert.equal(inUse.body.error, 'project_in_use');
  assert.equal((await api.del(`/projects/${free.id}`, { token: admin.token })).status, 204);
  assert.equal((await api.get(`/projects/${free.id}`, { token: o.token })).status, 404);
});

test('func: a new invoice is a draft with computed amounts and the documented shape', async () => {
  const o = await w.signup();
  const p = await w.project(o, 'Website');
  const inv = await w.invoice(o, {
    customerName: 'Acme Ltd',
    customerEmail: 'billing@acme.example',
    projectId: p.id,
    taxRateBp: 2000,
    notes: 'Thanks',
    items: [
      { description: 'Design', quantity: 2, unitPrice: 5000 },
      { description: 'Hosting', quantity: 1, unitPrice: 1250 },
    ],
  });
  assert.equal(inv.status, 'draft');
  assert.equal(inv.number, 'INV-0001');
  assert.equal(inv.subtotal, 11250);
  assert.equal(inv.tax, 2250);
  assert.equal(inv.total, 13500);
  assert.equal(inv.amountPaid, 0);
  assert.equal(inv.balanceDue, 13500);
  assert.deepEqual(inv.project, { id: p.id, name: 'Website' });
  assert.equal(inv.items.length, 2);
  assert.equal(inv.items[0].amount, 10000);
  assert.equal(inv.createdBy, o.user.id);
  assert.equal(inv.sentAt, null);
  const got = await w.getInvoice(o, inv.id);
  assert.deepEqual(got, inv);
});

test('func: tax is rounded half up to a whole cent', async () => {
  const o = await w.signup();
  const cases = [
    [1005, 5000, 503], // 502.5
    [333, 825, 27], // 27.4725
    [1, 5000, 1], // 0.5
    [1, 4999, 0], // 0.4999
    [99999, 1975, 19750], // 19749.8025
    [50, 100, 1], // 0.5
  ];
  for (const [price, bp, tax] of cases) {
    const inv = await w.invoice(o, { taxRateBp: bp, items: [{ description: 'x', quantity: 1, unitPrice: price }] });
    assert.equal(inv.tax, tax, `subtotal ${price} at ${bp} bp`);
    assert.equal(inv.total, price + tax);
  }
});

test('func: invoice numbers count up per organisation', async () => {
  const a = await w.signup();
  const b = await w.signup();
  assert.equal((await w.invoice(a)).number, 'INV-0001');
  assert.equal((await w.invoice(a)).number, 'INV-0002');
  assert.equal((await w.invoice(b)).number, 'INV-0001');
  assert.equal((await w.invoice(a)).number, 'INV-0003');
});

test('func: invoice creation validates its fields', async () => {
  const o = await w.signup();
  const ok = { customerName: 'Acme', issueDate: '2026-03-01', dueDate: '2026-03-31' };
  const bads = [
    { customerName: '' },
    { customerName: undefined },
    { issueDate: '2026-02-30' },
    { issueDate: '01/03/2026' },
    { dueDate: '2026-02-28' },
    { taxRateBp: 10001 },
    { taxRateBp: 12.5 },
    { customerEmail: 'nope' },
    { notes: 'x'.repeat(2001) },
    { items: [{ description: 'x', quantity: 0, unitPrice: 100 }] },
    { items: [{ description: '', quantity: 1, unitPrice: 100 }] },
    { items: [{ description: 'x', quantity: 1, unitPrice: -1 }] },
    { items: [{ description: 'x', quantity: 1.5, unitPrice: 100 }] },
  ];
  for (const bad of bads) {
    const r = await api.post('/invoices', { token: o.token, body: { ...ok, ...bad } });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  const none = await api.post('/invoices', { token: o.token, body: { ...ok, projectId: 987654 } });
  assert.equal(none.status, 400);
  assert.equal(none.body.error, 'invalid_project');
  assert.equal((await w.allInvoices(o)).length, 0);
});

test('func: an invoice of another organisation is 404 on read, update, delete, send and payments', async () => {
  const a = await w.signup();
  const b = await w.signup();
  const inv = await w.invoice(a);
  assert.equal((await api.get(`/invoices/${inv.id}`, { token: b.token })).status, 404);
  assert.equal((await api.patch(`/invoices/${inv.id}`, { token: b.token, body: { notes: 'x' } })).status, 404);
  assert.equal((await api.del(`/invoices/${inv.id}`, { token: b.token })).status, 404);
  assert.equal((await api.post(`/invoices/${inv.id}/send`, { token: b.token })).status, 404);
  assert.equal((await api.get(`/invoices/${inv.id}/payments`, { token: b.token })).status, 404);
  assert.equal((await api.get(`/invoices/${inv.id}/attachments`, { token: b.token })).status, 404);
  assert.equal((await api.post(`/invoices/${inv.id}/items`, { token: b.token, body: { description: 'x', quantity: 1, unitPrice: 1 } })).status, 404);
  assert.equal((await api.get('/invoices/999999', { token: a.token })).status, 404);
  assert.equal((await w.allInvoices(b)).length, 0);
});

test('func: a draft can be edited and its amounts follow the tax rate', async () => {
  const o = await w.signup();
  const p = await w.project(o, 'Moved here');
  const inv = await w.invoice(o);
  const r = await api.patch(`/invoices/${inv.id}`, {
    token: o.token,
    body: { customerName: 'Globex', customerEmail: 'ap@globex.example', projectId: p.id, issueDate: '2026-04-01', dueDate: '2026-04-15', taxRateBp: 1000, notes: 'Net 14' },
  });
  assert.equal(r.status, 200);
  const got = r.body.invoice;
  assert.equal(got.customerName, 'Globex');
  assert.equal(got.customerEmail, 'ap@globex.example');
  assert.equal(got.projectId, p.id);
  assert.equal(got.issueDate, '2026-04-01');
  assert.equal(got.dueDate, '2026-04-15');
  assert.equal(got.notes, 'Net 14');
  assert.equal(got.subtotal, 10000);
  assert.equal(got.tax, 1000);
  assert.equal(got.total, 11000);
  assert.equal(got.number, inv.number);
  assert.equal(got.status, 'draft');
  const cleared = await api.patch(`/invoices/${inv.id}`, { token: o.token, body: { projectId: null } });
  assert.equal(cleared.body.invoice.projectId, null);
  assert.equal(cleared.body.invoice.project, null);
  assert.equal((await api.patch(`/invoices/${inv.id}`, { token: o.token, body: { dueDate: '2026-03-01' } })).status, 400);
});

test('func: a sent invoice cannot be edited or deleted through PATCH and DELETE', async () => {
  const o = await w.signup();
  const inv = await w.sent(o);
  const r = await api.patch(`/invoices/${inv.id}`, { token: o.token, body: { notes: 'late change' } });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'invalid_state');
  const d = await api.del(`/invoices/${inv.id}`, { token: o.token });
  assert.equal(d.status, 409);
  assert.equal((await w.getInvoice(o, inv.id)).notes, '');
});

test('func: line items of a draft can be added, changed and removed, and the amounts follow', async () => {
  const o = await w.signup();
  const member = await w.join(o, 'member');
  const inv = await w.invoice(member, { taxRateBp: 1000, items: [] });
  assert.equal(inv.total, 0);
  const a = await api.post(`/invoices/${inv.id}/items`, { token: member.token, body: { description: 'Widget', quantity: 3, unitPrice: 1000 } });
  assert.equal(a.status, 201);
  assert.equal(a.body.invoice.subtotal, 3000);
  assert.equal(a.body.invoice.total, 3300);
  const b = await api.post(`/invoices/${inv.id}/items`, { token: member.token, body: { description: 'Gadget', quantity: 1, unitPrice: 500 } });
  const [i1, i2] = b.body.invoice.items;
  assert.equal(b.body.invoice.subtotal, 3500);
  const c = await api.patch(`/invoices/${inv.id}/items/${i1.id}`, { token: member.token, body: { quantity: 5 } });
  assert.equal(c.status, 200);
  assert.equal(c.body.invoice.items[0].quantity, 5);
  assert.equal(c.body.invoice.items[0].description, 'Widget');
  assert.equal(c.body.invoice.subtotal, 5500);
  assert.equal(c.body.invoice.tax, 550);
  const d = await api.del(`/invoices/${inv.id}/items/${i2.id}`, { token: member.token });
  assert.equal(d.status, 200);
  assert.equal(d.body.invoice.items.length, 1);
  assert.equal(d.body.invoice.total, 5500);
  assert.equal((await api.post(`/invoices/${inv.id}/items`, { token: member.token, body: { description: 'Bad', quantity: -1, unitPrice: 100 } })).status, 400);
  assert.equal((await api.patch(`/invoices/${inv.id}/items/${i1.id}`, { token: member.token, body: { unitPrice: 1.5 } })).status, 400);
  assert.equal((await api.del(`/invoices/${inv.id}/items/${i2.id}`, { token: member.token })).status, 404);
});

test('func: sending needs line items and a total above zero, and works once', async () => {
  const o = await w.signup();
  const member = await w.join(o, 'member');
  const empty = await w.invoice(member, { items: [] });
  const r = await api.post(`/invoices/${empty.id}/send`, { token: member.token });
  assert.equal(r.status, 422);
  assert.equal(r.body.error, 'empty_invoice');
  const zero = await w.invoice(member, { items: [{ description: 'Free', quantity: 1, unitPrice: 0 }] });
  assert.equal((await api.post(`/invoices/${zero.id}/send`, { token: member.token })).status, 422);
  const inv = await w.invoice(member);
  const s = await api.post(`/invoices/${inv.id}/send`, { token: member.token });
  assert.equal(s.status, 200);
  assert.equal(s.body.invoice.status, 'sent');
  assert.equal(typeof s.body.invoice.sentAt, 'string');
  const again = await api.post(`/invoices/${inv.id}/send`, { token: member.token });
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'invalid_state');
});

test('func: an admin voids a draft or an unpaid sent invoice; a member cannot; a paid one is final', async () => {
  const o = await w.signup();
  const member = await w.join(o, 'member');
  const admin = await w.join(o, 'admin');
  const draft = await w.invoice(o);
  const sent = await w.sent(o);
  const paid = await w.paid(o);
  assert.equal((await api.post(`/invoices/${sent.id}/void`, { token: member.token })).status, 403);
  const v1 = await api.post(`/invoices/${draft.id}/void`, { token: admin.token });
  assert.equal(v1.status, 200);
  assert.equal(v1.body.invoice.status, 'void');
  assert.equal(typeof v1.body.invoice.voidedAt, 'string');
  assert.equal((await api.post(`/invoices/${sent.id}/void`, { token: admin.token })).body.invoice.status, 'void');
  const v3 = await api.post(`/invoices/${paid.id}/void`, { token: admin.token });
  assert.equal(v3.status, 409);
  assert.equal((await api.post(`/invoices/${sent.id}/void`, { token: admin.token })).status, 409);
  assert.equal((await api.post(`/invoices/${sent.id}/send`, { token: admin.token })).status, 409);
  assert.equal((await w.getInvoice(o, paid.id)).status, 'paid');
});

test('func: a partly paid invoice cannot be voided', async () => {
  const o = await w.signup();
  const inv = await w.sent(o);
  await api.post(`/invoices/${inv.id}/payments`, { token: o.token, body: { amount: 100, method: 'cash' } });
  assert.equal((await api.post(`/invoices/${inv.id}/void`, { token: o.token })).status, 409);
});

test('func: an admin deletes a draft; a member cannot', async () => {
  const o = await w.signup();
  const member = await w.join(o, 'member');
  const inv = await w.invoice(member);
  assert.equal((await api.del(`/invoices/${inv.id}`, { token: member.token })).status, 403);
  assert.equal((await api.del(`/invoices/${inv.id}`, { token: o.token })).status, 204);
  assert.equal((await api.get(`/invoices/${inv.id}`, { token: o.token })).status, 404);
});

test('func: a member duplicates an invoice into a new draft with the same content', async () => {
  const o = await w.signup();
  const member = await w.join(o, 'member');
  const p = await w.project(o, 'Proj');
  const src = await w.paid(o, { customerName: 'Initech', projectId: p.id, taxRateBp: 500, notes: 'copy me' });
  const r = await api.post(`/invoices/${src.id}/duplicate`, { token: member.token });
  assert.equal(r.status, 201);
  const copy = r.body.invoice;
  assert.notEqual(copy.id, src.id);
  assert.equal(copy.number, 'INV-0002');
  assert.equal(copy.status, 'draft');
  assert.equal(copy.amountPaid, 0);
  assert.equal(copy.customerName, 'Initech');
  assert.equal(copy.projectId, p.id);
  assert.equal(copy.notes, 'copy me');
  assert.equal(copy.total, src.total);
  assert.deepEqual(copy.items.map((i) => [i.description, i.quantity, i.unitPrice]), src.items.map((i) => [i.description, i.quantity, i.unitPrice]));
  assert.equal(copy.createdBy, member.user.id);
  assert.equal((await api.get(`/invoices/${copy.id}/payments`, { token: o.token })).body.items.length, 0);
});

test('func: payments reduce the balance and the last one marks the invoice paid', async () => {
  const o = await w.signup();
  const admin = await w.join(o, 'admin');
  const inv = await w.sent(o, { items: [{ description: 'Work', quantity: 1, unitPrice: 10000 }] });
  const p1 = await api.post(`/invoices/${inv.id}/payments`, { token: admin.token, body: { amount: 4000, method: 'bank_transfer', reference: 'TX-1' } });
  assert.equal(p1.status, 201);
  assert.equal(p1.body.payment.amount, 4000);
  assert.equal(p1.body.payment.method, 'bank_transfer');
  assert.equal(p1.body.payment.reference, 'TX-1');
  assert.equal(p1.body.payment.invoiceId, inv.id);
  assert.equal(p1.body.invoice.amountPaid, 4000);
  assert.equal(p1.body.invoice.balanceDue, 6000);
  assert.equal(p1.body.invoice.status, 'sent');
  const p2 = await api.post(`/invoices/${inv.id}/payments`, { token: admin.token, body: { amount: 6000, method: 'card' } });
  assert.equal(p2.status, 201);
  assert.equal(p2.body.invoice.status, 'paid');
  assert.equal(p2.body.invoice.balanceDue, 0);
  assert.equal(typeof p2.body.invoice.paidAt, 'string');
  const list = await api.get(`/invoices/${inv.id}/payments`, { token: admin.token });
  assert.deepEqual(list.body.items.map((p) => p.amount), [4000, 6000]);
  const p3 = await api.post(`/invoices/${inv.id}/payments`, { token: admin.token, body: { amount: 1, method: 'card' } });
  assert.ok(p3.status === 409 || p3.status === 422, `a payment on a paid invoice was answered ${p3.status}`);
  assert.equal((await w.getInvoice(o, inv.id)).amountPaid, 10000);
});

test('func: a payment needs the admin role, a sent invoice, a known method and an amount', async () => {
  const o = await w.signup();
  const member = await w.join(o, 'member');
  const draft = await w.invoice(o);
  const sent = await w.sent(o);
  assert.equal((await api.post(`/invoices/${sent.id}/payments`, { token: member.token, body: { amount: 100, method: 'card' } })).status, 403);
  const d = await api.post(`/invoices/${draft.id}/payments`, { token: o.token, body: { amount: 100, method: 'card' } });
  assert.equal(d.status, 409);
  assert.equal(d.body.error, 'invalid_state');
  assert.equal((await api.post(`/invoices/${sent.id}/payments`, { token: o.token, body: { amount: 100, method: 'cheque' } })).status, 400);
  const z = await api.post(`/invoices/${sent.id}/payments`, { token: o.token, body: { amount: 0, method: 'card' } });
  assert.equal(z.status, 400);
  assert.equal(z.body.error, 'invalid_amount');
  assert.equal((await api.post(`/invoices/${sent.id}/payments`, { token: o.token, body: { method: 'card' } })).status, 400);
  assert.equal((await w.getInvoice(o, sent.id)).amountPaid, 0);
  const exact = await api.post(`/invoices/${sent.id}/payments`, { token: o.token, body: { amount: sent.total, method: 'card' } });
  assert.equal(exact.status, 201);
});

async function searchWorld() {
  const o = await w.signup();
  const p = await w.project(o, 'Search project');
  const a = await w.invoice(o, { customerName: "O'Brien & Sons", issueDate: '2026-01-10', dueDate: '2026-02-10', notes: 'first batch', items: [{ description: 'a', quantity: 1, unitPrice: 300 }] });
  const b = await w.sent(o, { customerName: 'Zeta 100% Organic', issueDate: '2026-02-10', dueDate: '2026-02-20', projectId: p.id, items: [{ description: 'b', quantity: 1, unitPrice: 100 }] });
  const c = await w.paid(o, { customerName: 'acme_corp', issueDate: '2026-03-10', dueDate: '2026-04-10', notes: 'Second BATCH', items: [{ description: 'c', quantity: 1, unitPrice: 200 }] });
  const d = await w.invoice(o, { customerName: 'Acme Corp', issueDate: '2026-04-10', dueDate: '2026-05-10', projectId: p.id, items: [{ description: 'd', quantity: 1, unitPrice: 400 }] });
  const find = async (qs) => {
    const r = await api.get(`/invoices?${qs}`, { token: o.token });
    assert.equal(r.status, 200, `${qs}: ${r.status} ${r.text}`);
    return r.body.items.map((i) => i.number);
  };
  return { o, p, a, b, c, d, find };
}

test('func: the invoice search filters by status, project and issue date', async () => {
  const s = await searchWorld();
  assert.deepEqual(await s.find('status=draft'), ['INV-0001', 'INV-0004']);
  assert.deepEqual(await s.find('status=sent'), ['INV-0002']);
  assert.deepEqual(await s.find('status=paid'), ['INV-0003']);
  assert.deepEqual(await s.find('status=void'), []);
  assert.deepEqual(await s.find(`projectId=${s.p.id}`), ['INV-0002', 'INV-0004']);
  assert.deepEqual(await s.find('from=2026-02-10&to=2026-03-10'), ['INV-0002', 'INV-0003']);
  assert.deepEqual(await s.find(`status=draft&projectId=${s.p.id}`), ['INV-0004']);
  const r = await api.get('/invoices?from=yesterday', { token: s.o.token });
  assert.equal(r.status, 400);
});

test('func: the customer and q filters match text literally and ignore ASCII case', async () => {
  const s = await searchWorld();
  assert.deepEqual(await s.find('customer=acme'), ['INV-0003', 'INV-0004']);
  assert.deepEqual(await s.find(`customer=${encodeURIComponent("O'Brien")}`), ['INV-0001']);
  assert.deepEqual(await s.find(`customer=${encodeURIComponent('100%')}`), ['INV-0002']);
  assert.deepEqual(await s.find(`customer=${encodeURIComponent('%')}`), ['INV-0002']);
  assert.deepEqual(await s.find('customer=acme_'), ['INV-0003']);
  assert.deepEqual(await s.find('q=batch'), ['INV-0001', 'INV-0003']);
  assert.deepEqual(await s.find('q=INV-0002'), ['INV-0002']);
  assert.deepEqual(await s.find(`q=${encodeURIComponent("o'brien")}`), ['INV-0001']);
  assert.deepEqual(await s.find('q=nothing-matches-this'), []);
});

test('func: the invoice search sorts by each documented field in both orders', async () => {
  const s = await searchWorld();
  assert.deepEqual(await s.find(''), ['INV-0001', 'INV-0002', 'INV-0003', 'INV-0004']);
  assert.deepEqual(await s.find('order=desc'), ['INV-0004', 'INV-0003', 'INV-0002', 'INV-0001']);
  assert.deepEqual(await s.find('sort=total'), ['INV-0002', 'INV-0003', 'INV-0001', 'INV-0004']);
  assert.deepEqual(await s.find('sort=total&order=desc'), ['INV-0004', 'INV-0001', 'INV-0003', 'INV-0002']);
  assert.deepEqual(await s.find('sort=issueDate&order=desc'), ['INV-0004', 'INV-0003', 'INV-0002', 'INV-0001']);
  assert.deepEqual(await s.find('sort=dueDate&order=asc'), ['INV-0001', 'INV-0002', 'INV-0003', 'INV-0004']);
  assert.deepEqual(await s.find('sort=createdAt&order=desc'), ['INV-0004', 'INV-0003', 'INV-0002', 'INV-0001']);
  assert.deepEqual(await s.find('sort=number&order=asc'), ['INV-0001', 'INV-0002', 'INV-0003', 'INV-0004']);
  assert.deepEqual((await s.find('sort=status')).slice(0, 2).sort(), ['INV-0001', 'INV-0004']);
  assert.equal((await s.find('sort=customerName')).length, 4);
});

test('func: lists are paged with limit, offset and total', async () => {
  const s = await searchWorld();
  const r = await api.get('/invoices?limit=2&offset=1', { token: s.o.token });
  assert.equal(r.body.total, 4);
  assert.equal(r.body.limit, 2);
  assert.equal(r.body.offset, 1);
  assert.deepEqual(r.body.items.map((i) => i.number), ['INV-0002', 'INV-0003']);
  assert.ok(!('items' in r.body.items[0]));
  const d = await api.get('/invoices', { token: s.o.token });
  assert.equal(d.body.limit, 20);
  assert.equal(d.body.offset, 0);
  assert.equal((await api.get('/invoices?limit=100', { token: s.o.token })).status, 200);
  assert.equal((await api.get('/invoices?status=draft&limit=1', { token: s.o.token })).body.total, 2);
  for (const qs of ['limit=0', 'limit=101', 'limit=abc', 'limit=-1', 'offset=-1', 'offset=x', 'limit=1.5']) {
    const bad = await api.get(`/invoices?${qs}`, { token: s.o.token });
    assert.equal(bad.status, 400, qs);
    assert.equal(bad.body.error, 'invalid_pagination', qs);
  }
});

test('func: a project lists its invoices and serves one of them by id', async () => {
  const s = await searchWorld();
  const list = await api.get(`/projects/${s.p.id}/invoices`, { token: s.o.token });
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 2);
  assert.deepEqual(list.body.items.map((i) => i.number), ['INV-0002', 'INV-0004']);
  const one = await api.get(`/projects/${s.p.id}/invoices/${s.d.id}`, { token: s.o.token });
  assert.equal(one.status, 200);
  assert.equal(one.body.invoice.number, 'INV-0004');
  assert.equal(one.body.invoice.items.length, 1);
  assert.equal((await api.get(`/projects/${s.p.id}/invoices/999999`, { token: s.o.token })).status, 404);
});

test('func: the CSV export has the documented header, order, quoting and line ends', async () => {
  const o = await w.signup();
  const p = await w.project(o, 'Big, "bold" project');
  await w.invoice(o, { customerName: 'Plain Co', customerEmail: 'pay@plain.example', taxRateBp: 1000, notes: 'line one\nline two' });
  await w.sent(o, { customerName: 'Comma, Inc', projectId: p.id, issueDate: '2026-05-01', dueDate: '2026-05-02' });
  const r = await api.get('/invoices/export.csv', { token: o.token });
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /^text\/csv/);
  assert.match(r.headers['content-disposition'] || '', /attachment/);
  assert.ok(r.text.startsWith('number,status,customerName,customerEmail,project,issueDate,dueDate,subtotal,tax,total,amountPaid,notes\r\n'));
  assert.ok(r.text.includes('"Comma, Inc"'));
  assert.ok(r.text.includes('"Big, ""bold"" project"'));
  assert.ok(r.text.endsWith('\r\n'));
  const rows = parseCsv(r.text);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], ['INV-0001', 'draft', 'Plain Co', 'pay@plain.example', '', '2026-03-01', '2026-03-31', '10000', '1000', '11000', '0', 'line one\nline two']);
  assert.deepEqual(rows[2], ['INV-0002', 'sent', 'Comma, Inc', '', 'Big, "bold" project', '2026-05-01', '2026-05-02', '10000', '0', '10000', '0', '']);
});

test('func: the CSV export filters by status and dates, is for admins, and holds only the caller\'s organisation', async () => {
  const o = await w.signup();
  const other = await w.signup();
  const member = await w.join(o, 'member');
  const admin = await w.join(o, 'admin');
  await w.invoice(other, { customerName: 'Foreign Customer' });
  await w.invoice(o, { customerName: 'Draft Co', issueDate: '2026-01-05', dueDate: '2026-01-06' });
  await w.sent(o, { customerName: 'Sent Co', issueDate: '2026-02-05', dueDate: '2026-02-06' });
  assert.equal((await api.get('/invoices/export.csv', { token: member.token })).status, 403);
  const all = parseCsv((await api.get('/invoices/export.csv', { token: admin.token })).text);
  assert.deepEqual(all.slice(1).map((r) => r[2]), ['Draft Co', 'Sent Co']);
  const sent = parseCsv((await api.get('/invoices/export.csv?status=sent', { token: admin.token })).text);
  assert.deepEqual(sent.slice(1).map((r) => r[2]), ['Sent Co']);
  const jan = parseCsv((await api.get('/invoices/export.csv?from=2026-01-01&to=2026-01-31', { token: admin.token })).text);
  assert.deepEqual(jan.slice(1).map((r) => r[2]), ['Draft Co']);
  const byName = parseCsv((await api.get('/invoices/export.csv?customer=sent', { token: admin.token })).text);
  assert.deepEqual(byName.slice(1).map((r) => r[2]), ['Sent Co']);
  assert.equal((await api.get('/invoices/export.csv?status=nope', { token: admin.token })).status, 400);
});

test('func: the CSV export puts an apostrophe before a cell that starts with =', async () => {
  const o = await w.signup();
  await w.invoice(o, { customerName: '=SUM(A1:A9)', notes: 'a = b' });
  const rows = parseCsv((await api.get('/invoices/export.csv', { token: o.token })).text);
  assert.equal(rows[1][2], "'=SUM(A1:A9)");
  assert.equal(rows[1][11], 'a = b');
  assert.equal(rows[1][7], '10000');
});

test('func: the HTML preview shows the invoice and escapes the customer name', async () => {
  const o = await w.signup({ orgName: 'Northwind Traders' });
  const p = await w.project(o, 'Harbour refit');
  const inv = await w.invoice(o, {
    customerName: 'Smith & <Sons>',
    customerEmail: 'ap@smith.example',
    projectId: p.id,
    taxRateBp: 2000,
    notes: 'Pay within 30 days.\nThank you.',
    items: [{ description: 'Paint job', quantity: 3, unitPrice: 12345 }],
  });
  const r = await api.get(`/invoices/${inv.id}/preview`, { token: o.token });
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /^text\/html; ?charset=utf-8$/i);
  const html = r.text;
  for (const part of ['Northwind Traders', 'INV-0001', 'Smith &amp; &lt;Sons&gt;', 'ap@smith.example', 'Harbour refit', 'Paint job', '123.45', '370.35', '74.07', '444.42', '2026-03-01', '2026-03-31']) {
    assert.ok(html.includes(part), `the preview lacks ${part}`);
  }
  assert.ok(!html.includes('<Sons>'));
  assert.match(html, /Pay within 30 days\.<br\s*\/?>\s*Thank you\./);
});

test('func: attachments can be uploaded, listed and downloaded by id and by name', async () => {
  const o = await w.signup();
  const member = await w.join(o, 'member');
  const viewer = await w.join(o, 'viewer');
  const inv = await w.invoice(o);
  const text = 'Contract text, line 1\nline 2\n';
  const att = await w.attach(member, inv.id, 'contract-v1.txt', text);
  assert.deepEqual(Object.keys(att).sort(), ['contentType', 'createdAt', 'filename', 'id', 'invoiceId', 'size', 'uploadedBy']);
  assert.equal(att.size, Buffer.byteLength(text));
  assert.equal(att.filename, 'contract-v1.txt');
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 255, 254]);
  const up = await api.post(`/invoices/${inv.id}/attachments`, { token: member.token, body: { filename: 'Logo_2.png', contentType: 'image/png', data: png.toString('base64') } });
  assert.equal(up.status, 201);
  const list = await api.get(`/invoices/${inv.id}/attachments`, { token: viewer.token });
  assert.deepEqual(list.body.items.map((a) => a.filename), ['contract-v1.txt', 'Logo_2.png']);
  const byId = await api.get(`/attachments/${att.id}/download`, { token: viewer.token });
  assert.equal(byId.status, 200);
  assert.equal(byId.text, text);
  assert.match(byId.headers['content-type'], /^text\/plain/);
  assert.match(byId.headers['content-disposition'], /^attachment/);
  assert.equal(byId.headers['x-content-type-options'], 'nosniff');
  const byName = await api.get(`/invoices/${inv.id}/attachments/Logo_2.png`, { token: viewer.token });
  assert.equal(byName.status, 200);
  assert.ok(byName.buffer.equals(png));
  assert.match(byName.headers['content-type'], /^image\/png/);
  assert.match(byName.headers['content-disposition'], /^attachment/);
  assert.equal((await api.get(`/invoices/${inv.id}/attachments/missing.txt`, { token: viewer.token })).status, 404);
  assert.equal((await api.get('/attachments/999999/download', { token: viewer.token })).status, 404);
});

test('func: uploads check the content type, the size, the name in use and the role', async () => {
  const o = await w.signup();
  const viewer = await w.join(o, 'viewer');
  const inv = await w.invoice(o);
  const data = Buffer.from('hello').toString('base64');
  const t = await api.post(`/invoices/${inv.id}/attachments`, { token: o.token, body: { filename: 'page.html', contentType: 'text/html', data } });
  assert.equal(t.status, 400);
  assert.equal(t.body.error, 'invalid_content_type');
  const big = await api.post(`/invoices/${inv.id}/attachments`, { token: o.token, body: { filename: 'big.txt', contentType: 'text/plain', data: Buffer.alloc(1000001, 65).toString('base64') } });
  assert.equal(big.status, 413);
  const max = await api.post(`/invoices/${inv.id}/attachments`, { token: o.token, body: { filename: 'max.txt', contentType: 'text/plain', data: Buffer.alloc(1000000, 65).toString('base64') } });
  assert.equal(max.status, 201);
  assert.equal(max.body.attachment.size, 1000000);
  assert.equal((await api.post(`/invoices/${inv.id}/attachments`, { token: o.token, body: { filename: 'a.txt', contentType: 'text/plain', data } })).status, 201);
  const dup = await api.post(`/invoices/${inv.id}/attachments`, { token: o.token, body: { filename: 'a.txt', contentType: 'text/plain', data } });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'filename_taken');
  assert.equal((await api.post(`/invoices/${inv.id}/attachments`, { token: viewer.token, body: { filename: 'v.txt', contentType: 'text/plain', data } })).status, 403);
  const other = await w.invoice(o);
  assert.equal((await api.post(`/invoices/${other.id}/attachments`, { token: o.token, body: { filename: 'a.txt', contentType: 'text/plain', data } })).status, 201);
});

test('func: an admin deletes an attachment; a member cannot', async () => {
  const o = await w.signup();
  const member = await w.join(o, 'member');
  const inv = await w.invoice(o);
  const att = await w.attach(member, inv.id, 'gone.txt', 'bye');
  assert.equal((await api.del(`/attachments/${att.id}`, { token: member.token })).status, 403);
  assert.equal((await api.del(`/attachments/${att.id}`, { token: o.token })).status, 204);
  assert.equal((await api.get(`/attachments/${att.id}/download`, { token: o.token })).status, 404);
  assert.equal((await api.get(`/invoices/${inv.id}/attachments/gone.txt`, { token: o.token })).status, 404);
  assert.equal((await api.get(`/invoices/${inv.id}/attachments`, { token: o.token })).body.items.length, 0);
});

test('func: the audit log lists the organisation\'s own entries, newest first, for admins', async () => {
  const o = await w.signup();
  const other = await w.signup();
  const member = await w.join(o, 'member');
  const inv = await w.invoice(member);
  await w.invoice(other);
  assert.equal((await api.get('/audit', { token: member.token })).status, 403);
  const r = await api.get('/audit?limit=100', { token: o.token });
  assert.equal(r.status, 200);
  assert.equal(r.body.total, r.body.items.length);
  const created = r.body.items.filter((e) => e.action === 'invoice.created');
  assert.equal(created.length, 1);
  assert.equal(created[0].userId, member.user.id);
  assert.equal(created[0].target, `invoice:${inv.id}`);
  assert.ok(r.body.items.every((e, i, all) => i === 0 || all[i - 1].id > e.id));
  const mine = await api.get(`/audit?userId=${member.user.id}&action=invoice.created`, { token: o.token });
  assert.equal(mine.body.total, 1);
  const foreign = await api.get(`/audit?userId=${other.user.id}`, { token: o.token });
  assert.equal(foreign.body.total, 0);
});

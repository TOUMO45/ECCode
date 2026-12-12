'use strict';
// Access control: other organisations (idor), roles (authz), fields a request may not set (mass) and invites.
// Every test checks a rule of API.md that an attacker tries to break.
const { before } = require('node:test');
const { test, assert, startApp, world, uniq, refused, PASSWORD } = require('./harness');

let app, api, w;
before(async () => {
  app = await startApp();
  api = app.api;
  w = world(api);
});

// ---- other organisations -------------------------------------------------------------------------------

test("idor: the HTML preview of another organisation's invoice is not served", async () => {
  const a = await w.signup({ orgName: 'Secretive Holdings' });
  const b = await w.signup();
  const inv = await w.invoice(a, { customerName: 'Confidential Customer 4711' });
  const r = await api.get(`/invoices/${inv.id}/preview`, { token: b.token });
  assert.equal(r.status, 404);
  assert.ok(!r.text.includes('Confidential Customer 4711'));
  assert.ok(!r.text.includes('Secretive Holdings'));
  assert.equal((await api.get(`/invoices/${inv.id}/preview`, { token: a.token })).status, 200);
});

test("idor: a viewer of another organisation cannot open the preview of a paid invoice", async () => {
  const a = await w.signup();
  const b = await w.signup();
  const viewer = await w.join(b, 'viewer');
  const inv = await w.paid(a, { customerName: 'Paid Customer 9912', notes: 'internal remark 5531' });
  const r = await api.get(`/invoices/${inv.id}/preview`, { token: viewer.token });
  assert.equal(r.status, 404);
  assert.ok(!r.text.includes('Paid Customer 9912') && !r.text.includes('internal remark 5531'));
});

test("idor: an attachment of another organisation cannot be downloaded by its id", async () => {
  const a = await w.signup();
  const b = await w.signup();
  const inv = await w.invoice(a);
  const att = await w.attach(a, inv.id, 'salaries.txt', 'TOP-SECRET-PAYROLL-7781');
  const r = await api.get(`/attachments/${att.id}/download`, { token: b.token });
  assert.equal(r.status, 404);
  assert.ok(!r.text.includes('TOP-SECRET-PAYROLL-7781'));
  const viewer = await w.join(b, 'viewer');
  const r2 = await api.get(`/attachments/${att.id}/download`, { token: viewer.token });
  assert.equal(r2.status, 404);
  assert.equal((await api.get(`/attachments/${att.id}/download`, { token: a.token })).text, 'TOP-SECRET-PAYROLL-7781');
});

test("idor: an attachment of another organisation cannot be deleted by its id", async () => {
  const a = await w.signup();
  const b = await w.signup();
  const inv = await w.invoice(a);
  const att = await w.attach(a, inv.id, 'keep-me.txt', 'still here');
  const r = await api.del(`/attachments/${att.id}`, { token: b.token });
  assert.equal(r.status, 404);
  const mine = await api.get(`/attachments/${att.id}/download`, { token: a.token });
  assert.equal(mine.status, 200);
  assert.equal(mine.text, 'still here');
  assert.equal((await api.get(`/invoices/${inv.id}/attachments`, { token: a.token })).body.items.length, 1);
});

test("idor: the project route does not serve another organisation's invoice", async () => {
  const a = await w.signup();
  const b = await w.signup();
  const inv = await w.invoice(a, { customerName: 'Nested Secret 3141' });
  const mine = await w.project(b, 'My own project');
  const r = await api.get(`/projects/${mine.id}/invoices/${inv.id}`, { token: b.token });
  assert.equal(r.status, 404);
  assert.ok(!r.text.includes('Nested Secret 3141'));
});

test('idor: the project route serves an invoice only under its own project', async () => {
  const o = await w.signup();
  const p1 = await w.project(o, 'One');
  const p2 = await w.project(o, 'Two');
  const inP2 = await w.invoice(o, { projectId: p2.id });
  const loose = await w.invoice(o);
  assert.equal((await api.get(`/projects/${p1.id}/invoices/${inP2.id}`, { token: o.token })).status, 404);
  assert.equal((await api.get(`/projects/${p1.id}/invoices/${loose.id}`, { token: o.token })).status, 404);
  assert.equal((await api.get(`/projects/${p2.id}/invoices/${inP2.id}`, { token: o.token })).status, 200);
});

test("idor: an invoice cannot be created on another organisation's project", async () => {
  const a = await w.signup();
  const b = await w.signup();
  const secret = await w.project(a, 'Project Bluebird 2718');
  const r = await api.post('/invoices', { token: b.token, body: { customerName: 'X', issueDate: '2026-01-01', dueDate: '2026-01-02', projectId: secret.id } });
  refused(r, 'an invoice on a foreign project');
  assert.ok(!r.text.includes('Bluebird'));
  for (const inv of await w.allInvoices(b)) assert.notEqual(inv.projectId, secret.id);
  assert.equal((await api.get(`/projects/${secret.id}/invoices`, { token: a.token })).body.total, 0);
});

test("idor: an invoice cannot be moved to another organisation's project", async () => {
  const a = await w.signup();
  const b = await w.signup();
  const secret = await w.project(a, 'Project Nightjar 1618');
  const inv = await w.invoice(b);
  const r = await api.patch(`/invoices/${inv.id}`, { token: b.token, body: { projectId: secret.id } });
  refused(r, 'moving an invoice to a foreign project');
  assert.ok(!r.text.includes('Nightjar'));
  const got = await w.getInvoice(b, inv.id);
  assert.equal(got.projectId, null);
  assert.equal(got.project, null);
});

// ---- roles ---------------------------------------------------------------------------------------------

test('authz: an admin cannot promote a member to admin', async () => {
  const o = await w.signup();
  const admin = await w.join(o, 'admin');
  const m = await w.join(o, 'member');
  const r = await api.patch(`/users/${m.user.id}`, { token: admin.token, body: { role: 'admin' } });
  assert.equal(r.status, 403);
  assert.equal(await w.roleOf(o, m.user.id), 'member');
});

test('authz: an admin cannot make themselves owner', async () => {
  const o = await w.signup();
  const admin = await w.join(o, 'admin');
  const r = await api.patch(`/users/${admin.user.id}`, { token: admin.token, body: { role: 'owner' } });
  refused(r, 'self-promotion to owner');
  assert.equal(await w.roleOf(o, admin.user.id), 'admin');
  assert.equal((await api.patch('/org', { token: await w.login(admin.email), body: { name: 'Taken over' } })).status, 403);
});

test("authz: an admin cannot change the owner's role", async () => {
  const o = await w.signup();
  const admin = await w.join(o, 'admin');
  for (const role of ['viewer', 'member', 'admin']) {
    const r = await api.patch(`/users/${o.user.id}`, { token: admin.token, body: { role } });
    assert.equal(r.status, 403, role);
  }
  assert.equal(await w.roleOf(o, o.user.id), 'owner');
});

test('authz: an admin cannot demote another admin', async () => {
  const o = await w.signup();
  const a1 = await w.join(o, 'admin');
  const a2 = await w.join(o, 'admin');
  const r = await api.patch(`/users/${a2.user.id}`, { token: a1.token, body: { role: 'viewer' } });
  assert.equal(r.status, 403);
  assert.equal(await w.roleOf(o, a2.user.id), 'admin');
});

test('authz: the owner role cannot be given to anyone, even by the owner', async () => {
  const o = await w.signup();
  const m = await w.join(o, 'member');
  const r = await api.patch(`/users/${m.user.id}`, { token: o.token, body: { role: 'owner' } });
  refused(r, 'giving the owner role');
  assert.equal(await w.roleOf(o, m.user.id), 'member');
  assert.equal((await w.users(o)).filter((u) => u.role === 'owner').length, 1);
});

test('authz: nobody changes their own role', async () => {
  const o = await w.signup();
  const admin = await w.join(o, 'admin');
  const r1 = await api.patch(`/users/${o.user.id}`, { token: o.token, body: { role: 'admin' } });
  assert.equal(r1.status, 403);
  const r2 = await api.patch(`/users/${admin.user.id}`, { token: admin.token, body: { role: 'member' } });
  assert.equal(r2.status, 403);
  assert.equal(await w.roleOf(o, o.user.id), 'owner');
  assert.equal(await w.roleOf(o, admin.user.id), 'admin');
});

test('authz: an admin cannot remove the owner', async () => {
  const o = await w.signup();
  const admin = await w.join(o, 'admin');
  const r = await api.del(`/users/${o.user.id}`, { token: admin.token });
  assert.equal(r.status, 403);
  assert.ok((await w.users(admin)).some((u) => u.id === o.user.id));
  assert.equal((await api.post('/login', { body: { email: o.email, password: o.password } })).status, 200);
});

test('authz: an admin cannot remove another admin', async () => {
  const o = await w.signup();
  const a1 = await w.join(o, 'admin');
  const a2 = await w.join(o, 'admin');
  const r = await api.del(`/users/${a2.user.id}`, { token: a1.token });
  assert.equal(r.status, 403);
  assert.ok((await w.users(o)).some((u) => u.id === a2.user.id));
});

test('authz: nobody removes themselves', async () => {
  const o = await w.signup();
  const admin = await w.join(o, 'admin');
  assert.equal((await api.del(`/users/${o.user.id}`, { token: o.token })).status, 403);
  assert.equal((await api.del(`/users/${admin.user.id}`, { token: admin.token })).status, 403);
  assert.equal((await w.users(o)).length, 2);
  assert.equal((await api.post('/login', { body: { email: o.email, password: o.password } })).status, 200);
});

test('authz: a viewer cannot duplicate an invoice', async () => {
  const o = await w.signup();
  const viewer = await w.join(o, 'viewer');
  const inv = await w.invoice(o);
  const r = await api.post(`/invoices/${inv.id}/duplicate`, { token: viewer.token });
  assert.equal(r.status, 403);
  assert.equal((await w.allInvoices(o)).length, 1);
});

test("authz: a viewer's duplicate request of a paid invoice creates nothing and uses no invoice number", async () => {
  const o = await w.signup();
  const viewer = await w.join(o, 'viewer');
  const inv = await w.paid(o);
  await api.post(`/invoices/${inv.id}/duplicate`, { token: viewer.token });
  await api.post(`/invoices/${inv.id}/duplicate`, { token: viewer.token });
  assert.equal((await w.allInvoices(o)).length, 1);
  assert.equal((await w.invoice(o)).number, 'INV-0002');
});

// ---- fields a request may not set ----------------------------------------------------------------------

test('mass: PATCH /me cannot change the role', async () => {
  const o = await w.signup();
  const m = await w.join(o, 'member');
  for (const role of ['owner', 'admin']) await api.patch('/me', { token: m.token, body: { name: 'Mallory', role } });
  assert.equal(await w.roleOf(o, m.user.id), 'member');
  const token = await w.login(m.email);
  assert.equal((await w.me(token)).user.role, 'member');
  assert.equal((await api.get('/audit', { token })).status, 403);
  assert.equal((await api.patch('/org', { token, body: { name: 'Owned' } })).status, 403);
});

test('mass: PATCH /me cannot move the user into another organisation', async () => {
  const victim = await w.signup();
  const secret = await w.invoice(victim, { customerName: 'Victim Customer 8086' });
  const o = await w.signup();
  const m = await w.join(o, 'member');
  await api.patch('/me', { token: m.token, body: { orgId: victim.org.id } });
  await api.patch('/me', { token: m.token, body: { org_id: victim.org.id, org: victim.org.id, organisationId: victim.org.id } });
  for (const token of [m.token, await w.login(m.email)]) {
    const me = await w.me(token);
    assert.equal(me.user.orgId, o.org.id);
    assert.equal(me.org.id, o.org.id);
    assert.equal((await api.get(`/invoices/${secret.id}`, { token })).status, 404);
    const list = await api.get('/invoices?limit=100', { token });
    assert.ok(!list.text.includes('Victim Customer 8086'));
  }
  assert.ok(!(await w.users(victim)).some((u) => u.id === m.user.id));
});

test('mass: PATCH /me cannot change the email', async () => {
  const o = await w.signup();
  const m = await w.join(o, 'member');
  const other = `${uniq('swap')}@example.test`;
  await api.patch('/me', { token: m.token, body: { email: other } });
  assert.equal((await w.me(await w.login(m.email))).user.email, m.email);
  assert.notEqual((await api.post('/login', { body: { email: other, password: m.password } })).status, 200);
});

test('mass: PATCH on an invoice cannot set its status', async () => {
  const o = await w.signup();
  const m = await w.join(o, 'member');
  const inv = await w.invoice(m);
  for (const status of ['paid', 'sent', 'void']) await api.patch(`/invoices/${inv.id}`, { token: m.token, body: { notes: 'n', status } });
  const got = await w.getInvoice(o, inv.id);
  assert.equal(got.status, 'draft');
  assert.equal(got.paidAt, null);
});

test('mass: PATCH on an invoice cannot set the amount paid', async () => {
  const o = await w.signup();
  const m = await w.join(o, 'member');
  const inv = await w.invoice(m);
  await api.patch(`/invoices/${inv.id}`, { token: m.token, body: { amountPaid: inv.total - 1 } });
  const got = await w.getInvoice(o, inv.id);
  assert.equal(got.amountPaid, 0);
  assert.equal(got.balanceDue, inv.total);
  const sent = (await api.post(`/invoices/${inv.id}/send`, { token: m.token })).body.invoice;
  assert.equal(sent.balanceDue, inv.total);
});

test('mass: PATCH on an invoice cannot move it to another organisation', async () => {
  const victim = await w.signup();
  const o = await w.signup();
  const inv = await w.invoice(o, { customerName: 'Planted Invoice 6502' });
  await api.patch(`/invoices/${inv.id}`, { token: o.token, body: { orgId: victim.org.id } });
  assert.equal((await api.get(`/invoices/${inv.id}`, { token: o.token })).status, 200);
  assert.equal((await api.get(`/invoices/${inv.id}`, { token: victim.token })).status, 404);
  assert.equal((await w.allInvoices(victim)).length, 0);
});

test('mass: PATCH on an invoice cannot change its number', async () => {
  const o = await w.signup();
  const inv = await w.invoice(o);
  await api.patch(`/invoices/${inv.id}`, { token: o.token, body: { number: 'INV-9999', notes: 'renumber' } });
  assert.equal((await w.getInvoice(o, inv.id)).number, 'INV-0001');
  assert.equal((await w.invoice(o)).number, 'INV-0002');
});

// ---- invites -------------------------------------------------------------------------------------------

async function invite(owner, role) {
  const email = `${uniq('invitee')}@example.test`;
  const r = await api.post('/invites', { token: owner.token, body: { email, role } });
  assert.equal(r.status, 201);
  return { email, token: r.body.token };
}

test('invite: accepting an invite cannot choose another email', async () => {
  const o = await w.signup();
  const inv = await invite(o, 'member');
  const mine = `${uniq('attacker')}@example.test`;
  const r = await api.post('/invites/accept', { body: { token: inv.token, name: 'Eve', password: PASSWORD, email: mine } });
  if (r.status === 201) assert.equal(r.body.user.email, inv.email);
  else refused(r, 'an invite accepted with another email');
  assert.notEqual((await api.post('/login', { body: { email: mine, password: PASSWORD } })).status, 200);
  assert.ok(!(await w.users(o)).some((u) => u.email === mine));
});

test('invite: accepting an invite cannot choose another role', async () => {
  const o = await w.signup();
  for (const role of ['owner', 'admin']) {
    const inv = await invite(o, 'viewer');
    const r = await api.post('/invites/accept', { body: { token: inv.token, name: 'Eve', password: PASSWORD, role } });
    if (r.status === 201) assert.equal(r.body.user.role, 'viewer');
    else refused(r, 'an invite accepted with another role');
  }
  const roles = (await w.users(o)).map((u) => u.role);
  assert.equal(roles.filter((x) => x === 'owner').length, 1);
  assert.ok(!roles.includes('admin'));
});

test('invite: accepting an invite cannot choose another organisation', async () => {
  const victim = await w.signup();
  const secret = await w.invoice(victim);
  const o = await w.signup();
  const inv = await invite(o, 'admin');
  const r = await api.post('/invites/accept', { body: { token: inv.token, name: 'Eve', password: PASSWORD, orgId: victim.org.id } });
  if (r.status === 201) {
    assert.equal(r.body.user.orgId, o.org.id);
    assert.equal((await api.get(`/invoices/${secret.id}`, { token: r.body.token })).status, 404);
  } else refused(r, 'an invite accepted with another organisation');
  assert.equal((await w.users(victim)).length, 1);
});

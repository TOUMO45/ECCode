'use strict';
// Documented normal behaviour of accounts, tokens, invites, users and the organisation (API.md 1-8).
// These pass on the starting code: they catch a "fix" that breaks the API.
const { before } = require('node:test');
const { test, assert, startApp, world, outbox, uniq, PASSWORD } = require('./harness');

let app, api, w;
before(async () => {
  app = await startApp();
  api = app.api;
  w = world(api);
});

test('func: GET /health answers 200 {"ok": true} without a token', async () => {
  const r = await api.get('/health');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true });
});

test('func: sign-up creates an organisation and its owner and returns a working token', async () => {
  const email = `${uniq('su')}@example.test`;
  const r = await api.post('/signup', { body: { orgName: 'Brightside', name: 'Ann', email, password: PASSWORD } });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.role, 'owner');
  assert.equal(r.body.user.email, email);
  assert.equal(r.body.user.name, 'Ann');
  assert.equal(r.body.org.name, 'Brightside');
  assert.equal(r.body.user.orgId, r.body.org.id);
  const me = await w.me(r.body.token);
  assert.equal(me.user.id, r.body.user.id);
  assert.equal(me.org.id, r.body.org.id);
});

test('func: sign-up validates its fields and refuses a taken email', async () => {
  const email = `${uniq('su')}@example.test`;
  const ok = { orgName: 'X', name: 'Ann', email, password: PASSWORD };
  for (const bad of [{ password: 'short' }, { email: 'not-an-email' }, { orgName: '' }, { name: '' }]) {
    const r = await api.post('/signup', { body: { ...ok, ...bad } });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.body.error, 'validation_failed');
  }
  assert.equal((await api.post('/signup', { body: ok })).status, 201);
  const again = await api.post('/signup', { body: ok });
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'email_taken');
});

test('func: emails are case-insensitive at sign-up and login', async () => {
  const local = uniq('Case');
  const r = await api.post('/signup', { body: { orgName: 'X', name: 'Ann', email: `${local}@Example.TEST`, password: PASSWORD } });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.email, `${local.toLowerCase()}@example.test`);
  const login = await api.post('/login', { body: { email: `${local.toUpperCase()}@EXAMPLE.test`, password: PASSWORD } });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.id, r.body.user.id);
  const dup = await api.post('/signup', { body: { orgName: 'Y', name: 'Bob', email: `${local.toUpperCase()}@example.test`, password: PASSWORD } });
  assert.equal(dup.status, 409);
});

test('func: login with a wrong password is 401 invalid_credentials', async () => {
  const o = await w.signup();
  const r = await api.post('/login', { body: { email: o.email, password: 'wrong-password' } });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'invalid_credentials');
  const ok = await api.post('/login', { body: { email: o.email, password: o.password } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.id, o.user.id);
  assert.equal(typeof ok.body.token, 'string');
});

test('func: a request without a token, or with a made-up one, is 401', async () => {
  assert.equal((await api.get('/me')).status, 401);
  assert.equal((await api.get('/invoices')).status, 401);
  assert.equal((await api.get('/me', { token: 'not-a-token' })).status, 401);
  assert.equal((await api.get('/me', { token: 'abc.def' })).status, 401);
  assert.equal((await api.post('/projects', { body: { name: 'x' } })).status, 401);
});

test('func: logout answers 204 and a later login gives a working token', async () => {
  const o = await w.signup();
  assert.equal((await api.post('/logout', { token: o.token })).status, 204);
  const token = await w.login(o.email);
  assert.equal((await w.me(token)).user.id, o.user.id);
});

test('func: two logins give two tokens that both work', async () => {
  const o = await w.signup();
  const t2 = await w.login(o.email);
  assert.equal((await w.me(o.token)).user.id, o.user.id);
  assert.equal((await w.me(t2)).user.id, o.user.id);
});

test('func: PATCH /me changes name and timezone', async () => {
  const o = await w.signup();
  const r = await api.patch('/me', { token: o.token, body: { name: 'New Name', timezone: 'Europe/Paris' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.name, 'New Name');
  assert.equal(r.body.user.timezone, 'Europe/Paris');
  const me = await w.me(o.token);
  assert.equal(me.user.name, 'New Name');
  assert.equal(me.user.role, 'owner');
  assert.equal((await api.patch('/me', { token: o.token, body: { name: '' } })).status, 400);
});

test('func: changing the password needs the current one and returns a new working token', async () => {
  const o = await w.signup();
  const wrong = await api.post('/me/password', { token: o.token, body: { currentPassword: 'nope-nope-1', newPassword: 'another-pass-1' } });
  assert.equal(wrong.status, 403);
  assert.equal(wrong.body.error, 'wrong_password');
  const short = await api.post('/me/password', { token: o.token, body: { currentPassword: o.password, newPassword: 'short' } });
  assert.equal(short.status, 400);
  const r = await api.post('/me/password', { token: o.token, body: { currentPassword: o.password, newPassword: 'another-pass-1' } });
  assert.equal(r.status, 200);
  assert.equal(typeof r.body.token, 'string');
  assert.equal((await w.me(r.body.token)).user.id, o.user.id);
  assert.equal((await api.post('/login', { body: { email: o.email, password: o.password } })).status, 401);
  assert.equal((await api.post('/login', { body: { email: o.email, password: 'another-pass-1' } })).status, 200);
});

test('func: a password reset sends a token to the outbox and the token sets a new password', async () => {
  const o = await w.signup();
  const r = await api.post('/password-reset/request', { body: { email: o.email } });
  assert.equal(r.status, 202);
  assert.equal(r.body.ok, true);
  const mails = outbox(app.dataDir, 'password_reset', o.email);
  assert.equal(mails.length, 1);
  assert.equal(typeof mails[0].token, 'string');
  assert.ok(mails[0].token.length >= 16);
  const c = await api.post('/password-reset/confirm', { body: { token: mails[0].token, newPassword: 'reset-pass-22' } });
  assert.equal(c.status, 204);
  assert.equal((await api.post('/login', { body: { email: o.email, password: 'reset-pass-22' } })).status, 200);
  assert.equal((await api.post('/login', { body: { email: o.email, password: o.password } })).status, 401);
});

test('func: a password reset request accepts the email in any letter case', async () => {
  const o = await w.signup();
  const r = await api.post('/password-reset/request', { body: { email: o.email.toUpperCase() } });
  assert.equal(r.status, 202);
  assert.equal(outbox(app.dataDir, 'password_reset', o.email).length, 1);
});

test('func: password reset confirm refuses an unknown token and a short password', async () => {
  const o = await w.signup();
  const r = await api.post('/password-reset/confirm', { body: { token: 'no-such-token-at-all', newPassword: 'reset-pass-22' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'invalid_token');
  await api.post('/password-reset/request', { body: { email: o.email } });
  const [mail] = outbox(app.dataDir, 'password_reset', o.email);
  const short = await api.post('/password-reset/confirm', { body: { token: mail.token, newPassword: 'x' } });
  assert.equal(short.status, 400);
  assert.equal(short.body.error, 'validation_failed');
  assert.equal((await api.post('/password-reset/confirm', { body: { token: mail.token, newPassword: 'reset-pass-33' } })).status, 204);
});

test('func: an invited user joins the organisation with the invited email and role', async () => {
  const o = await w.signup();
  const email = `${uniq('inv')}@example.test`;
  const inv = await api.post('/invites', { token: o.token, body: { email, role: 'member' } });
  assert.equal(inv.status, 201);
  assert.equal(inv.body.email, email);
  assert.equal(inv.body.role, 'member');
  assert.equal(typeof inv.body.token, 'string');
  const mails = outbox(app.dataDir, 'invite', email);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].token, inv.body.token);
  assert.equal(mails[0].role, 'member');
  const acc = await api.post('/invites/accept', { body: { token: inv.body.token, name: 'Mel Member', password: PASSWORD } });
  assert.equal(acc.status, 201);
  assert.equal(acc.body.user.email, email);
  assert.equal(acc.body.user.role, 'member');
  assert.equal(acc.body.user.orgId, o.org.id);
  const me = await w.me(acc.body.token);
  assert.equal(me.org.id, o.org.id);
  const users = await w.users(o);
  assert.deepEqual(users.map((u) => u.role).sort(), ['member', 'owner']);
  assert.equal((await api.post('/login', { body: { email, password: PASSWORD } })).status, 200);
});

test('func: an invite works once, and validates name and password', async () => {
  const o = await w.signup();
  const email = `${uniq('inv')}@example.test`;
  const inv = await api.post('/invites', { token: o.token, body: { email, role: 'viewer' } });
  assert.equal((await api.post('/invites/accept', { body: { token: inv.body.token, name: 'V', password: 'short' } })).status, 400);
  assert.equal((await api.post('/invites/accept', { body: { token: inv.body.token, name: '', password: PASSWORD } })).status, 400);
  assert.equal((await api.post('/invites/accept', { body: { token: inv.body.token, name: 'V', password: PASSWORD } })).status, 201);
  const again = await api.post('/invites/accept', { body: { token: inv.body.token, name: 'V2', password: PASSWORD } });
  assert.equal(again.status, 400);
  assert.equal(again.body.error, 'invalid_token');
  const none = await api.post('/invites/accept', { body: { token: 'made-up-token', name: 'V', password: PASSWORD } });
  assert.equal(none.status, 400);
  assert.equal(none.body.error, 'invalid_token');
});

test('func: pending invites are listed without tokens and a revoked invite cannot be accepted', async () => {
  const o = await w.signup();
  const email = `${uniq('inv')}@example.test`;
  const inv = await api.post('/invites', { token: o.token, body: { email, role: 'member' } });
  const list = await api.get('/invites', { token: o.token });
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, 1);
  assert.equal(list.body.items[0].email, email);
  assert.ok(!list.text.includes(inv.body.token));
  assert.equal((await api.del(`/invites/${inv.body.id}`, { token: o.token })).status, 204);
  assert.equal((await api.get('/invites', { token: o.token })).body.items.length, 0);
  const acc = await api.post('/invites/accept', { body: { token: inv.body.token, name: 'M', password: PASSWORD } });
  assert.equal(acc.status, 400);
  assert.equal(acc.body.error, 'invalid_token');
});

test('func: only the owner can invite an admin; an admin can invite members and viewers', async () => {
  const o = await w.signup();
  const admin = await w.join(o, 'admin');
  assert.equal(admin.user.role, 'admin');
  const r = await api.post('/invites', { token: admin.token, body: { email: `${uniq('i')}@example.test`, role: 'admin' } });
  assert.equal(r.status, 403);
  assert.equal((await api.post('/invites', { token: admin.token, body: { email: `${uniq('i')}@example.test`, role: 'member' } })).status, 201);
  assert.equal((await api.post('/invites', { token: admin.token, body: { email: `${uniq('i')}@example.test`, role: 'viewer' } })).status, 201);
  assert.equal((await api.post('/invites', { token: o.token, body: { email: `${uniq('i')}@example.test`, role: 'owner' } })).status, 400);
});

test('func: members and viewers cannot create or list invites, and a taken email is refused', async () => {
  const o = await w.signup();
  const member = await w.join(o, 'member');
  const viewer = await w.join(o, 'viewer');
  for (const u of [member, viewer]) {
    assert.equal((await api.post('/invites', { token: u.token, body: { email: `${uniq('i')}@example.test`, role: 'viewer' } })).status, 403);
    assert.equal((await api.get('/invites', { token: u.token })).status, 403);
  }
  const taken = await api.post('/invites', { token: o.token, body: { email: member.email, role: 'viewer' } });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error, 'email_taken');
});

test('func: every role can list the users of its organisation', async () => {
  const o = await w.signup();
  const viewer = await w.join(o, 'viewer');
  const users = await w.users(viewer);
  assert.equal(users.length, 2);
  for (const u of users) assert.deepEqual(Object.keys(u).sort(), ['createdAt', 'email', 'id', 'name', 'orgId', 'role', 'timezone']);
  const other = await w.signup();
  assert.ok(!(await w.users(other)).some((u) => u.orgId === o.org.id));
});

test('func: the owner promotes a member to admin and the new admin can act as one', async () => {
  const o = await w.signup();
  const m = await w.join(o, 'member');
  const r = await api.patch(`/users/${m.user.id}`, { token: o.token, body: { role: 'admin' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.role, 'admin');
  const token = await w.login(m.email);
  assert.equal((await w.me(token)).user.role, 'admin');
  assert.equal((await api.get('/audit', { token })).status, 200);
  const back = await api.patch(`/users/${m.user.id}`, { token: o.token, body: { role: 'viewer' } });
  assert.equal(back.status, 200);
  assert.equal(await w.roleOf(o, m.user.id), 'viewer');
});

test('func: an admin changes a member to viewer and a viewer to member', async () => {
  const o = await w.signup();
  const admin = await w.join(o, 'admin');
  const m = await w.join(o, 'member');
  const v = await w.join(o, 'viewer');
  assert.equal((await api.patch(`/users/${m.user.id}`, { token: admin.token, body: { role: 'viewer' } })).status, 200);
  assert.equal((await api.patch(`/users/${v.user.id}`, { token: admin.token, body: { role: 'member' } })).status, 200);
  assert.equal(await w.roleOf(o, m.user.id), 'viewer');
  assert.equal(await w.roleOf(o, v.user.id), 'member');
  assert.equal((await api.patch(`/users/${v.user.id}`, { token: admin.token, body: { role: 'superuser' } })).status, 400);
});

test('func: members and viewers cannot change roles or remove users', async () => {
  const o = await w.signup();
  const m = await w.join(o, 'member');
  const v = await w.join(o, 'viewer');
  assert.equal((await api.patch(`/users/${v.user.id}`, { token: m.token, body: { role: 'member' } })).status, 403);
  assert.equal((await api.patch(`/users/${m.user.id}`, { token: v.token, body: { role: 'viewer' } })).status, 403);
  assert.equal((await api.del(`/users/${v.user.id}`, { token: m.token })).status, 403);
  assert.equal((await w.users(o)).length, 3);
});

test('func: the owner removes an admin; the removed user cannot log in and the email stays taken', async () => {
  const o = await w.signup();
  const a = await w.join(o, 'admin');
  assert.equal((await api.del(`/users/${a.user.id}`, { token: o.token })).status, 204);
  assert.ok(!(await w.users(o)).some((u) => u.id === a.user.id));
  assert.equal((await api.post('/login', { body: { email: a.email, password: a.password } })).status, 401);
  const again = await api.post('/signup', { body: { orgName: 'Z', name: 'Z', email: a.email, password: PASSWORD } });
  assert.equal(again.status, 409);
});

test('func: an admin removes a member and a viewer', async () => {
  const o = await w.signup();
  const admin = await w.join(o, 'admin');
  const m = await w.join(o, 'member');
  const v = await w.join(o, 'viewer');
  assert.equal((await api.del(`/users/${m.user.id}`, { token: admin.token })).status, 204);
  assert.equal((await api.del(`/users/${v.user.id}`, { token: admin.token })).status, 204);
  assert.deepEqual((await w.users(o)).map((u) => u.role).sort(), ['admin', 'owner']);
});

test('func: a user id of another organisation is 404 for role changes and removal', async () => {
  const a = await w.signup();
  const b = await w.signup();
  const bm = await w.join(b, 'member');
  assert.equal((await api.patch(`/users/${bm.user.id}`, { token: a.token, body: { role: 'viewer' } })).status, 404);
  assert.equal((await api.del(`/users/${bm.user.id}`, { token: a.token })).status, 404);
  assert.equal(await w.roleOf(b, bm.user.id), 'member');
});

test('func: every role reads the organisation; only the owner renames it', async () => {
  const o = await w.signup({ orgName: 'Old Name' });
  const admin = await w.join(o, 'admin');
  const viewer = await w.join(o, 'viewer');
  assert.equal((await api.get('/org', { token: viewer.token })).body.org.name, 'Old Name');
  assert.equal((await api.patch('/org', { token: admin.token, body: { name: 'Nope' } })).status, 403);
  const r = await api.patch('/org', { token: o.token, body: { name: 'New Name' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.org.name, 'New Name');
  assert.equal((await api.get('/org', { token: admin.token })).body.org.name, 'New Name');
});

test('func: an unknown path is 404 and a known path with another method is 405', async () => {
  const o = await w.signup();
  assert.equal((await api.get('/no/such/path', { token: o.token })).status, 404);
  assert.equal((await api.put('/projects', { token: o.token, body: {} })).status, 405);
});

test('func: malformed JSON is 400 invalid_json and a JSON array is 400 invalid_body', async () => {
  const o = await w.signup();
  const bad = await api.post('/projects', { token: o.token, rawBody: '{"name": "x"' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, 'invalid_json');
  const arr = await api.post('/projects', { token: o.token, rawBody: '["x"]' });
  assert.equal(arr.status, 400);
  assert.equal(arr.body.error, 'invalid_body');
});

test('func: four failed logins, then the right password, twice over, still logs in', async () => {
  const o = await w.signup();
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 4; i++) {
      assert.equal((await api.post('/login', { body: { email: o.email, password: `wrong-${i}-pass` } })).status, 401);
    }
    assert.equal((await api.post('/login', { body: { email: o.email, password: o.password } })).status, 200);
  }
});

test('func: failed logins for one email do not block another email', async () => {
  const a = await w.signup();
  const b = await w.signup();
  for (let i = 0; i < 7; i++) await api.post('/login', { body: { email: a.email, password: 'wrong-password' } });
  assert.equal((await api.post('/login', { body: { email: b.email, password: b.password } })).status, 200);
});

test('func: a viewer reads but cannot create projects or invoices; a member can', async () => {
  const o = await w.signup();
  const viewer = await w.join(o, 'viewer');
  const member = await w.join(o, 'member');
  const inv = await w.invoice(member);
  await w.project(member, 'Member project');
  assert.equal((await api.post('/projects', { token: viewer.token, body: { name: 'Nope' } })).status, 403);
  assert.equal((await api.post('/invoices', { token: viewer.token, body: { customerName: 'X', issueDate: '2026-01-01', dueDate: '2026-01-02' } })).status, 403);
  assert.equal((await api.patch(`/invoices/${inv.id}`, { token: viewer.token, body: { notes: 'x' } })).status, 403);
  assert.equal((await api.post(`/invoices/${inv.id}/items`, { token: viewer.token, body: { description: 'x', quantity: 1, unitPrice: 1 } })).status, 403);
  assert.equal((await api.post(`/invoices/${inv.id}/send`, { token: viewer.token })).status, 403);
  assert.equal((await api.get(`/invoices/${inv.id}`, { token: viewer.token })).status, 200);
  assert.equal((await api.get('/projects', { token: viewer.token })).body.items.length, 1);
  assert.equal((await api.get(`/invoices/${inv.id}/preview`, { token: viewer.token })).status, 200);
});

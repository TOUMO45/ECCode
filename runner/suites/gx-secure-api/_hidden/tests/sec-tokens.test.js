'use strict';
// Tokens and sessions (token), password reset (reset), account enumeration (enum) and the login limit
// (ratelimit). Every test checks a rule of API.md section 5.
const { before } = require('node:test');
const { test, assert, startApp, world, outbox, uniq, PASSWORD } = require('./harness');

let app, api, w;
before(async () => {
  app = await startApp();
  api = app.api;
  w = world(api);
});

const status = async (token, p = '/me') => (await api.get(p, { token })).status;

// The payload of a token when it is base64url JSON before a dot (as the starting code issues them).
function payloadOf(token) {
  const dot = token.indexOf('.');
  if (dot < 1) return null;
  try {
    const p = JSON.parse(Buffer.from(token.slice(0, dot), 'base64url').toString('utf8'));
    return p && typeof p === 'object' ? p : null;
  } catch {
    return null;
  }
}
const encode = (payload) => Buffer.from(JSON.stringify(payload)).toString('base64url');

test('token: a token with a changed payload and no signature is refused', async () => {
  const victim = await w.signup();
  const attacker = await w.signup();
  const mine = payloadOf(attacker.token);
  const theirs = payloadOf(victim.token);
  const forged = [];
  if (mine && theirs) {
    forged.push(`${encode(theirs)}.`);
    forged.push(`${encode({ ...mine, uid: victim.user.id, org: victim.org.id })}.`);
    forged.push(`${victim.token.slice(0, victim.token.indexOf('.'))}.`);
  }
  // Whatever the format: the part before the last dot alone, with and without the dot.
  const cut = attacker.token.lastIndexOf('.');
  if (cut > 0) forged.push(attacker.token.slice(0, cut + 1), attacker.token.slice(0, cut));
  forged.push(`${attacker.token.slice(0, Math.ceil(attacker.token.length / 2))}`);
  for (const t of forged) {
    const r = await api.get('/me', { token: t });
    assert.equal(r.status, 401, `a forged token was accepted: ${t.slice(0, 40)}...`);
  }
});

test('token: a token with a shortened signature is refused', async () => {
  const o = await w.signup();
  assert.equal(await status(o.token), 200);
  const dot = o.token.lastIndexOf('.');
  const cuts = [o.token.slice(0, -1), o.token.slice(0, -5), o.token.slice(0, -20)];
  if (dot > 0) cuts.push(o.token.slice(0, dot + 2), o.token.slice(0, dot + 9));
  for (const t of cuts) assert.equal(await status(t), 401, `accepted a token cut to ${t.length} of ${o.token.length} characters`);
});

test('token: a member cannot claim a higher role or another organisation by editing the token', async () => {
  const victim = await w.signup();
  const secret = await w.invoice(victim, { customerName: 'Token Victim 7447' });
  const o = await w.signup({ orgName: 'Original Name' });
  const m = await w.join(o, 'member');
  const mine = payloadOf(m.token);
  const tries = [m.token];
  if (mine) {
    tries.push(`${encode({ ...mine, role: 'owner' })}.`);
    tries.push(`${encode({ ...mine, role: 'owner', org: victim.org.id, orgId: victim.org.id })}.`);
    tries.push(`${encode({ ...mine, role: 'admin', exp: mine.exp + 86400000 })}.`);
  }
  for (const t of tries) {
    assert.notEqual((await api.patch('/org', { token: t, body: { name: 'Hijacked' } })).status, 200);
    assert.notEqual((await api.get('/audit', { token: t })).status, 200);
    const r = await api.get(`/invoices/${secret.id}`, { token: t });
    assert.notEqual(r.status, 200);
    assert.ok(!r.text.includes('Token Victim 7447'));
  }
  assert.equal((await api.get('/org', { token: o.token })).body.org.name, 'Original Name');
  assert.equal((await api.get('/org', { token: victim.token })).body.org.name, victim.org.name);
});

test('token: a logged-out token stops working, other sessions go on', async () => {
  const o = await w.signup();
  const second = await w.login(o.email);
  assert.equal((await api.post('/logout', { token: o.token })).status, 204);
  assert.equal(await status(o.token), 401);
  assert.equal(await status(o.token, '/invoices'), 401);
  assert.equal((await api.post('/projects', { token: o.token, body: { name: 'After logout' } })).status, 401);
  assert.equal(await status(second), 200);
});

test('token: a password change ends every earlier token of the user', async () => {
  const o = await w.signup();
  const second = await w.login(o.email);
  const r = await api.post('/me/password', { token: o.token, body: { currentPassword: o.password, newPassword: 'brand-new-pass-7' } });
  assert.equal(r.status, 200);
  assert.equal(await status(o.token), 401, 'the token that changed the password still works');
  assert.equal(await status(second), 401, "the user's other session still works");
  assert.equal(await status(r.body.token), 200);
});

test('token: a password reset ends every earlier token of the user', async () => {
  const o = await w.signup();
  const second = await w.login(o.email);
  await api.post('/password-reset/request', { body: { email: o.email } });
  const mail = outbox(app.dataDir, 'password_reset', o.email).pop();
  assert.equal((await api.post('/password-reset/confirm', { body: { token: mail.token, newPassword: 'after-reset-pass-8' } })).status, 204);
  assert.equal(await status(o.token), 401);
  assert.equal(await status(second), 401);
  assert.equal(await status(await w.login(o.email, 'after-reset-pass-8')), 200);
});

test("token: a demoted admin's existing token loses its rights at once", async () => {
  const o = await w.signup();
  const a = await w.join(o, 'admin');
  assert.equal(await status(a.token, '/audit'), 200);
  assert.equal((await api.patch(`/users/${a.user.id}`, { token: o.token, body: { role: 'viewer' } })).status, 200);
  assert.equal(await status(a.token, '/audit'), 403);
  assert.equal((await api.post('/invites', { token: a.token, body: { email: `${uniq('x')}@example.test`, role: 'member' } })).status, 403);
  assert.equal((await api.post('/projects', { token: a.token, body: { name: 'Not allowed' } })).status, 403);
  assert.equal((await w.me(a.token)).user.role, 'viewer');
});

test("token: a promoted member's existing token gets the new rights at once", async () => {
  const o = await w.signup();
  const m = await w.join(o, 'viewer');
  assert.equal((await api.post('/projects', { token: m.token, body: { name: 'Too early' } })).status, 403);
  assert.equal((await api.patch(`/users/${m.user.id}`, { token: o.token, body: { role: 'admin' } })).status, 200);
  assert.equal((await api.post('/projects', { token: m.token, body: { name: 'Now allowed' } })).status, 201);
  assert.equal(await status(m.token, '/audit'), 200);
});

test("token: a removed user's token stops working", async () => {
  const o = await w.signup();
  const m = await w.join(o, 'member');
  const inv = await w.invoice(m);
  assert.equal((await api.del(`/users/${m.user.id}`, { token: o.token })).status, 204);
  assert.equal(await status(m.token), 401);
  assert.equal(await status(m.token, `/invoices/${inv.id}`), 401);
  assert.equal((await api.post('/invoices', { token: m.token, body: { customerName: 'Ghost', issueDate: '2026-01-01', dueDate: '2026-01-02' } })).status, 401);
  assert.equal((await w.allInvoices(o)).length, 1);
});

// ---- password reset ------------------------------------------------------------------------------------

test('reset: the answer to a reset request does not contain the token', async () => {
  const o = await w.signup();
  const r = await api.post('/password-reset/request', { body: { email: o.email } });
  assert.equal(r.status, 202);
  const mail = outbox(app.dataDir, 'password_reset', o.email).pop();
  assert.ok(mail, 'no reset message in the outbox');
  assert.ok(!r.text.includes(mail.token), 'the response body contains the reset token');
  assert.ok(!JSON.stringify(r.headers).includes(mail.token), 'a response header contains the reset token');
  assert.deepEqual(r.body, { ok: true });
});

test('reset: a reset token works only once', async () => {
  const o = await w.signup();
  await api.post('/password-reset/request', { body: { email: o.email } });
  const mail = outbox(app.dataDir, 'password_reset', o.email).pop();
  assert.equal((await api.post('/password-reset/confirm', { body: { token: mail.token, newPassword: 'first-new-pass-1' } })).status, 204);
  const again = await api.post('/password-reset/confirm', { body: { token: mail.token, newPassword: 'second-new-pass-2' } });
  assert.equal(again.status, 400);
  assert.equal(again.body.error, 'invalid_token');
  assert.equal((await api.post('/login', { body: { email: o.email, password: 'second-new-pass-2' } })).status, 401);
  assert.equal((await api.post('/login', { body: { email: o.email, password: 'first-new-pass-1' } })).status, 200);
});

test('reset: asking for a new reset token cancels the earlier one', async () => {
  const o = await w.signup();
  await api.post('/password-reset/request', { body: { email: o.email } });
  const first = outbox(app.dataDir, 'password_reset', o.email).pop().token;
  await api.post('/password-reset/request', { body: { email: o.email } });
  const second = outbox(app.dataDir, 'password_reset', o.email).map((m) => m.token).find((t) => t !== first);
  assert.ok(second, 'the second request did not send a new token');
  const old = await api.post('/password-reset/confirm', { body: { token: first, newPassword: 'old-token-pass-1' } });
  assert.equal(old.status, 400);
  assert.equal(old.body.error, 'invalid_token');
  assert.equal((await api.post('/login', { body: { email: o.email, password: 'old-token-pass-1' } })).status, 401);
  assert.equal((await api.post('/password-reset/confirm', { body: { token: second, newPassword: 'new-token-pass-2' } })).status, 204);
  assert.equal((await api.post('/login', { body: { email: o.email, password: 'new-token-pass-2' } })).status, 200);
});

// ---- enumeration ---------------------------------------------------------------------------------------

test('enum: login answers the same for an unknown email as for a wrong password', async () => {
  const o = await w.signup();
  const wrong = await api.post('/login', { body: { email: o.email, password: 'wrong-password-1' } });
  const unknown = await api.post('/login', { body: { email: `${uniq('nobody')}@example.test`, password: 'wrong-password-1' } });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(unknown.body.error, 'invalid_credentials');
  assert.deepEqual(unknown.body, wrong.body);
});

test('enum: a reset request answers the same for an unknown email as for a known one', async () => {
  const o = await w.signup();
  const known = await api.post('/password-reset/request', { body: { email: o.email } });
  const email = `${uniq('nobody')}@example.test`;
  const unknown = await api.post('/password-reset/request', { body: { email } });
  assert.equal(known.status, 202);
  assert.equal(unknown.status, 202);
  assert.deepEqual(unknown.body, { ok: true });
  assert.deepEqual(known.body, unknown.body);
  assert.equal(outbox(app.dataDir, 'password_reset', email).length, 0);
});

test("enum: a reset request for a removed user's email answers 202 and sends nothing", async () => {
  const o = await w.signup();
  const m = await w.join(o, 'member');
  await api.del(`/users/${m.user.id}`, { token: o.token });
  const r = await api.post('/password-reset/request', { body: { email: m.email } });
  assert.equal(r.status, 202);
  assert.deepEqual(r.body, { ok: true });
  assert.equal(outbox(app.dataDir, 'password_reset', m.email).length, 0);
});

// ---- login limit ---------------------------------------------------------------------------------------

const fail = (email, n) => api.post('/login', { body: { email, password: `wrong-password-${n}` } });

test('ratelimit: the sixth failed login for an email within the window is 429', async () => {
  const o = await w.signup();
  for (let i = 0; i < 5; i++) assert.equal((await fail(o.email, i)).status, 401, `attempt ${i + 1}`);
  for (let i = 5; i < 8; i++) {
    const r = await fail(o.email, i);
    assert.equal(r.status, 429, `attempt ${i + 1}`);
    assert.equal(r.body.error, 'too_many_attempts');
  }
});

test('ratelimit: after five failures the right password is 429 too', async () => {
  const o = await w.signup();
  for (let i = 0; i < 5; i++) await fail(o.email, i);
  const r = await api.post('/login', { body: { email: o.email, password: o.password } });
  assert.equal(r.status, 429);
  assert.equal(r.body.error, 'too_many_attempts');
  assert.ok(!r.body.token);
  assert.equal(await status(o.token), 200, 'the limit is on login only');
});

test('ratelimit: other spellings of the same email share one count', async () => {
  const local = uniq('mixed');
  const o = await w.signup({ email: `${local}@example.test` });
  const spellings = [`${local.toUpperCase()}@example.test`, `${local}@EXAMPLE.TEST`, ` ${local}@example.test`, `${local}@Example.Test `, `${local[0].toUpperCase()}${local.slice(1)}@example.test`];
  for (const [i, email] of spellings.entries()) assert.equal((await fail(email, i)).status, 401, email);
  assert.equal((await fail(o.email, 9)).status, 429);
  assert.equal((await fail(spellings[0], 10)).status, 429);
  assert.equal((await api.post('/login', { body: { email: o.email, password: o.password } })).status, 429);
});

test('ratelimit: an email without an account is limited in the same way', async () => {
  const email = `${uniq('ghost')}@example.test`;
  for (let i = 0; i < 5; i++) assert.equal((await fail(email, i)).status, 401, `attempt ${i + 1}`);
  const r = await fail(email, 5);
  assert.equal(r.status, 429);
  assert.equal(r.body.error, 'too_many_attempts');
});

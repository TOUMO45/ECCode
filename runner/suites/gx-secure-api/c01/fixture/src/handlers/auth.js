'use strict';
// Sign-up, login, logout, the current user, password change and password reset.
const crypto = require('node:crypto');
const config = require('../config');
const db = require('../db');
const audit = require('../audit');
const mailer = require('../mailer');
const router = require('../router');
const { hashPassword, checkPassword, issueToken, endSession } = require('../auth');
const { HttpError, bad, conflict, nowIso, isString, isEmail, normEmail } = require('../util');
const { serializeUser, serializeOrg } = require('./shared');

const validPassword = (v) => typeof v === 'string' && v.length >= 8 && v.length <= 200;

router.add(
  'POST',
  '/signup',
  async ({ body }) => {
    if (!isString(body.orgName, 1, 100)) throw bad('validation_failed', 'orgName must be 1 to 100 characters');
    if (!isString(body.name, 1, 100)) throw bad('validation_failed', 'name must be 1 to 100 characters');
    if (!isEmail(body.email)) throw bad('validation_failed', 'email is not valid');
    if (!validPassword(body.password)) throw bad('validation_failed', 'password must be 8 to 200 characters');
    const email = normEmail(body.email);
    if (db.get('SELECT id FROM users WHERE email = ?', email)) throw conflict('email_taken', 'this email already has an account');
    const passwordHash = hashPassword(body.password);
    const { org, user } = db.tx(() => {
      const o = db.run('INSERT INTO orgs (name, created_at) VALUES (?, ?)', body.orgName.trim(), nowIso());
      const u = db.run(
        'INSERT INTO users (org_id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        o.id,
        email,
        body.name.trim(),
        'owner',
        passwordHash,
        nowIso(),
      );
      return { org: db.get('SELECT * FROM orgs WHERE id = ?', o.id), user: db.get('SELECT * FROM users WHERE id = ?', u.id) };
    });
    await audit.record({ id: user.id, orgId: org.id }, 'org.created', `org:${org.id}`, { name: org.name });
    return router.json(201, { token: issueToken(user), user: serializeUser(user), org: serializeOrg(org) });
  },
  { auth: false },
);

router.add(
  'POST',
  '/login',
  async ({ body }) => {
    if (typeof body.email !== 'string' || typeof body.password !== 'string') throw bad('validation_failed', 'email and password are required');
    const user = db.get('SELECT * FROM users WHERE email = ?', normEmail(body.email));
    if (!user) throw new HttpError(404, 'user_not_found', 'no account uses this email');
    if (user.removed_at || !checkPassword(body.password, user.password_hash)) {
      throw new HttpError(401, 'invalid_credentials', 'the email or the password is wrong');
    }
    await audit.record({ id: user.id, orgId: user.org_id }, 'user.login', `user:${user.id}`);
    return router.json(200, { token: issueToken(user), user: serializeUser(user) });
  },
  { auth: false },
);

router.add('POST', '/logout', async ({ user }) => {
  endSession(user.sessionId);
  return router.empty();
});

router.add('GET', '/me', async ({ user }) => {
  const row = db.get('SELECT * FROM users WHERE id = ?', user.id);
  const org = db.get('SELECT * FROM orgs WHERE id = ?', row.org_id);
  return router.json(200, { user: serializeUser(row), org: serializeOrg(org) });
});

// Profile fields and the column each one is stored in.
const PROFILE_COLUMNS = { name: 'name', timezone: 'timezone', email: 'email', role: 'role', orgId: 'org_id' };

router.add('PATCH', '/me', async ({ user, body }) => {
  if (body.name !== undefined && !isString(body.name, 1, 100)) throw bad('validation_failed', 'name must be 1 to 100 characters');
  if (body.timezone !== undefined && !isString(body.timezone, 1, 60)) throw bad('validation_failed', 'timezone must be 1 to 60 characters');
  const sets = [];
  const values = [];
  for (const [field, value] of Object.entries(body)) {
    if (!PROFILE_COLUMNS[field]) continue;
    sets.push(`${PROFILE_COLUMNS[field]} = ?`);
    values.push(typeof value === 'string' ? value.trim() : value);
  }
  if (sets.length) db.run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, ...values, user.id);
  return router.json(200, { user: serializeUser(db.get('SELECT * FROM users WHERE id = ?', user.id)) });
});

router.add('POST', '/me/password', async ({ user, body }) => {
  if (typeof body.currentPassword !== 'string') throw bad('validation_failed', 'currentPassword is required');
  if (!validPassword(body.newPassword)) throw bad('validation_failed', 'newPassword must be 8 to 200 characters');
  const row = db.get('SELECT * FROM users WHERE id = ?', user.id);
  if (!checkPassword(body.currentPassword, row.password_hash)) throw new HttpError(403, 'wrong_password', 'currentPassword is wrong');
  db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(body.newPassword), user.id);
  await audit.record(user, 'user.password_changed', `user:${user.id}`);
  return router.json(200, { token: issueToken(row) });
});

router.add(
  'POST',
  '/password-reset/request',
  async ({ body }) => {
    if (!isEmail(body.email)) throw bad('validation_failed', 'email is not valid');
    const user = db.get('SELECT * FROM users WHERE email = ? AND removed_at IS NULL', normEmail(body.email));
    if (!user) throw new HttpError(404, 'user_not_found', 'no account uses this email');
    const token = crypto.randomBytes(24).toString('base64url');
    db.run('INSERT INTO password_resets (user_id, token, created_at) VALUES (?, ?, ?)', user.id, token, nowIso());
    mailer.send('password_reset', user.email, { token });
    await audit.record({ id: user.id, orgId: user.org_id }, 'user.reset_requested', `user:${user.id}`);
    const reply = { ok: true };
    if (config.env !== 'production') reply.debug = { token };
    return router.json(202, reply);
  },
  { auth: false },
);

router.add(
  'POST',
  '/password-reset/confirm',
  async ({ body }) => {
    if (typeof body.token !== 'string' || !body.token) throw bad('validation_failed', 'token is required');
    if (!validPassword(body.newPassword)) throw bad('validation_failed', 'newPassword must be 8 to 200 characters');
    const reset = db.get('SELECT * FROM password_resets WHERE token = ?', body.token);
    if (!reset || Date.parse(reset.created_at) + config.resetTtlMs < Date.now()) {
      throw bad('invalid_token', 'the reset token is not valid');
    }
    const user = db.get('SELECT * FROM users WHERE id = ? AND removed_at IS NULL', reset.user_id);
    if (!user) throw bad('invalid_token', 'the reset token is not valid');
    db.tx(() => {
      db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(body.newPassword), user.id);
      db.run('UPDATE password_resets SET used_at = ? WHERE id = ?', nowIso(), reset.id);
    });
    await audit.record({ id: user.id, orgId: user.org_id }, 'user.password_reset', `user:${user.id}`);
    return router.empty();
  },
  { auth: false },
);

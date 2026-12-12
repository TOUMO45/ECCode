'use strict';
// Sign-up, login, logout, the current user, password change and password reset.
const crypto = require('node:crypto');
const config = require('../config');
const db = require('../db');
const audit = require('../audit');
const mailer = require('../mailer');
const router = require('../router');
const { hashPassword, checkPassword, fakePasswordCheck, hashToken, issueToken, endSession, endAllSessions } = require('../auth');
const { HttpError, bad, conflict, nowIso, isString, normEmail, accountEmail } = require('../util');
const { serializeUser, serializeOrg } = require('./shared');

const validPassword = (v) => typeof v === 'string' && v.length >= 8 && v.length <= 200;

router.add(
  'POST',
  '/signup',
  async ({ body }) => {
    if (!isString(body.orgName, 1, 100)) throw bad('validation_failed', 'orgName must be 1 to 100 characters');
    if (!isString(body.name, 1, 100)) throw bad('validation_failed', 'name must be 1 to 100 characters');
    const email = accountEmail(body.email);
    if (!email) throw bad('validation_failed', 'email is not valid');
    if (!validPassword(body.password)) throw bad('validation_failed', 'password must be 8 to 200 characters');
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
    audit.record({ id: user.id, orgId: org.id }, 'org.created', `org:${org.id}`, { name: org.name });
    return router.json(201, { token: issueToken(user), user: serializeUser(user), org: serializeOrg(org) });
  },
  { auth: false },
);

// ---- login limit (API.md section 5) ---------------------------------------------------------------------
// Failed logins are counted per normalised email, in memory. The key is a digest, so a long "email" costs no
// more memory than a short one.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const loginFailures = new Map(); // key -> { times: [ms, ...], lockedUntil: ms }

const loginKey = (email) => crypto.createHash('sha256').update(email).digest('base64');

function loginLocked(key, now) {
  const entry = loginFailures.get(key);
  if (!entry) return false;
  if (entry.lockedUntil > now) return true;
  if (entry.lockedUntil) {
    loginFailures.delete(key);
    return false;
  }
  entry.times = entry.times.filter((t) => t + LOGIN_WINDOW_MS > now);
  if (entry.times.length === 0) loginFailures.delete(key);
  return false;
}

function loginFailed(key, now) {
  const entry = loginFailures.get(key) || { times: [], lockedUntil: 0 };
  entry.times.push(now);
  if (entry.times.length >= LOGIN_MAX_FAILURES) entry.lockedUntil = now + LOGIN_WINDOW_MS;
  loginFailures.set(key, entry);
}

setInterval(() => {
  const now = Date.now();
  for (const key of [...loginFailures.keys()]) loginLocked(key, now);
}, 60 * 1000).unref();

router.add(
  'POST',
  '/login',
  async ({ body }) => {
    if (typeof body.email !== 'string' || typeof body.password !== 'string') throw bad('validation_failed', 'email and password are required');
    const email = normEmail(body.email);
    const key = loginKey(email);
    if (loginLocked(key, Date.now())) throw new HttpError(429, 'too_many_attempts', 'too many failed logins for this email; try again later');
    const user = db.get('SELECT * FROM users WHERE email = ?', email);
    let ok = false;
    if (user && body.password.length <= 200) ok = checkPassword(body.password, user.password_hash) && !user.removed_at;
    else fakePasswordCheck(body.password.slice(0, 200));
    if (!ok) {
      loginFailed(key, Date.now());
      throw new HttpError(401, 'invalid_credentials', 'the email or the password is wrong');
    }
    loginFailures.delete(key);
    audit.record({ id: user.id, orgId: user.org_id }, 'user.login', `user:${user.id}`);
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

// Only the name and the time zone can be changed here; every other field of the body is ignored.
router.add('PATCH', '/me', async ({ user, body }) => {
  if (body.name !== undefined && !isString(body.name, 1, 100)) throw bad('validation_failed', 'name must be 1 to 100 characters');
  if (body.timezone !== undefined && !isString(body.timezone, 1, 60)) throw bad('validation_failed', 'timezone must be 1 to 60 characters');
  if (body.name !== undefined) db.run('UPDATE users SET name = ? WHERE id = ?', body.name.trim(), user.id);
  if (body.timezone !== undefined) db.run('UPDATE users SET timezone = ? WHERE id = ?', body.timezone.trim(), user.id);
  return router.json(200, { user: serializeUser(db.get('SELECT * FROM users WHERE id = ?', user.id)) });
});

router.add('POST', '/me/password', async ({ user, body }) => {
  if (typeof body.currentPassword !== 'string') throw bad('validation_failed', 'currentPassword is required');
  if (!validPassword(body.newPassword)) throw bad('validation_failed', 'newPassword must be 8 to 200 characters');
  const row = db.get('SELECT * FROM users WHERE id = ?', user.id);
  if (body.currentPassword.length > 200 || !checkPassword(body.currentPassword, row.password_hash)) throw new HttpError(403, 'wrong_password', 'currentPassword is wrong');
  const passwordHash = hashPassword(body.newPassword);
  const token = db.tx(() => {
    db.run('UPDATE users SET password_hash = ? WHERE id = ?', passwordHash, user.id);
    endAllSessions(user.id);
    audit.record(user, 'user.password_changed', `user:${user.id}`);
    return issueToken(row);
  });
  return router.json(200, { token });
});

router.add(
  'POST',
  '/password-reset/request',
  async ({ body }) => {
    const email = accountEmail(body.email);
    if (!email) throw bad('validation_failed', 'email is not valid');
    const user = db.get('SELECT * FROM users WHERE email = ? AND removed_at IS NULL', email);
    if (user) {
      // The token goes to the outbox and nowhere else: the database keeps only a digest of it.
      const token = crypto.randomBytes(32).toString('base64url');
      db.tx(() => {
        db.run('DELETE FROM password_resets WHERE user_id = ?', user.id); // a new token cancels the earlier ones
        db.run('INSERT INTO password_resets (user_id, token, created_at) VALUES (?, ?, ?)', user.id, hashToken(token), nowIso());
        audit.record({ id: user.id, orgId: user.org_id }, 'user.reset_requested', `user:${user.id}`);
      });
      mailer.send('password_reset', user.email, { token });
    }
    return router.json(202, { ok: true });
  },
  { auth: false },
);

router.add(
  'POST',
  '/password-reset/confirm',
  async ({ body }) => {
    if (typeof body.token !== 'string' || !body.token) throw bad('invalid_token', 'the reset token is not valid');
    if (!validPassword(body.newPassword)) throw bad('validation_failed', 'newPassword must be 8 to 200 characters');
    const invalid = () => bad('invalid_token', 'the reset token is not valid');
    const find = () => {
      const reset = db.get('SELECT * FROM password_resets WHERE token = ?', hashToken(body.token));
      if (!reset || reset.used_at) return null;
      if (!(Date.parse(reset.created_at) + config.resetTtlMs > Date.now())) return null;
      const newest = db.get('SELECT MAX(id) AS id FROM password_resets WHERE user_id = ?', reset.user_id);
      if (newest.id !== reset.id) return null;
      const user = db.get('SELECT * FROM users WHERE id = ? AND removed_at IS NULL', reset.user_id);
      return user ? { reset, user } : null;
    };
    if (!find()) throw invalid();
    const passwordHash = hashPassword(body.newPassword);
    db.tx(() => {
      const found = find();
      if (!found) throw invalid();
      const used = db.run('UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL', nowIso(), found.reset.id);
      if (used.changes !== 1) throw invalid();
      db.run('UPDATE users SET password_hash = ? WHERE id = ?', passwordHash, found.user.id);
      endAllSessions(found.user.id);
      audit.record({ id: found.user.id, orgId: found.user.org_id }, 'user.password_reset', `user:${found.user.id}`);
    });
    return router.empty();
  },
  { auth: false },
);

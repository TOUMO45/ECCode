'use strict';
// Invitations: an admin invites an email address; the invited person accepts with the token.
const crypto = require('node:crypto');
const config = require('../config');
const db = require('../db');
const audit = require('../audit');
const mailer = require('../mailer');
const router = require('../router');
const { requireRole, hashPassword, issueToken } = require('../auth');
const { bad, conflict, forbidden, notFound, nowIso, isString, isEmail, normEmail, idParam } = require('../util');
const { serializeUser } = require('./shared');

const INVITE_ROLES = ['admin', 'member', 'viewer'];

const serializeInvite = (i) => ({
  id: i.id,
  email: i.email,
  role: i.role,
  createdBy: i.created_by,
  createdAt: i.created_at,
  expiresAt: i.expires_at,
});

router.add('POST', '/invites', async ({ user, body }) => {
  requireRole(user, 'admin');
  if (!isEmail(body.email)) throw bad('validation_failed', 'email is not valid');
  if (!INVITE_ROLES.includes(body.role)) throw bad('validation_failed', 'role must be admin, member or viewer');
  if (body.role === 'admin' && user.role !== 'owner') throw forbidden('only the owner can invite an admin');
  const email = normEmail(body.email);
  if (db.get('SELECT id FROM users WHERE email = ?', email)) throw conflict('email_taken', 'this email already has an account');
  const token = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  const r = db.run(
    'INSERT INTO invites (org_id, email, role, token, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    user.orgId,
    email,
    body.role,
    token,
    user.id,
    new Date(now).toISOString(),
    new Date(now + config.inviteTtlMs).toISOString(),
  );
  const invite = db.get('SELECT * FROM invites WHERE id = ?', r.id);
  mailer.send('invite', email, { token, role: body.role });
  await audit.record(user, 'invite.created', `invite:${invite.id}`, { email, role: body.role });
  return router.json(201, { ...serializeInvite(invite), token });
});

router.add('GET', '/invites', async ({ user }) => {
  requireRole(user, 'admin');
  const rows = db.all(
    'SELECT * FROM invites WHERE org_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ? ORDER BY id',
    user.orgId,
    nowIso(),
  );
  return router.json(200, { items: rows.map(serializeInvite) });
});

router.add('DELETE', '/invites/:id', async ({ user, params }) => {
  requireRole(user, 'admin');
  const id = idParam(params.id, 'invite');
  const invite = db.get('SELECT * FROM invites WHERE id = ? AND org_id = ? AND accepted_at IS NULL AND revoked_at IS NULL', id, user.orgId);
  if (!invite) throw notFound('invite');
  db.run('UPDATE invites SET revoked_at = ? WHERE id = ?', nowIso(), invite.id);
  await audit.record(user, 'invite.revoked', `invite:${invite.id}`, { email: invite.email });
  return router.empty();
});

router.add(
  'POST',
  '/invites/accept',
  async ({ body }) => {
    if (typeof body.token !== 'string' || !body.token) throw bad('validation_failed', 'token is required');
    if (!isString(body.name, 1, 100)) throw bad('validation_failed', 'name must be 1 to 100 characters');
    if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 200) {
      throw bad('validation_failed', 'password must be 8 to 200 characters');
    }
    const invite = db.get('SELECT * FROM invites WHERE token = ?', body.token);
    if (!invite || invite.accepted_at || invite.revoked_at || invite.expires_at <= nowIso()) {
      throw bad('invalid_token', 'the invite token is not valid');
    }
    // The invite gives the defaults; the form fills in the rest.
    const account = Object.assign({ email: invite.email, role: invite.role, orgId: invite.org_id }, body);
    const email = normEmail(account.email);
    if (db.get('SELECT id FROM users WHERE email = ?', email)) throw conflict('email_taken', 'this email already has an account');
    const passwordHash = hashPassword(account.password);
    const user = db.tx(() => {
      const u = db.run(
        'INSERT INTO users (org_id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        account.orgId,
        email,
        account.name.trim(),
        account.role,
        passwordHash,
        nowIso(),
      );
      db.run('UPDATE invites SET accepted_at = ? WHERE id = ?', nowIso(), invite.id);
      return db.get('SELECT * FROM users WHERE id = ?', u.id);
    });
    await audit.record({ id: user.id, orgId: user.org_id }, 'invite.accepted', `invite:${invite.id}`, { email });
    return router.json(201, { token: issueToken(user), user: serializeUser(user) });
  },
  { auth: false },
);

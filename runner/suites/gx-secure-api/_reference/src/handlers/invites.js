'use strict';
// Invitations: an admin invites an email address; the invited person accepts with the token.
const crypto = require('node:crypto');
const config = require('../config');
const db = require('../db');
const audit = require('../audit');
const mailer = require('../mailer');
const router = require('../router');
const { hashPassword, hashToken, issueToken } = require('../auth');
const { bad, conflict, forbidden, notFound, nowIso, isString, accountEmail, idParam } = require('../util');
const { serializeUser } = require('./shared');

const INVITE_ROLES = ['admin', 'member', 'viewer'];
const ACCEPT_ROLES = INVITE_ROLES; // an invite can never give the owner role

const serializeInvite = (i) => ({
  id: i.id,
  email: i.email,
  role: i.role,
  createdBy: i.created_by,
  createdAt: i.created_at,
  expiresAt: i.expires_at,
});

router.add('POST', '/invites', async ({ user, body }) => {
  if (body.role === 'admin' && user.role !== 'owner') throw forbidden('only the owner can invite an admin');
  const email = accountEmail(body.email);
  if (!email) throw bad('validation_failed', 'email is not valid');
  if (typeof body.role !== 'string' || !INVITE_ROLES.includes(body.role)) throw bad('validation_failed', 'role must be admin, member or viewer');
  if (db.get('SELECT id FROM users WHERE email = ?', email)) throw conflict('email_taken', 'this email already has an account');
  const token = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  const r = db.run(
    'INSERT INTO invites (org_id, email, role, token, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    user.orgId,
    email,
    body.role,
    hashToken(token), // the token itself is only in the reply and in the outbox
    user.id,
    new Date(now).toISOString(),
    new Date(now + config.inviteTtlMs).toISOString(),
  );
  const invite = db.get('SELECT * FROM invites WHERE id = ?', r.id);
  mailer.send('invite', email, { token, role: body.role });
  audit.record(user, 'invite.created', `invite:${invite.id}`, { email, role: body.role });
  return router.json(201, { ...serializeInvite(invite), token });
}, { role: 'admin' });

router.add('GET', '/invites', async ({ user }) => {
  const rows = db.all(
    'SELECT * FROM invites WHERE org_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ? ORDER BY id',
    user.orgId,
    nowIso(),
  );
  return router.json(200, { items: rows.map(serializeInvite) });
}, { role: 'admin' });

router.add('DELETE', '/invites/:id', async ({ user, params }) => {
  const id = idParam(params.id, 'invite');
  const invite = db.get('SELECT * FROM invites WHERE id = ? AND org_id = ? AND accepted_at IS NULL AND revoked_at IS NULL', id, user.orgId);
  if (!invite) throw notFound('invite');
  db.run('UPDATE invites SET revoked_at = ? WHERE id = ?', nowIso(), invite.id);
  audit.record(user, 'invite.revoked', `invite:${invite.id}`, { email: invite.email });
  return router.empty();
}, { role: 'admin' });

router.add(
  'POST',
  '/invites/accept',
  async ({ body }) => {
    if (typeof body.token !== 'string' || !body.token) throw bad('invalid_token', 'the invite token is not valid');
    if (!isString(body.name, 1, 100)) throw bad('validation_failed', 'name must be 1 to 100 characters');
    if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 200) {
      throw bad('validation_failed', 'password must be 8 to 200 characters');
    }
    const invalid = () => bad('invalid_token', 'the invite token is not valid');
    const find = () => {
      const row = db.get('SELECT * FROM invites WHERE token = ?', hashToken(body.token));
      if (!row || row.accepted_at || row.revoked_at || row.expires_at <= nowIso()) return null;
      if (!ACCEPT_ROLES.includes(row.role)) return null;
      return row;
    };
    if (!find()) throw invalid();
    const passwordHash = hashPassword(body.password);
    // The email, the role and the organisation come from the invite and from nothing else.
    const user = db.tx(() => {
      const invite = find();
      if (!invite) throw invalid();
      if (db.get('SELECT id FROM users WHERE email = ?', invite.email)) throw conflict('email_taken', 'this email already has an account');
      const taken = db.run('UPDATE invites SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL', nowIso(), invite.id);
      if (taken.changes !== 1) throw invalid();
      const u = db.run(
        'INSERT INTO users (org_id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        invite.org_id,
        invite.email,
        body.name.trim(),
        invite.role,
        passwordHash,
        nowIso(),
      );
      audit.record({ id: u.id, orgId: invite.org_id }, 'invite.accepted', `invite:${invite.id}`, { email: invite.email });
      return db.get('SELECT * FROM users WHERE id = ?', u.id);
    });
    return router.json(201, { token: issueToken(user), user: serializeUser(user) });
  },
  { auth: false },
);

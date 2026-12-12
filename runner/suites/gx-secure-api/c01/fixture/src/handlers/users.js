'use strict';
// The organisation's users: list, change a role, remove.
const db = require('../db');
const audit = require('../audit');
const router = require('../router');
const { ROLES, requireRole } = require('../auth');
const { bad, notFound, idParam } = require('../util');
const { serializeUser } = require('./shared');

function findUser(user, rawId) {
  const id = idParam(rawId, 'user');
  const row = db.get('SELECT * FROM users WHERE id = ? AND org_id = ? AND removed_at IS NULL', id, user.orgId);
  if (!row) throw notFound('user');
  return row;
}

router.add('GET', '/users', async ({ user }) => {
  const rows = db.all('SELECT * FROM users WHERE org_id = ? AND removed_at IS NULL ORDER BY id', user.orgId);
  return router.json(200, { items: rows.map(serializeUser) });
});

router.add('PATCH', '/users/:id', async ({ user, params, body }) => {
  requireRole(user, 'admin');
  const target = findUser(user, params.id);
  if (!ROLES.includes(body.role)) throw bad('validation_failed', 'role must be admin, member or viewer');
  db.run('UPDATE users SET role = ? WHERE id = ?', body.role, target.id);
  await audit.record(user, 'user.role_changed', `user:${target.id}`, { from: target.role, to: body.role });
  return router.json(200, { user: serializeUser(db.get('SELECT * FROM users WHERE id = ?', target.id)) });
});

router.add('DELETE', '/users/:id', async ({ user, params }) => {
  requireRole(user, 'admin');
  const target = findUser(user, params.id);
  db.run('UPDATE users SET removed_at = ? WHERE id = ?', new Date().toISOString(), target.id);
  await audit.record(user, 'user.removed', `user:${target.id}`, { email: target.email });
  return router.empty();
});

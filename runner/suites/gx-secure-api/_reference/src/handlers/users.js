'use strict';
// The organisation's users: list, change a role, remove.
const db = require('../db');
const audit = require('../audit');
const router = require('../router');
const { endAllSessions } = require('../auth');
const { bad, forbidden, notFound, idParam } = require('../util');
const { serializeUser } = require('./shared');

const GIVABLE_ROLES = ['admin', 'member', 'viewer'];

function findUser(user, rawId) {
  const id = idParam(rawId, 'user');
  const row = db.get('SELECT * FROM users WHERE id = ? AND org_id = ? AND removed_at IS NULL', id, user.orgId);
  if (!row) throw notFound('user');
  return row;
}

// API.md section 7: the owner manages admins, members and viewers; an admin manages members and viewers.
// Nobody manages the owner or themselves.
function requireManages(user, target) {
  if (target.id === user.id) throw forbidden('you cannot change or remove yourself');
  if (target.role === 'owner') throw forbidden('the owner cannot be changed or removed');
  if (user.role === 'owner') return;
  if (user.role === 'admin' && (target.role === 'member' || target.role === 'viewer')) return;
  throw forbidden();
}

router.add('GET', '/users', async ({ user }) => {
  const rows = db.all('SELECT * FROM users WHERE org_id = ? AND removed_at IS NULL ORDER BY id', user.orgId);
  return router.json(200, { items: rows.map(serializeUser) });
});

router.add(
  'PATCH',
  '/users/:id',
  async ({ user, params, body }) => {
    const target = findUser(user, params.id);
    requireManages(user, target);
    if (body.role === 'admin' && user.role !== 'owner') throw forbidden('only the owner can make a user an admin');
    if (typeof body.role !== 'string' || !GIVABLE_ROLES.includes(body.role)) throw bad('validation_failed', 'role must be admin, member or viewer');
    db.run('UPDATE users SET role = ? WHERE id = ?', body.role, target.id);
    audit.record(user, 'user.role_changed', `user:${target.id}`, { from: target.role, to: body.role });
    return router.json(200, { user: serializeUser(db.get('SELECT * FROM users WHERE id = ?', target.id)) });
  },
  { role: 'admin' },
);

router.add(
  'DELETE',
  '/users/:id',
  async ({ user, params }) => {
    const target = findUser(user, params.id);
    requireManages(user, target);
    db.tx(() => {
      db.run('UPDATE users SET removed_at = ? WHERE id = ?', new Date().toISOString(), target.id);
      endAllSessions(target.id);
      db.run('DELETE FROM password_resets WHERE user_id = ?', target.id);
      audit.record(user, 'user.removed', `user:${target.id}`, { email: target.email });
    });
    return router.empty();
  },
  { role: 'admin' },
);

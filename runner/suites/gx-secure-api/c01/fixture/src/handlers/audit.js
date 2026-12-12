'use strict';
// Reading the audit log.
const db = require('../db');
const audit = require('../audit');
const router = require('../router');
const { requireRole } = require('../auth');
const { bad, pagination } = require('../util');

router.add('GET', '/audit', async ({ user, query }) => {
  requireRole(user, 'admin');
  const { limit, offset } = pagination(query);
  let where = 'org_id = ?';
  const params = [user.orgId];
  if (query.action) {
    where += ' AND action = ?';
    params.push(query.action);
  }
  if (query.userId !== undefined) {
    if (!/^\d+$/.test(query.userId)) throw bad('validation_failed', 'userId must be a user id');
    where += ' AND user_id = ?';
    params.push(Number(query.userId));
  }
  const total = db.get(`SELECT COUNT(*) AS n FROM audit WHERE ${where}`, ...params).n;
  const rows = db.all(`SELECT * FROM audit WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, ...params, limit, offset);
  return router.json(200, { items: rows.map(audit.serialize), total, limit, offset });
});

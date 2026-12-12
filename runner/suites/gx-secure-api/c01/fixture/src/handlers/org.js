'use strict';
// The caller's organisation.
const db = require('../db');
const audit = require('../audit');
const router = require('../router');
const { requireRole } = require('../auth');
const { bad, isString } = require('../util');
const { serializeOrg } = require('./shared');

router.add('GET', '/org', async ({ user }) => {
  return router.json(200, { org: serializeOrg(db.get('SELECT * FROM orgs WHERE id = ?', user.orgId)) });
});

router.add('PATCH', '/org', async ({ user, body }) => {
  requireRole(user, 'owner');
  if (!isString(body.name, 1, 100)) throw bad('validation_failed', 'name must be 1 to 100 characters');
  db.run('UPDATE orgs SET name = ? WHERE id = ?', body.name.trim(), user.orgId);
  await audit.record(user, 'org.renamed', `org:${user.orgId}`, { name: body.name.trim() });
  return router.json(200, { org: serializeOrg(db.get('SELECT * FROM orgs WHERE id = ?', user.orgId)) });
});

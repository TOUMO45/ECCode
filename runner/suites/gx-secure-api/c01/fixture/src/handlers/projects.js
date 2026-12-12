'use strict';
// Projects group invoices.
const db = require('../db');
const audit = require('../audit');
const router = require('../router');
const { requireRole } = require('../auth');
const { bad, conflict, notFound, nowIso, isString, idParam, pagination } = require('../util');
const { serializeProject, serializeInvoice, invoiceDetail, findProject } = require('./shared');

function validate(body, partial) {
  if (!(partial && body.name === undefined) && !isString(body.name, 1, 100)) throw bad('validation_failed', 'name must be 1 to 100 characters');
  if (body.code !== undefined && body.code !== null && !isString(body.code, 1, 20)) throw bad('validation_failed', 'code must be 1 to 20 characters');
}

router.add('GET', '/projects', async ({ user, query }) => {
  const { limit, offset } = pagination(query);
  const total = db.get('SELECT COUNT(*) AS n FROM projects WHERE org_id = ?', user.orgId).n;
  const rows = db.all('SELECT * FROM projects WHERE org_id = ? ORDER BY id LIMIT ? OFFSET ?', user.orgId, limit, offset);
  return router.json(200, { items: rows.map(serializeProject), total, limit, offset });
});

router.add('POST', '/projects', async ({ user, body }) => {
  requireRole(user, 'member');
  validate(body, false);
  const r = db.run('INSERT INTO projects (org_id, name, code, created_at) VALUES (?, ?, ?, ?)', user.orgId, body.name.trim(), body.code || null, nowIso());
  await audit.record(user, 'project.created', `project:${r.id}`, { name: body.name.trim() });
  return router.json(201, { project: serializeProject(db.get('SELECT * FROM projects WHERE id = ?', r.id)) });
});

router.add('GET', '/projects/:id', async ({ user, params }) => {
  return router.json(200, { project: serializeProject(findProject(user, params.id)) });
});

router.add('PATCH', '/projects/:id', async ({ user, params, body }) => {
  requireRole(user, 'member');
  const project = findProject(user, params.id);
  validate(body, true);
  const name = body.name !== undefined ? body.name.trim() : project.name;
  const code = body.code !== undefined ? body.code : project.code;
  db.run('UPDATE projects SET name = ?, code = ? WHERE id = ?', name, code, project.id);
  await audit.record(user, 'project.updated', `project:${project.id}`);
  return router.json(200, { project: serializeProject(db.get('SELECT * FROM projects WHERE id = ?', project.id)) });
});

router.add('DELETE', '/projects/:id', async ({ user, params }) => {
  requireRole(user, 'admin');
  const project = findProject(user, params.id);
  if (db.get('SELECT id FROM invoices WHERE project_id = ? LIMIT 1', project.id)) throw conflict('project_in_use', 'the project still has invoices');
  db.run('DELETE FROM projects WHERE id = ?', project.id);
  await audit.record(user, 'project.deleted', `project:${project.id}`, { name: project.name });
  return router.empty();
});

router.add('GET', '/projects/:id/invoices', async ({ user, params, query }) => {
  const project = findProject(user, params.id);
  const { limit, offset } = pagination(query);
  const total = db.get('SELECT COUNT(*) AS n FROM invoices WHERE project_id = ? AND org_id = ?', project.id, user.orgId).n;
  const rows = db.all('SELECT * FROM invoices WHERE project_id = ? AND org_id = ? ORDER BY id LIMIT ? OFFSET ?', project.id, user.orgId, limit, offset);
  return router.json(200, { items: rows.map(serializeInvoice), total, limit, offset });
});

router.add('GET', '/projects/:id/invoices/:invoiceId', async ({ user, params }) => {
  findProject(user, params.id);
  const invoice = db.get('SELECT * FROM invoices WHERE id = ?', idParam(params.invoiceId, 'invoice'));
  if (!invoice) throw notFound('invoice');
  return router.json(200, { invoice: invoiceDetail(invoice) });
});

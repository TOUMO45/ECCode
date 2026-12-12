'use strict';
// Invoices: create, search, read, update, delete and the status workflow (draft -> sent -> paid, or void).
const db = require('../db');
const audit = require('../audit');
const webhooks = require('../webhooks');
const router = require('../router');
const { requireRole } = require('../auth');
const { HttpError, bad, conflict, nowIso, isString, isInt, isEmail, isDate, pagination, likeLiteral } = require('../util');
const { serializeInvoice, invoiceDetail, itemsOf, findInvoice, recalculate } = require('./shared');
const { validateItem } = require('./items');

const STATUSES = ['draft', 'sent', 'paid', 'void'];

// Request field -> column, for the fields of an invoice row.
const INVOICE_COLUMNS = {
  customerName: 'customer_name',
  customerEmail: 'customer_email',
  projectId: 'project_id',
  issueDate: 'issue_date',
  dueDate: 'due_date',
  taxRateBp: 'tax_rate_bp',
  notes: 'notes',
  number: 'number',
  status: 'status',
  amountPaid: 'amount_paid',
  orgId: 'org_id',
};

const SORT_COLUMNS = {
  number: 'i.number',
  issueDate: 'i.issue_date',
  dueDate: 'i.due_date',
  total: 'i.total',
  customerName: 'i.customer_name',
  status: 'i.status',
  createdAt: 'i.id',
};

// Checks the editable fields of an invoice. With partial = true only the given fields are checked.
function validateFields(body, partial) {
  const given = (f) => body[f] !== undefined;
  if ((!partial || given('customerName')) && !isString(body.customerName, 1, 200)) throw bad('validation_failed', 'customerName must be 1 to 200 characters');
  if (given('customerEmail') && body.customerEmail !== null && !isEmail(body.customerEmail)) throw bad('validation_failed', 'customerEmail is not valid');
  if ((!partial || given('issueDate')) && !isDate(body.issueDate)) throw bad('validation_failed', 'issueDate must be a date (YYYY-MM-DD)');
  if ((!partial || given('dueDate')) && !isDate(body.dueDate)) throw bad('validation_failed', 'dueDate must be a date (YYYY-MM-DD)');
  if (given('taxRateBp') && !isInt(body.taxRateBp, 0, 10000)) throw bad('validation_failed', 'taxRateBp must be an integer from 0 to 10000');
  if (given('notes') && (typeof body.notes !== 'string' || body.notes.length > 2000)) throw bad('validation_failed', 'notes must be at most 2000 characters');
  if (given('projectId') && body.projectId !== null) {
    if (!isInt(body.projectId, 1, Number.MAX_SAFE_INTEGER)) throw bad('validation_failed', 'projectId must be a project id or null');
    if (!db.get('SELECT id FROM projects WHERE id = ?', body.projectId)) throw bad('invalid_project', 'no such project');
  }
}

// Allocates the next invoice number of the organisation (INV-0001, INV-0002, ...).
function nextNumber(orgId) {
  const org = db.get('SELECT next_invoice_no FROM orgs WHERE id = ?', orgId);
  db.run('UPDATE orgs SET next_invoice_no = next_invoice_no + 1 WHERE id = ?', orgId);
  return `INV-${String(org.next_invoice_no).padStart(4, '0')}`;
}

router.add('POST', '/invoices', async ({ user, body }) => {
  requireRole(user, 'member');
  validateFields(body, false);
  if (body.dueDate < body.issueDate) throw bad('validation_failed', 'dueDate cannot be before issueDate');
  const items = body.items === undefined ? [] : body.items;
  if (!Array.isArray(items) || items.length > 100) throw bad('validation_failed', 'items must be a list of at most 100 line items');
  items.forEach(validateItem);
  const id = db.tx(() => {
    const now = nowIso();
    const r = db.run(
      `INSERT INTO invoices (org_id, number, customer_name, customer_email, project_id, issue_date, due_date, tax_rate_bp, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      user.orgId,
      nextNumber(user.orgId),
      body.customerName.trim(),
      body.customerEmail || null,
      body.projectId || null,
      body.issueDate,
      body.dueDate,
      body.taxRateBp || 0,
      body.notes || '',
      user.id,
      now,
      now,
    );
    for (const item of items) {
      db.run('INSERT INTO invoice_items (invoice_id, description, quantity, unit_price) VALUES (?, ?, ?, ?)', r.id, item.description.trim(), item.quantity, item.unitPrice);
    }
    recalculate(r.id);
    return r.id;
  });
  const invoice = invoiceDetail(db.get('SELECT * FROM invoices WHERE id = ?', id));
  await audit.record(user, 'invoice.created', `invoice:${id}`, { number: invoice.number });
  webhooks.emit(user.orgId, 'invoice.created', { invoice });
  return router.json(201, { invoice });
});

router.add('GET', '/invoices', async ({ user, query }) => {
  const { limit, offset } = pagination(query);
  let where = 'i.org_id = ?';
  const params = [user.orgId];
  if (query.status) where += ` AND i.status = '${query.status}'`;
  if (query.customer) {
    where += " AND i.customer_name LIKE ? ESCAPE '\\'";
    params.push(`%${likeLiteral(query.customer)}%`);
  }
  if (query.q) {
    where += " AND (i.number LIKE ? ESCAPE '\\' OR i.customer_name LIKE ? ESCAPE '\\' OR i.notes LIKE ? ESCAPE '\\')";
    const pattern = `%${likeLiteral(query.q)}%`;
    params.push(pattern, pattern, pattern);
  }
  if (query.projectId !== undefined) {
    if (!/^\d+$/.test(query.projectId)) throw bad('validation_failed', 'projectId must be a project id');
    where += ' AND i.project_id = ?';
    params.push(Number(query.projectId));
  }
  for (const [field, op] of [['from', '>='], ['to', '<=']]) {
    if (query[field] === undefined) continue;
    if (!isDate(query[field])) throw bad('validation_failed', `${field} must be a date (YYYY-MM-DD)`);
    where += ` AND i.issue_date ${op} ?`;
    params.push(query[field]);
  }
  const sort = SORT_COLUMNS[query.sort] || query.sort || 'i.number';
  const order = query.order || 'asc';
  const total = db.get(`SELECT COUNT(*) AS n FROM invoices i WHERE ${where}`, ...params).n;
  const rows = db.all(`SELECT i.* FROM invoices i WHERE ${where} ORDER BY ${sort} ${order}, i.id ASC LIMIT ? OFFSET ?`, ...params, limit, offset);
  return router.json(200, { items: rows.map(serializeInvoice), total, limit, offset });
});

router.add('GET', '/invoices/:id', async ({ user, params }) => {
  return router.json(200, { invoice: invoiceDetail(findInvoice(user, params.id)) });
});

router.add('PATCH', '/invoices/:id', async ({ user, params, body }) => {
  requireRole(user, 'member');
  const invoice = findInvoice(user, params.id);
  if (invoice.status !== 'draft') throw conflict('invalid_state', 'only a draft invoice can be edited');
  validateFields(body, true);
  const issue = body.issueDate || invoice.issue_date;
  const due = body.dueDate || invoice.due_date;
  if (due < issue) throw bad('validation_failed', 'dueDate cannot be before issueDate');
  const sets = [];
  const values = [];
  for (const [field, value] of Object.entries(body)) {
    const column = INVOICE_COLUMNS[field];
    if (!column) continue;
    sets.push(`${column} = ?`);
    values.push(typeof value === 'string' && field === 'customerName' ? value.trim() : value);
  }
  if (sets.length) {
    db.tx(() => {
      db.run(`UPDATE invoices SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...values, nowIso(), invoice.id);
      recalculate(invoice.id);
    });
  }
  await audit.record(user, 'invoice.updated', `invoice:${invoice.id}`, { fields: Object.keys(body) });
  return router.json(200, { invoice: invoiceDetail(db.get('SELECT * FROM invoices WHERE id = ?', invoice.id)) });
});

router.add('DELETE', '/invoices/:id', async ({ user, params }) => {
  requireRole(user, 'admin');
  const invoice = findInvoice(user, params.id);
  if (invoice.status !== 'draft') throw conflict('invalid_state', 'only a draft invoice can be deleted');
  db.tx(() => {
    db.run('DELETE FROM invoice_items WHERE invoice_id = ?', invoice.id);
    db.run('DELETE FROM attachments WHERE invoice_id = ?', invoice.id);
    db.run('DELETE FROM invoices WHERE id = ?', invoice.id);
  });
  await audit.record(user, 'invoice.deleted', `invoice:${invoice.id}`, { number: invoice.number });
  return router.empty();
});

router.add('POST', '/invoices/:id/send', async ({ user, params }) => {
  requireRole(user, 'member');
  const invoice = findInvoice(user, params.id);
  if (invoice.status !== 'draft') throw conflict('invalid_state', 'only a draft invoice can be sent');
  if (itemsOf(invoice.id).length === 0 || invoice.total <= 0) throw new HttpError(422, 'empty_invoice', 'an invoice needs line items and a total above zero');
  const now = nowIso();
  db.run("UPDATE invoices SET status = 'sent', sent_at = ?, updated_at = ? WHERE id = ?", now, now, invoice.id);
  const sent = invoiceDetail(db.get('SELECT * FROM invoices WHERE id = ?', invoice.id));
  await audit.record(user, 'invoice.sent', `invoice:${invoice.id}`);
  webhooks.emit(user.orgId, 'invoice.sent', { invoice: sent });
  return router.json(200, { invoice: sent });
});

router.add('POST', '/invoices/:id/void', async ({ user, params }) => {
  requireRole(user, 'admin');
  const invoice = findInvoice(user, params.id);
  if (invoice.status !== 'draft' && invoice.status !== 'sent') throw conflict('invalid_state', 'only a draft or sent invoice can be voided');
  if (invoice.amount_paid > 0) throw conflict('invalid_state', 'an invoice with payments cannot be voided');
  const now = nowIso();
  db.run("UPDATE invoices SET status = 'void', voided_at = ?, updated_at = ? WHERE id = ?", now, now, invoice.id);
  const voided = invoiceDetail(db.get('SELECT * FROM invoices WHERE id = ?', invoice.id));
  await audit.record(user, 'invoice.voided', `invoice:${invoice.id}`);
  webhooks.emit(user.orgId, 'invoice.voided', { invoice: voided });
  return router.json(200, { invoice: voided });
});

router.add('POST', '/invoices/:id/duplicate', async ({ user, params }) => {
  const source = findInvoice(user, params.id);
  const id = db.tx(() => {
    const now = nowIso();
    const r = db.run(
      `INSERT INTO invoices (org_id, number, customer_name, customer_email, project_id, issue_date, due_date, tax_rate_bp, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      user.orgId,
      nextNumber(user.orgId),
      source.customer_name,
      source.customer_email,
      source.project_id,
      source.issue_date,
      source.due_date,
      source.tax_rate_bp,
      source.notes,
      user.id,
      now,
      now,
    );
    for (const item of itemsOf(source.id)) {
      db.run('INSERT INTO invoice_items (invoice_id, description, quantity, unit_price) VALUES (?, ?, ?, ?)', r.id, item.description, item.quantity, item.unit_price);
    }
    recalculate(r.id);
    return r.id;
  });
  const invoice = invoiceDetail(db.get('SELECT * FROM invoices WHERE id = ?', id));
  await audit.record(user, 'invoice.created', `invoice:${id}`, { number: invoice.number, copyOf: source.id });
  webhooks.emit(user.orgId, 'invoice.created', { invoice });
  return router.json(201, { invoice });
});

module.exports = { STATUSES };

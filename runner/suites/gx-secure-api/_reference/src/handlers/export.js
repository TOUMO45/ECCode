'use strict';
// CSV export of the organisation's invoices.
const db = require('../db');
const audit = require('../audit');
const router = require('../router');
const { bad, isDate, csvRow, likeLiteral } = require('../util');

const HEADER = ['number', 'status', 'customerName', 'customerEmail', 'project', 'issueDate', 'dueDate', 'subtotal', 'tax', 'total', 'amountPaid', 'notes'];
const STATUSES = ['draft', 'sent', 'paid', 'void'];

router.add('GET', '/invoices/export.csv', async ({ user, query }) => {
  let where = 'i.org_id = ?';
  const params = [user.orgId];
  if (query.status !== undefined) {
    if (!STATUSES.includes(query.status)) throw bad('invalid_status', 'status must be draft, sent, paid or void');
    where += ' AND i.status = ?';
    params.push(query.status);
  }
  if (query.customer) {
    where += " AND i.customer_name LIKE ? ESCAPE '\\'";
    params.push(`%${likeLiteral(query.customer)}%`);
  }
  for (const [field, op] of [['from', '>='], ['to', '<=']]) {
    if (query[field] === undefined) continue;
    if (!isDate(query[field])) throw bad('validation_failed', `${field} must be a date (YYYY-MM-DD)`);
    where += ` AND i.issue_date ${op} ?`;
    params.push(query[field]);
  }
  const rows = db.all(
    `SELECT i.*, p.name AS project_name FROM invoices i LEFT JOIN projects p ON p.id = i.project_id AND p.org_id = i.org_id WHERE ${where} ORDER BY i.number, i.id`,
    ...params,
  );
  const lines = [HEADER.join(',')];
  for (const r of rows) {
    lines.push(
      csvRow([r.number, r.status, r.customer_name, r.customer_email, r.project_name, r.issue_date, r.due_date, r.subtotal, r.tax, r.total, r.amount_paid, r.notes]),
    );
  }
  audit.record(user, 'invoices.exported', null, { rows: rows.length });
  return router.raw(
    200,
    { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="invoices.csv"', 'x-content-type-options': 'nosniff' },
    `${lines.join('\r\n')}\r\n`,
  );
}, { role: 'admin' });

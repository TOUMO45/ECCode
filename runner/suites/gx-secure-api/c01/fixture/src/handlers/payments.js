'use strict';
// Payments against a sent invoice.
const db = require('../db');
const audit = require('../audit');
const webhooks = require('../webhooks');
const router = require('../router');
const { requireRole } = require('../auth');
const { bad, conflict, nowIso } = require('../util');
const { invoiceDetail, serializePayment, findInvoice } = require('./shared');

const METHODS = ['bank_transfer', 'card', 'cash', 'other'];

router.add('GET', '/invoices/:id/payments', async ({ user, params }) => {
  const invoice = findInvoice(user, params.id);
  const rows = db.all('SELECT * FROM payments WHERE invoice_id = ? ORDER BY id', invoice.id);
  return router.json(200, { items: rows.map(serializePayment) });
});

router.add('POST', '/invoices/:id/payments', async ({ user, params, body }) => {
  requireRole(user, 'admin');
  const invoice = findInvoice(user, params.id);
  const amount = Number(body.amount);
  if (!amount) throw bad('invalid_amount', 'amount must be a positive integer (cents)');
  if (!METHODS.includes(body.method)) throw bad('validation_failed', `method must be one of ${METHODS.join(', ')}`);
  if (body.reference !== undefined && body.reference !== null && (typeof body.reference !== 'string' || body.reference.length > 100)) {
    throw bad('validation_failed', 'reference must be at most 100 characters');
  }
  if (invoice.status !== 'sent') throw conflict('invalid_state', 'payments can only be recorded on a sent invoice');

  // The audit entry is written first: a payment must never exist without its audit trail.
  await audit.record(user, 'payment.recorded', `invoice:${invoice.id}`, { amount, method: body.method });

  const paymentId = db.tx(() => {
    const now = nowIso();
    const r = db.run(
      'INSERT INTO payments (org_id, invoice_id, amount, method, reference, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      user.orgId,
      invoice.id,
      amount,
      body.method,
      body.reference || null,
      user.id,
      now,
    );
    db.run('UPDATE invoices SET amount_paid = amount_paid + ?, updated_at = ? WHERE id = ?', amount, now, invoice.id);
    const after = db.get('SELECT * FROM invoices WHERE id = ?', invoice.id);
    if (after.amount_paid >= after.total) db.run("UPDATE invoices SET status = 'paid', paid_at = ? WHERE id = ?", now, invoice.id);
    return r.id;
  });

  const payment = serializePayment(db.get('SELECT * FROM payments WHERE id = ?', paymentId));
  const updated = invoiceDetail(db.get('SELECT * FROM invoices WHERE id = ?', invoice.id));
  webhooks.emit(user.orgId, 'payment.recorded', { payment, invoice: updated });
  if (updated.status === 'paid') webhooks.emit(user.orgId, 'invoice.paid', { invoice: updated });
  return router.json(201, { payment, invoice: updated });
});

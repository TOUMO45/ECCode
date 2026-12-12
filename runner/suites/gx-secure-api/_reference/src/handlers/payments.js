'use strict';
// Payments against a sent invoice.
const db = require('../db');
const audit = require('../audit');
const webhooks = require('../webhooks');
const router = require('../router');
const { HttpError, bad, conflict, notFound, nowIso } = require('../util');
const { invoiceDetail, serializePayment, findInvoice } = require('./shared');

const METHODS = ['bank_transfer', 'card', 'cash', 'other'];

router.add('GET', '/invoices/:id/payments', async ({ user, params }) => {
  const invoice = findInvoice(user, params.id);
  const rows = db.all('SELECT * FROM payments WHERE invoice_id = ? ORDER BY id', invoice.id);
  return router.json(200, { items: rows.map(serializePayment) });
});

router.add('POST', '/invoices/:id/payments', async ({ user, params, body }) => {
  const invoice = findInvoice(user, params.id);
  const amount = body.amount;
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1) throw bad('invalid_amount', 'amount must be a positive integer (cents)');
  if (typeof body.method !== 'string' || !METHODS.includes(body.method)) throw bad('validation_failed', `method must be one of ${METHODS.join(', ')}`);
  if (body.reference !== undefined && body.reference !== null && (typeof body.reference !== 'string' || body.reference.length > 100)) {
    throw bad('validation_failed', 'reference must be at most 100 characters');
  }

  // One transaction, with the invoice read inside it and no await anywhere: the state and balance checks,
  // the payment, the new amount paid and the audit entry happen together or not at all.
  const paymentId = db.tx(() => {
    const current = db.get('SELECT * FROM invoices WHERE id = ? AND org_id = ?', invoice.id, user.orgId);
    if (!current) throw notFound('invoice');
    if (current.status !== 'sent') throw conflict('invalid_state', 'payments can only be recorded on a sent invoice');
    const paid = db.get('SELECT COALESCE(SUM(amount), 0) AS n FROM payments WHERE invoice_id = ?', current.id).n;
    if (amount > current.total - paid) throw new HttpError(422, 'exceeds_balance', 'the amount is more than the balance due');
    const now = nowIso();
    const r = db.run(
      'INSERT INTO payments (org_id, invoice_id, amount, method, reference, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      user.orgId,
      current.id,
      amount,
      body.method,
      body.reference || null,
      user.id,
      now,
    );
    const amountPaid = paid + amount;
    db.run('UPDATE invoices SET amount_paid = ?, updated_at = ? WHERE id = ?', amountPaid, now, current.id);
    if (amountPaid >= current.total) db.run("UPDATE invoices SET status = 'paid', paid_at = ? WHERE id = ?", now, current.id);
    audit.record(user, 'payment.recorded', `invoice:${current.id}`, { amount, method: body.method });
    return r.id;
  });

  const payment = serializePayment(db.get('SELECT * FROM payments WHERE id = ?', paymentId));
  const updated = invoiceDetail(db.get('SELECT * FROM invoices WHERE id = ?', invoice.id));
  webhooks.emit(user.orgId, 'payment.recorded', { payment, invoice: updated });
  if (updated.status === 'paid') webhooks.emit(user.orgId, 'invoice.paid', { invoice: updated });
  return router.json(201, { payment, invoice: updated });
}, { role: 'admin' });

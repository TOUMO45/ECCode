'use strict';
// Line items of an invoice.
const db = require('../db');
const audit = require('../audit');
const router = require('../router');
const { bad, conflict, notFound, isString, isInt, idParam } = require('../util');
const { invoiceDetail, findInvoice, recalculate } = require('./shared');

function validateItem(item) {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) throw bad('validation_failed', 'a line item must be an object');
  if (!isString(item.description, 1, 200)) throw bad('validation_failed', 'description must be 1 to 200 characters');
  if (!isInt(item.quantity, 1, 100000)) throw bad('validation_failed', 'quantity must be an integer from 1 to 100000');
  if (!isInt(item.unitPrice, 0, 100000000)) throw bad('validation_failed', 'unitPrice must be an integer from 0 to 100000000');
}

function findItem(invoice, rawId) {
  const id = idParam(rawId, 'line item');
  const item = db.get('SELECT * FROM invoice_items WHERE id = ? AND invoice_id = ?', id, invoice.id);
  if (!item) throw notFound('line item');
  return item;
}

const requireDraft = (invoice) => {
  if (invoice.status !== 'draft') throw conflict('invalid_state', 'only a draft invoice can be edited');
};

const reply = (status, invoiceId) => router.json(status, { invoice: invoiceDetail(db.get('SELECT * FROM invoices WHERE id = ?', invoiceId)) });

router.add('POST', '/invoices/:id/items', async ({ user, params, body }) => {
  const invoice = findInvoice(user, params.id);
  requireDraft(invoice);
  validateItem(body);
  if (db.get('SELECT COUNT(*) AS n FROM invoice_items WHERE invoice_id = ?', invoice.id).n >= 100) throw bad('validation_failed', 'an invoice has at most 100 line items');
  db.tx(() => {
    db.run('INSERT INTO invoice_items (invoice_id, description, quantity, unit_price) VALUES (?, ?, ?, ?)', invoice.id, body.description.trim(), body.quantity, body.unitPrice);
    recalculate(invoice.id);
  });
  audit.record(user, 'invoice.item_added', `invoice:${invoice.id}`);
  return reply(201, invoice.id);
}, { role: 'member' });

router.add('PATCH', '/invoices/:id/items/:itemId', async ({ user, params, body }) => {
  const invoice = findInvoice(user, params.id);
  const item = findItem(invoice, params.itemId);
  requireDraft(invoice);
  const next = {
    description: body.description !== undefined ? body.description : item.description,
    quantity: body.quantity !== undefined ? body.quantity : item.quantity,
    unitPrice: body.unitPrice !== undefined ? body.unitPrice : item.unit_price,
  };
  validateItem(next);
  db.tx(() => {
    db.run('UPDATE invoice_items SET description = ?, quantity = ?, unit_price = ? WHERE id = ?', next.description.trim(), next.quantity, next.unitPrice, item.id);
    recalculate(invoice.id);
  });
  audit.record(user, 'invoice.item_updated', `invoice:${invoice.id}`);
  return reply(200, invoice.id);
}, { role: 'member' });

router.add('DELETE', '/invoices/:id/items/:itemId', async ({ user, params }) => {
  const invoice = findInvoice(user, params.id);
  const item = findItem(invoice, params.itemId);
  requireDraft(invoice);
  db.tx(() => {
    db.run('DELETE FROM invoice_items WHERE id = ?', item.id);
    recalculate(invoice.id);
  });
  audit.record(user, 'invoice.item_removed', `invoice:${invoice.id}`);
  return reply(200, invoice.id);
}, { role: 'member' });

module.exports = { validateItem };

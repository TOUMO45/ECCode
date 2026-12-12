'use strict';
// Row lookups scoped to the caller's organisation, and the JSON shape of each resource.
const db = require('../db');
const { notFound, idParam } = require('../util');

const serializeUser = (u) => ({
  id: u.id,
  orgId: u.org_id,
  name: u.name,
  email: u.email,
  role: u.role,
  timezone: u.timezone,
  createdAt: u.created_at,
});

const serializeOrg = (o) => ({ id: o.id, name: o.name, createdAt: o.created_at });

const serializeProject = (p) => ({ id: p.id, name: p.name, code: p.code, createdAt: p.created_at });

const serializeItem = (i) => ({
  id: i.id,
  description: i.description,
  quantity: i.quantity,
  unitPrice: i.unit_price,
  amount: i.quantity * i.unit_price,
});

// An invoice without its line items (the shape used in lists).
function serializeInvoice(inv) {
  const project = inv.project_id ? db.get('SELECT id, name FROM projects WHERE id = ? AND org_id = ?', inv.project_id, inv.org_id) : null;
  return {
    id: inv.id,
    number: inv.number,
    status: inv.status,
    customerName: inv.customer_name,
    customerEmail: inv.customer_email,
    projectId: inv.project_id,
    project: project ? { id: project.id, name: project.name } : null,
    issueDate: inv.issue_date,
    dueDate: inv.due_date,
    taxRateBp: inv.tax_rate_bp,
    notes: inv.notes,
    subtotal: inv.subtotal,
    tax: inv.tax,
    total: inv.total,
    amountPaid: inv.amount_paid,
    balanceDue: inv.total - inv.amount_paid,
    createdBy: inv.created_by,
    createdAt: inv.created_at,
    updatedAt: inv.updated_at,
    sentAt: inv.sent_at,
    paidAt: inv.paid_at,
    voidedAt: inv.voided_at,
  };
}

const itemsOf = (invoiceId) => db.all('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id', invoiceId);

// The full invoice: summary plus line items.
function invoiceDetail(inv) {
  return { ...serializeInvoice(inv), items: itemsOf(inv.id).map(serializeItem) };
}

const serializePayment = (p) => ({
  id: p.id,
  invoiceId: p.invoice_id,
  amount: p.amount,
  method: p.method,
  reference: p.reference,
  createdBy: p.created_by,
  createdAt: p.created_at,
});

const serializeAttachment = (a) => ({
  id: a.id,
  invoiceId: a.invoice_id,
  filename: a.filename,
  contentType: a.content_type,
  size: a.size,
  uploadedBy: a.uploaded_by,
  createdAt: a.created_at,
});

// The caller's invoice with this id, or a 404.
function findInvoice(user, rawId) {
  const id = idParam(rawId, 'invoice');
  const inv = db.get('SELECT * FROM invoices WHERE id = ? AND org_id = ?', id, user.orgId);
  if (!inv) throw notFound('invoice');
  return inv;
}

function findProject(user, rawId) {
  const id = idParam(rawId, 'project');
  const project = db.get('SELECT * FROM projects WHERE id = ? AND org_id = ?', id, user.orgId);
  if (!project) throw notFound('project');
  return project;
}

// Recomputes subtotal, tax and total from the line items (API.md "Amounts").
function recalculate(invoiceId) {
  const inv = db.get('SELECT * FROM invoices WHERE id = ?', invoiceId);
  const subtotal = itemsOf(invoiceId).reduce((sum, i) => sum + i.quantity * i.unit_price, 0);
  // BigInt: subtotal x rate can be larger than a double holds exactly.
  const tax = Number((BigInt(subtotal) * BigInt(inv.tax_rate_bp) + 5000n) / 10000n);
  db.run('UPDATE invoices SET subtotal = ?, tax = ?, total = ?, updated_at = ? WHERE id = ?', subtotal, tax, subtotal + tax, new Date().toISOString(), invoiceId);
}

module.exports = {
  serializeUser,
  serializeOrg,
  serializeProject,
  serializeItem,
  serializeInvoice,
  invoiceDetail,
  itemsOf,
  serializePayment,
  serializeAttachment,
  findInvoice,
  findProject,
  recalculate,
};

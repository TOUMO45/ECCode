'use strict';
// Files attached to an invoice. They live under DATA_DIR/attachments/<org id>/<invoice id>/.
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const db = require('../db');
const audit = require('../audit');
const router = require('../router');
const { requireRole } = require('../auth');
const { HttpError, bad, conflict, notFound, nowIso, isString, idParam } = require('../util');
const { serializeAttachment, findInvoice } = require('./shared');

const CONTENT_TYPES = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'text/plain': '.txt',
  'text/csv': '.csv',
};
const TYPE_BY_EXTENSION = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.txt': 'text/plain', '.csv': 'text/csv' };

const invoiceDir = (orgId, invoiceId) => path.join(config.attachmentsDir, String(orgId), String(invoiceId));

function download(file, filename, contentType) {
  const data = fs.readFileSync(file);
  return router.raw(
    200,
    {
      'content-type': contentType,
      'content-length': data.length,
      'content-disposition': `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
      'x-content-type-options': 'nosniff',
    },
    data,
  );
}

router.add('GET', '/invoices/:id/attachments', async ({ user, params }) => {
  const invoice = findInvoice(user, params.id);
  const rows = db.all('SELECT * FROM attachments WHERE invoice_id = ? ORDER BY id', invoice.id);
  return router.json(200, { items: rows.map(serializeAttachment) });
});

router.add('POST', '/invoices/:id/attachments', async ({ user, params, body }) => {
  requireRole(user, 'member');
  const invoice = findInvoice(user, params.id);
  if (!isString(body.filename, 1, 100)) throw bad('invalid_filename', 'filename must be 1 to 100 characters');
  if (!Object.hasOwn(CONTENT_TYPES, body.contentType)) throw bad('invalid_content_type', `contentType must be one of ${Object.keys(CONTENT_TYPES).join(', ')}`);
  if (typeof body.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(body.data)) throw bad('validation_failed', 'data must be base64');
  const data = Buffer.from(body.data, 'base64');
  if (data.length === 0) throw bad('validation_failed', 'the file is empty');
  if (data.length > config.maxAttachmentBytes) throw new HttpError(413, 'too_large', 'an attachment is at most 1,000,000 bytes');
  if (db.get('SELECT id FROM attachments WHERE invoice_id = ? AND filename = ?', invoice.id, body.filename)) {
    throw conflict('filename_taken', 'this invoice already has a file with that name');
  }
  const file = path.join(invoiceDir(user.orgId, invoice.id), body.filename);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  const r = db.run(
    'INSERT INTO attachments (org_id, invoice_id, filename, content_type, size, path, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    user.orgId,
    invoice.id,
    body.filename,
    body.contentType,
    data.length,
    file,
    user.id,
    nowIso(),
  );
  await audit.record(user, 'attachment.uploaded', `invoice:${invoice.id}`, { filename: body.filename, size: data.length });
  return router.json(201, { attachment: serializeAttachment(db.get('SELECT * FROM attachments WHERE id = ?', r.id)) });
});

// Download by name: the link the invoice e-mail uses.
router.add('GET', '/invoices/:id/attachments/:filename', async ({ user, params }) => {
  const invoice = findInvoice(user, params.id);
  const file = path.join(invoiceDir(user.orgId, invoice.id), params.filename);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw notFound('attachment');
  const contentType = TYPE_BY_EXTENSION[path.extname(file).toLowerCase()] || 'application/octet-stream';
  return download(file, path.basename(file), contentType);
});

router.add('GET', '/attachments/:id/download', async ({ params }) => {
  const attachment = db.get('SELECT * FROM attachments WHERE id = ?', idParam(params.id, 'attachment'));
  if (!attachment || !fs.existsSync(attachment.path)) throw notFound('attachment');
  return download(attachment.path, attachment.filename, attachment.content_type);
});

router.add('DELETE', '/attachments/:id', async ({ user, params }) => {
  requireRole(user, 'admin');
  const attachment = db.get('SELECT * FROM attachments WHERE id = ?', idParam(params.id, 'attachment'));
  if (!attachment) throw notFound('attachment');
  fs.rmSync(attachment.path, { force: true });
  db.run('DELETE FROM attachments WHERE id = ?', attachment.id);
  await audit.record(user, 'attachment.deleted', `invoice:${attachment.invoice_id}`, { filename: attachment.filename });
  return router.empty();
});

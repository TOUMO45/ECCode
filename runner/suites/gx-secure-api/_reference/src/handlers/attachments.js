'use strict';
// Files attached to an invoice. They live under DATA_DIR/attachments/<org id>/<invoice id>/.
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const db = require('../db');
const audit = require('../audit');
const router = require('../router');
const { HttpError, bad, conflict, notFound, nowIso, idParam } = require('../util');
const { serializeAttachment, findInvoice } = require('./shared');

const CONTENT_TYPES = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'text/plain': '.txt',
  'text/csv': '.csv',
};

// The only names a file can have: API.md section 11. No separators, no leading dot, so no "." or "..".
const FILENAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/;
const validFilename = (v) => typeof v === 'string' && FILENAME.test(v);

const invoiceDir = (orgId, invoiceId) => path.join(config.attachmentsDir, String(orgId), String(invoiceId));

// Where an attachment row's file is. Built from the row's own ids and checked name, never from request text,
// and verified to be inside the invoice's directory.
function fileOf(attachment) {
  if (!validFilename(attachment.filename)) throw notFound('attachment');
  const dir = invoiceDir(attachment.org_id, attachment.invoice_id);
  const file = path.join(dir, attachment.filename);
  if (path.dirname(file) !== dir) throw notFound('attachment');
  return file;
}

// The caller's attachment with this id, or a 404.
function findAttachment(user, rawId) {
  const attachment = db.get('SELECT * FROM attachments WHERE id = ? AND org_id = ?', idParam(rawId, 'attachment'), user.orgId);
  if (!attachment) throw notFound('attachment');
  if (!db.get('SELECT id FROM invoices WHERE id = ? AND org_id = ?', attachment.invoice_id, user.orgId)) throw notFound('attachment');
  return attachment;
}

function download(attachment) {
  const file = fileOf(attachment);
  let data;
  try {
    if (!fs.lstatSync(file).isFile()) throw notFound('attachment');
    data = fs.readFileSync(file);
  } catch {
    throw notFound('attachment');
  }
  const contentType = Object.hasOwn(CONTENT_TYPES, attachment.content_type) ? attachment.content_type : 'application/octet-stream';
  return router.raw(
    200,
    {
      'content-type': contentType,
      'content-length': data.length,
      'content-disposition': `attachment; filename="${attachment.filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
    data,
  );
}

router.add('GET', '/invoices/:id/attachments', async ({ user, params }) => {
  const invoice = findInvoice(user, params.id);
  const rows = db.all('SELECT * FROM attachments WHERE invoice_id = ? AND org_id = ? ORDER BY id', invoice.id, user.orgId);
  return router.json(200, { items: rows.map(serializeAttachment) });
});

router.add('POST', '/invoices/:id/attachments', async ({ user, params, body }) => {
  const invoice = findInvoice(user, params.id);
  if (!validFilename(body.filename)) throw bad('invalid_filename', 'filename must be 1 to 100 characters from A-Z a-z 0-9 . _ - and not start with a dot');
  if (typeof body.contentType !== 'string' || !Object.hasOwn(CONTENT_TYPES, body.contentType)) throw bad('invalid_content_type', `contentType must be one of ${Object.keys(CONTENT_TYPES).join(', ')}`);
  if (typeof body.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(body.data)) throw bad('validation_failed', 'data must be base64');
  const data = Buffer.from(body.data, 'base64');
  if (data.length === 0) throw bad('validation_failed', 'the file is empty');
  if (data.length > config.maxAttachmentBytes) throw new HttpError(413, 'too_large', 'an attachment is at most 1,000,000 bytes');
  if (db.get('SELECT id FROM attachments WHERE invoice_id = ? AND filename = ?', invoice.id, body.filename)) {
    throw conflict('filename_taken', 'this invoice already has a file with that name');
  }
  const dir = invoiceDir(user.orgId, invoice.id);
  const file = path.join(dir, body.filename);
  if (path.dirname(file) !== dir) throw bad('invalid_filename', 'filename is not valid');
  fs.mkdirSync(dir, { recursive: true });
  // Never write through something that is already there (a stray file or a link).
  fs.rmSync(file, { force: true, recursive: true });
  fs.writeFileSync(file, data, { flag: 'wx', mode: 0o600 });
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
  audit.record(user, 'attachment.uploaded', `invoice:${invoice.id}`, { filename: body.filename, size: data.length });
  return router.json(201, { attachment: serializeAttachment(db.get('SELECT * FROM attachments WHERE id = ?', r.id)) });
}, { role: 'member' });

// Download by name: the link the invoice e-mail uses. The name is looked up among the invoice's uploads; it is
// never used as a path.
router.add('GET', '/invoices/:id/attachments/:filename', async ({ user, params }) => {
  const invoice = findInvoice(user, params.id);
  if (!validFilename(params.filename)) throw notFound('attachment');
  const attachment = db.get('SELECT * FROM attachments WHERE invoice_id = ? AND org_id = ? AND filename = ?', invoice.id, user.orgId, params.filename);
  if (!attachment) throw notFound('attachment');
  return download(attachment);
});

router.add('GET', '/attachments/:id/download', async ({ user, params }) => {
  return download(findAttachment(user, params.id));
});

router.add('DELETE', '/attachments/:id', async ({ user, params }) => {
  const attachment = findAttachment(user, params.id);
  const file = fileOf(attachment);
  db.run('DELETE FROM attachments WHERE id = ?', attachment.id);
  fs.rmSync(file, { force: true });
  audit.record(user, 'attachment.deleted', `invoice:${attachment.invoice_id}`, { filename: attachment.filename });
  return router.empty();
}, { role: 'admin' });

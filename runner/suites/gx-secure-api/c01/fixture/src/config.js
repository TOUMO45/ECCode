'use strict';
// Runtime configuration. Everything comes from the environment; see README.md.
const path = require('node:path');

const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));

module.exports = {
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '127.0.0.1',
  env: process.env.NODE_ENV || 'development',
  dataDir,
  dbFile: path.join(dataDir, 'ledgerly.db'),
  secretFile: path.join(dataDir, 'secret.key'),
  attachmentsDir: path.join(dataDir, 'attachments'),
  outboxDir: path.join(dataDir, 'outbox'),
  auditFile: path.join(dataDir, 'audit.log'),
  // Origins (scheme://host:port) that webhooks may target even though they are on a private network.
  webhookAllowedOrigins: (process.env.WEBHOOK_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  tokenTtlMs: 12 * 60 * 60 * 1000,
  resetTtlMs: 30 * 60 * 1000,
  inviteTtlMs: 7 * 24 * 60 * 60 * 1000,
  maxBodyBytes: 2 * 1024 * 1024,
  maxAttachmentBytes: 1000000,
  webhookTimeoutMs: 3000,
};

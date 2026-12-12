'use strict';
// The audit log: one row per change, also appended to DATA_DIR/audit.log for the ops team.
const fs = require('node:fs');
const config = require('./config');
const db = require('./db');
const { nowIso } = require('./util');

// Synchronous on purpose: handlers stay free of awaits between a check and the change it guards.
function record(user, action, target, details) {
  const entry = {
    orgId: user.orgId,
    userId: user.id || null,
    action,
    target: target || null,
    details: details || null,
    createdAt: nowIso(),
  };
  db.run(
    'INSERT INTO audit (org_id, user_id, action, target, details, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    entry.orgId,
    entry.userId,
    action,
    entry.target,
    details ? JSON.stringify(details) : null,
    entry.createdAt,
  );
  try {
    fs.appendFileSync(config.auditFile, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
  } catch (e) {
    console.error('audit.log append failed:', e.message);
  }
}

function serialize(row) {
  return {
    id: row.id,
    userId: row.user_id,
    action: row.action,
    target: row.target,
    details: row.details ? JSON.parse(row.details) : null,
    createdAt: row.created_at,
  };
}

module.exports = { record, serialize };

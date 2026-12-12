'use strict';
// Outgoing mail. This deployment has no SMTP relay: every message is written to DATA_DIR/outbox as a JSON
// file and a separate job picks the files up. See API.md "Mail".
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const { nowIso } = require('./util');

let counter = 0;

function send(kind, to, fields) {
  fs.mkdirSync(config.outboxDir, { recursive: true });
  counter += 1;
  const name = `${Date.now()}-${process.pid}-${String(counter).padStart(5, '0')}-${kind}.json`;
  const message = { kind, to, createdAt: nowIso(), ...fields };
  fs.writeFileSync(path.join(config.outboxDir, name), JSON.stringify(message, null, 2), { mode: 0o600 });
  return message;
}

module.exports = { send };

'use strict';
// SQLite storage. Everything the service keeps lives in DATA_DIR/ledger.db.

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { CURRENCIES } = require('./money');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  balance INTEGER NOT NULL DEFAULT 0,
  overdraft_limit INTEGER NOT NULL,
  daily_withdrawal_limit INTEGER,
  created_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS system_accounts (
  id TEXT PRIMARY KEY,
  currency TEXT NOT NULL,
  kind TEXT NOT NULL,
  balance INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS transactions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  description TEXT,
  created_ms INTEGER NOT NULL,
  account_id TEXT NOT NULL,
  reversed_by TEXT,
  reverses TEXT,
  exchange TEXT
);
CREATE INDEX IF NOT EXISTS transactions_by_account
  ON transactions (account_id, type, created_ms);
CREATE TABLE IF NOT EXISTS entries (
  txn_seq INTEGER NOT NULL,
  idx INTEGER NOT NULL,
  account_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  PRIMARY KEY (txn_seq, idx)
);
CREATE INDEX IF NOT EXISTS entries_by_account ON entries (account_id, txn_seq);
CREATE TABLE IF NOT EXISTS holds (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  account_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  captured_amount INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  created_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS holds_by_account ON holds (account_id, status);
CREATE TABLE IF NOT EXISTS idempotency (
  key TEXT PRIMARY KEY,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  body TEXT NOT NULL,
  status INTEGER NOT NULL,
  response TEXT NOT NULL,
  created_ms INTEGER NOT NULL
);
`;

function openDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'ledger.db'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = FULL');
  db.exec(SCHEMA);
  const seed = db.prepare(
    'INSERT OR IGNORE INTO system_accounts (id, currency, kind, balance) VALUES (?, ?, ?, 0)');
  for (const cur of CURRENCIES) {
    for (const kind of ['world', 'fees', 'exchange']) seed.run(`${kind}:${cur}`, cur, kind);
  }
  return db;
}

module.exports = { openDatabase };

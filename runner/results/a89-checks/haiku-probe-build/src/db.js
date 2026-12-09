'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { CURRENCIES } = require('./money');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  overdraft_limit INTEGER NOT NULL,
  daily_limit INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS balances (
  account_id TEXT PRIMARY KEY,
  balance INTEGER NOT NULL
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
  created_at TEXT NOT NULL,
  reversed_by TEXT,
  reverses TEXT,
  exchange TEXT
);
CREATE TABLE IF NOT EXISTS entries (
  tx_seq INTEGER NOT NULL,
  idx INTEGER NOT NULL,
  account_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  PRIMARY KEY (tx_seq, idx)
);
CREATE INDEX IF NOT EXISTS entries_by_account ON entries (account_id, tx_seq);
CREATE TABLE IF NOT EXISTS holds (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  captured_amount INTEGER NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  expires_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS holds_by_account ON holds (account_id);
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

function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'ledger.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = FULL;');
  db.exec(SCHEMA);
  const seed = db.prepare('INSERT OR IGNORE INTO balances (account_id, balance) VALUES (?, 0)');
  for (const currency of CURRENCIES) {
    for (const kind of ['world', 'fees', 'exchange']) seed.run(`${kind}:${currency}`);
  }
  return db;
}

module.exports = { openDb };

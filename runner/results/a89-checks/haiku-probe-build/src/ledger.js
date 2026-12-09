'use strict';

const crypto = require('node:crypto');
const money = require('./money');
const E = require('./errors');

const DAY_MS = 86400000;
const MAX_SEQ = Number.MAX_SAFE_INTEGER;
const HOLD_MAX_SECONDS = 604800;
const DEFAULT_HOLD_SECONDS = 3600;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const iso = (ms) => new Date(ms).toISOString();
const newId = (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;

// ---- request validation (all 400 VALIDATION_ERROR) ----

function reqAmount(v) {
  if (!Number.isInteger(v) || v < 1 || v > money.MAX_AMOUNT) {
    throw E.validation('amount must be an integer from 1 to 1000000000000');
  }
  return v;
}

function optDescription(v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || v.length > 200) {
    throw E.validation('description must be a string of at most 200 characters');
  }
  return v;
}

function reqId(v, name) {
  if (typeof v !== 'string' || v.length === 0) throw E.validation(`${name} must be an account id string`);
  return v;
}

function optExchange(v) {
  if (v === undefined) return false;
  if (typeof v !== 'boolean') throw E.validation('exchange must be a boolean');
  return v;
}

function reqName(v) {
  if (typeof v !== 'string') throw E.validation('name must be a string');
  const t = v.trim();
  const len = [...t].length;
  if (len < 1 || len > 100) throw E.validation('name must be 1 to 100 characters after trimming');
  return t;
}

function intIn(v, min, max, what) {
  if (!Number.isInteger(v) || v < min || v > max) {
    throw E.validation(`${what} must be an integer from ${min} to ${max}`);
  }
  return v;
}

// Accepts ISO 8601 dates and times; a missing zone means UTC. Returns epoch ms or null.
function parseTime(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)(Z|[+-]\d{2}:\d{2})?)?$/i.exec(s);
  if (!m) return null;
  const ms = Date.parse(`${m[1]}T${m[2] || '00:00'}${m[3] || 'Z'}`);
  return Number.isNaN(ms) ? null : ms;
}

function parseLimit(raw) {
  if (raw === null) return 20;
  if (!/^\d+$/.test(raw)) throw E.validation('limit must be an integer from 1 to 100');
  const n = Number(raw);
  if (n < 1 || n > 100) throw E.validation('limit must be an integer from 1 to 100');
  return n;
}

function encodeCursor(seq) {
  return Buffer.from(`seq:${seq}`).toString('base64url');
}

function decodeCursor(raw) {
  if (raw === null) return MAX_SEQ;
  if (!/^[A-Za-z0-9_-]+$/.test(raw)) throw E.validation('malformed cursor');
  const m = /^seq:(\d+)$/.exec(Buffer.from(raw, 'base64url').toString('utf8'));
  if (!m) throw E.validation('malformed cursor');
  return Number(m[1]);
}

function holdStatus(row, now) {
  if (row.status === 'active' && now >= row.expires_ms) return 'expired';
  return row.status;
}

const CUSTOMER_TX_TYPES = ['deposit', 'withdrawal', 'transfer'];

class Ledger {
  constructor(db, clock) {
    this.db = db;
    this.clock = clock;
    this.stmts = new Map();
  }

  s(sql) {
    let stmt = this.stmts.get(sql);
    if (!stmt) {
      stmt = this.db.prepare(sql);
      this.stmts.set(sql, stmt);
    }
    return stmt;
  }

  nowMs() {
    return this.clock.nowMs();
  }

  // ---- lookups ----

  accountRow(id) {
    return this.s('SELECT * FROM accounts WHERE id = ?').get(id) ?? null;
  }

  requireAccount(id) {
    const row = this.accountRow(id);
    if (!row) throw E.notFound('no such account');
    return row;
  }

  balance(id) {
    const row = this.s('SELECT balance FROM balances WHERE account_id = ?').get(id);
    return row ? row.balance : 0;
  }

  heldAmount(id, now) {
    return this.s(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM holds WHERE account_id = ? AND status = 'active' AND expires_ms > ?",
    ).get(id, now).total;
  }

  // The funds rule: amount <= available + overdraftLimit.
  canSpend(acc, amount, now) {
    const available = this.balance(acc.id) - this.heldAmount(acc.id, now);
    return amount <= available + acc.overdraft_limit;
  }

  holdRow(id) {
    return this.s('SELECT * FROM holds WHERE id = ?').get(id) ?? null;
  }

  requireHold(id) {
    const row = this.holdRow(id);
    if (!row) throw E.notFound('no such hold');
    return row;
  }

  txRow(id) {
    return this.s('SELECT * FROM transactions WHERE id = ?').get(id) ?? null;
  }

  requireTx(id) {
    const row = this.txRow(id);
    if (!row) throw E.notFound('no such transaction');
    return row;
  }

  // ---- views ----

  accountView(row, now = this.nowMs()) {
    const balance = this.balance(row.id);
    const held = this.heldAmount(row.id, now);
    return {
      id: row.id,
      name: row.name,
      currency: row.currency,
      status: row.status,
      balance,
      held,
      available: balance - held,
      overdraftLimit: row.overdraft_limit,
      dailyWithdrawalLimit: row.daily_limit,
      createdAt: row.created_at,
    };
  }

  holdView(row, now = this.nowMs()) {
    return {
      id: row.id,
      accountId: row.account_id,
      amount: row.amount,
      currency: row.currency,
      status: holdStatus(row, now),
      capturedAmount: row.captured_amount,
      description: row.description,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  }

  txView(row) {
    const entries = this.s('SELECT account_id, amount FROM entries WHERE tx_seq = ? ORDER BY idx')
      .all(row.seq)
      .map((e) => ({ accountId: e.account_id, amount: e.amount }));
    return {
      id: row.id,
      type: row.type,
      status: row.status,
      amount: row.amount,
      currency: row.currency,
      description: row.description,
      createdAt: row.created_at,
      entries,
      reversedBy: row.reversed_by,
      reverses: row.reverses,
      exchange: row.exchange ? JSON.parse(row.exchange) : null,
    };
  }

  // Writes a transaction and its entries, updating balances. Returns the public view.
  post({ type, amount, currency, description = null, entries, exchange = null, reverses = null }) {
    const now = this.nowMs();
    const id = newId('txn');
    const info = this.s(
      `INSERT INTO transactions (id, type, status, amount, currency, description, created_ms, created_at, reversed_by, reverses, exchange)
       VALUES (?, ?, 'posted', ?, ?, ?, ?, ?, NULL, ?, ?)`,
    ).run(id, type, amount, currency, description, now, iso(now), reverses, exchange ? JSON.stringify(exchange) : null);
    const seq = Number(info.lastInsertRowid);
    for (const e of entries) {
      this.s('UPDATE balances SET balance = balance + ? WHERE account_id = ?').run(e.amount, e.accountId);
    }
    const insertEntry = this.s(
      'INSERT INTO entries (tx_seq, idx, account_id, amount, balance_after) VALUES (?, ?, ?, ?, ?)',
    );
    entries.forEach((e, idx) => {
      insertEntry.run(seq, idx, e.accountId, e.amount, this.balance(e.accountId));
    });
    return this.txView(this.txRow(id));
  }

  // ---- accounts ----

  createAccount(body) {
    const name = reqName(body.name);
    if (typeof body.currency !== 'string' || !money.isCurrency(body.currency)) {
      throw E.validation('currency must be one of USD, EUR, GBP, JPY');
    }
    const overdraft = body.overdraftLimit === undefined ? 0 : intIn(body.overdraftLimit, 0, money.MAX_AMOUNT, 'overdraftLimit');
    const daily = body.dailyWithdrawalLimit === undefined || body.dailyWithdrawalLimit === null
      ? null
      : intIn(body.dailyWithdrawalLimit, 1, money.MAX_AMOUNT, 'dailyWithdrawalLimit');

    const now = this.nowMs();
    const id = newId('acc');
    this.s(
      `INSERT INTO accounts (id, name, currency, status, overdraft_limit, daily_limit, created_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?)`,
    ).run(id, name, body.currency, overdraft, daily, iso(now));
    this.s('INSERT INTO balances (account_id, balance) VALUES (?, 0)').run(id);
    return { status: 201, body: this.accountView(this.requireAccount(id), now) };
  }

  listAccounts() {
    const items = this.s('SELECT * FROM accounts ORDER BY rowid').all().map((r) => this.accountView(r));
    return { status: 200, body: { items } };
  }

  getAccount(id) {
    return { status: 200, body: this.accountView(this.requireAccount(id)) };
  }

  patchAccount(id, body) {
    const changes = {};
    if (has(body, 'name')) changes.name = reqName(body.name);
    if (has(body, 'overdraftLimit')) changes.overdraft = intIn(body.overdraftLimit, 0, money.MAX_AMOUNT, 'overdraftLimit');
    if (has(body, 'dailyWithdrawalLimit')) {
      changes.daily = body.dailyWithdrawalLimit === null
        ? null
        : intIn(body.dailyWithdrawalLimit, 1, money.MAX_AMOUNT, 'dailyWithdrawalLimit');
    }
    const acc = this.requireAccount(id);
    if (acc.status === 'closed') throw E.invalidState('account is closed');
    const next = {
      name: changes.name ?? acc.name,
      overdraft: changes.overdraft ?? acc.overdraft_limit,
      daily: has(changes, 'daily') ? changes.daily : acc.daily_limit,
    };
    this.s('UPDATE accounts SET name = ?, overdraft_limit = ?, daily_limit = ? WHERE id = ?')
      .run(next.name, next.overdraft, next.daily, id);
    return { status: 200, body: this.accountView(this.requireAccount(id)) };
  }

  closeAccount(id) {
    const acc = this.requireAccount(id);
    if (acc.status === 'closed') throw E.invalidState('account is already closed');
    const now = this.nowMs();
    if (this.balance(id) !== 0) throw E.invalidState('account balance must be 0 to close');
    if (this.heldAmount(id, now) !== 0) throw E.invalidState('account has active holds');
    this.s("UPDATE accounts SET status = 'closed' WHERE id = ?").run(id);
    return { status: 200, body: this.accountView(this.requireAccount(id), now) };
  }

  setFrozen(id, freeze) {
    const acc = this.requireAccount(id);
    if (acc.status === 'closed') throw E.invalidState('account is closed');
    if (freeze && acc.status === 'frozen') throw E.invalidState('account is already frozen');
    if (!freeze && acc.status !== 'frozen') throw E.invalidState('account is not frozen');
    this.s('UPDATE accounts SET status = ? WHERE id = ?').run(freeze ? 'frozen' : 'active', id);
    return { status: 200, body: this.accountView(this.requireAccount(id)) };
  }

  // ---- money movement ----

  deposit(id, body) {
    const amount = reqAmount(body.amount);
    const description = optDescription(body.description);
    const acc = this.requireAccount(id);
    if (acc.status === 'closed') throw E.invalidState('account is closed');
    const tx = this.post({
      type: 'deposit',
      amount,
      currency: acc.currency,
      description,
      entries: [
        { accountId: `world:${acc.currency}`, amount: -amount },
        { accountId: id, amount },
      ],
    });
    return { status: 201, body: tx };
  }

  withdrawnToday(id, now) {
    const dayStart = Math.floor(now / DAY_MS) * DAY_MS;
    return this.s(
      `SELECT COALESCE(SUM(t.amount), 0) AS total FROM transactions t
       WHERE t.type = 'withdrawal' AND t.status = 'posted' AND t.created_ms >= ? AND t.created_ms < ?
         AND t.seq IN (SELECT tx_seq FROM entries WHERE account_id = ?)`,
    ).get(dayStart, dayStart + DAY_MS, id).total;
  }

  withdraw(id, body) {
    const amount = reqAmount(body.amount);
    const description = optDescription(body.description);
    const acc = this.requireAccount(id);
    if (acc.status === 'closed') throw E.invalidState('account is closed');
    if (acc.status === 'frozen') throw E.frozen('account is frozen');
    const now = this.nowMs();
    if (acc.daily_limit !== null && this.withdrawnToday(id, now) + amount > acc.daily_limit) {
      throw E.limitExceeded('daily withdrawal limit exceeded');
    }
    if (!this.canSpend(acc, amount, now)) throw E.insufficientFunds('insufficient funds');
    const tx = this.post({
      type: 'withdrawal',
      amount,
      currency: acc.currency,
      description,
      entries: [
        { accountId: id, amount: -amount },
        { accountId: `world:${acc.currency}`, amount },
      ],
    });
    return { status: 201, body: tx };
  }

  transfer(body) {
    const from = reqId(body.from, 'from');
    const to = reqId(body.to, 'to');
    const amount = reqAmount(body.amount);
    const description = optDescription(body.description);
    const exchange = optExchange(body.exchange);
    if (from === to) throw E.validation('from and to must be different accounts');

    const src = this.requireAccount(from);
    const dst = this.requireAccount(to);
    if (src.status === 'closed' || dst.status === 'closed') throw E.invalidState('account is closed');
    if (src.status === 'frozen') throw E.frozen('account is frozen');

    const now = this.nowMs();
    if (src.currency === dst.currency) {
      if (!this.canSpend(src, amount, now)) throw E.insufficientFunds('insufficient funds');
      return {
        status: 201,
        body: this.post({
          type: 'transfer',
          amount,
          currency: src.currency,
          description,
          entries: [{ accountId: from, amount: -amount }, { accountId: to, amount }],
        }),
      };
    }

    if (!exchange) throw E.currencyMismatch('accounts have different currencies; set exchange to true');
    const fee = money.feeFor(amount);
    const converted = money.convert(amount, src.currency, dst.currency);
    if (!this.canSpend(src, amount + fee, now)) throw E.insufficientFunds('insufficient funds');
    return {
      status: 201,
      body: this.post({
        type: 'transfer',
        amount,
        currency: src.currency,
        description,
        entries: [
          { accountId: from, amount: -(amount + fee) },
          { accountId: `fees:${src.currency}`, amount: fee },
          { accountId: `exchange:${src.currency}`, amount },
          { accountId: `exchange:${dst.currency}`, amount: -converted },
          { accountId: to, amount: converted },
        ],
        exchange: {
          rate: money.RATES[src.currency][dst.currency],
          convertedAmount: converted,
          fee,
          toCurrency: dst.currency,
        },
      }),
    };
  }

  // ---- holds ----

  createHold(id, body) {
    const amount = reqAmount(body.amount);
    const seconds = body.expiresInSeconds === undefined
      ? DEFAULT_HOLD_SECONDS
      : intIn(body.expiresInSeconds, 1, HOLD_MAX_SECONDS, 'expiresInSeconds');
    const description = optDescription(body.description);
    const acc = this.requireAccount(id);
    if (acc.status === 'closed') throw E.invalidState('account is closed');
    if (acc.status === 'frozen') throw E.frozen('account is frozen');
    const now = this.nowMs();
    if (!this.canSpend(acc, amount, now)) throw E.insufficientFunds('insufficient funds');

    const holdId = newId('hold');
    const expiresMs = now + seconds * 1000;
    this.s(
      `INSERT INTO holds (id, account_id, amount, currency, status, captured_amount, description, created_at, expires_at, expires_ms)
       VALUES (?, ?, ?, ?, 'active', 0, ?, ?, ?, ?)`,
    ).run(holdId, id, amount, acc.currency, description, iso(now), iso(expiresMs), expiresMs);
    return { status: 201, body: this.holdView(this.holdRow(holdId), now) };
  }

  listHolds(id) {
    this.requireAccount(id);
    const now = this.nowMs();
    const items = this.s('SELECT * FROM holds WHERE account_id = ? ORDER BY rowid DESC')
      .all(id)
      .map((r) => this.holdView(r, now));
    return { status: 200, body: { items } };
  }

  getHold(id) {
    return { status: 200, body: this.holdView(this.requireHold(id)) };
  }

  captureHold(holdId, body) {
    const to = reqId(body.to, 'to');
    const requested = body.amount === undefined ? null : reqAmount(body.amount);
    const hold = this.requireHold(holdId);
    if (requested !== null && requested > hold.amount) throw E.validation('amount may not exceed the hold amount');
    const dst = this.requireAccount(to);
    const now = this.nowMs();
    if (holdStatus(hold, now) !== 'active') throw E.invalidState('hold is not active');
    if (dst.status === 'closed') throw E.invalidState('account is closed');
    if (dst.currency !== hold.currency) throw E.currencyMismatch('captures cannot exchange currencies');

    const amount = requested ?? hold.amount;
    const tx = this.post({
      type: 'capture',
      amount,
      currency: hold.currency,
      description: null,
      entries: [
        { accountId: hold.account_id, amount: -amount },
        { accountId: to, amount },
      ],
    });
    this.s("UPDATE holds SET status = 'captured', captured_amount = ? WHERE id = ?").run(amount, holdId);
    return { status: 201, body: tx };
  }

  voidHold(holdId) {
    const hold = this.requireHold(holdId);
    if (holdStatus(hold, this.nowMs()) !== 'active') throw E.invalidState('hold is not active');
    this.s("UPDATE holds SET status = 'voided' WHERE id = ?").run(holdId);
    return { status: 200, body: this.holdView(this.requireHold(holdId)) };
  }

  // ---- reversals ----

  reverse(txId) {
    const orig = this.requireTx(txId);
    if (!CUSTOMER_TX_TYPES.includes(orig.type)) throw E.invalidState(`a ${orig.type} cannot be reversed`);
    if (orig.status === 'reversed') throw E.invalidState('transaction is already reversed');
    const entries = this.s('SELECT account_id, amount FROM entries WHERE tx_seq = ? ORDER BY idx').all(orig.seq);

    const now = this.nowMs();
    const takes = new Map(); // customer account -> total money the reversal takes from it
    for (const e of entries) {
      const acc = this.accountRow(e.account_id);
      if (acc) {
        if (acc.status === 'closed') throw E.invalidState('a customer account in this transaction is closed');
        // The reversal flips the entry, so it takes money from accounts the original credited.
        if (e.amount > 0) takes.set(acc.id, { acc, total: (takes.get(acc.id)?.total ?? 0) + e.amount });
      }
    }
    for (const { acc, total } of takes.values()) {
      if (!this.canSpend(acc, total, now)) throw E.insufficientFunds('insufficient funds to reverse');
    }

    const reversal = this.post({
      type: 'reversal',
      amount: orig.amount,
      currency: orig.currency,
      description: null,
      entries: entries.map((e) => ({ accountId: e.account_id, amount: -e.amount })),
      reverses: orig.id,
    });
    this.s("UPDATE transactions SET status = 'reversed', reversed_by = ? WHERE seq = ?").run(reversal.id, orig.seq);
    return { status: 201, body: reversal };
  }

  // ---- reads ----

  getTx(id) {
    return { status: 200, body: this.txView(this.requireTx(id)) };
  }

  history(id, query) {
    const limit = parseLimit(query.get('limit'));
    const cursor = decodeCursor(query.get('cursor'));
    this.requireAccount(id);
    const rows = this.s(
      `SELECT t.seq AS seq, SUM(e.amount) AS account_amount, MAX(e.balance_after) AS balance_after
       FROM entries e JOIN transactions t ON t.seq = e.tx_seq
       WHERE e.account_id = ? AND t.seq < ?
       GROUP BY t.seq ORDER BY t.seq DESC LIMIT ?`,
    ).all(id, cursor, limit + 1);
    const page = rows.slice(0, limit);
    const items = page.map((r) => ({
      ...this.txView(this.s('SELECT * FROM transactions WHERE seq = ?').get(r.seq)),
      accountAmount: r.account_amount,
      balanceAfter: r.balance_after,
    }));
    const nextCursor = rows.length > limit ? encodeCursor(page[page.length - 1].seq) : null;
    return { status: 200, body: { items, nextCursor } };
  }

  statement(id, query) {
    const fromRaw = query.get('from');
    const toRaw = query.get('to');
    const from = parseTime(fromRaw);
    const to = parseTime(toRaw);
    if (from === null) throw E.validation('from must be an ISO 8601 time');
    if (to === null) throw E.validation('to must be an ISO 8601 time');
    if (from >= to) throw E.validation('from must be before to');
    this.requireAccount(id);

    const before = this.s(
      `SELECT e.balance_after AS balance FROM entries e JOIN transactions t ON t.seq = e.tx_seq
       WHERE e.account_id = ? AND t.created_ms < ? ORDER BY t.seq DESC LIMIT 1`,
    ).get(id, from);
    const openingBalance = before ? before.balance : 0;

    const rows = this.s(
      `SELECT SUM(e.amount) AS amount FROM entries e JOIN transactions t ON t.seq = e.tx_seq
       WHERE e.account_id = ? AND t.created_ms >= ? AND t.created_ms < ?
       GROUP BY t.seq`,
    ).all(id, from, to);
    let credits = 0;
    let debits = 0;
    for (const r of rows) {
      if (r.amount > 0) credits += r.amount;
      else debits -= r.amount;
    }
    return {
      status: 200,
      body: {
        accountId: id,
        from: iso(from),
        to: iso(to),
        openingBalance,
        closingBalance: openingBalance + credits - debits,
        credits,
        debits,
        count: rows.length,
      },
    };
  }

  systemBalances() {
    const out = {};
    for (const currency of Object.keys(money.DECIMALS)) {
      out[currency] = {
        world: this.balance(`world:${currency}`),
        fees: this.balance(`fees:${currency}`),
        exchange: this.balance(`exchange:${currency}`),
      };
    }
    return { status: 200, body: out };
  }

  // ---- idempotency store ----

  idemRow(key) {
    return this.s('SELECT * FROM idempotency WHERE key = ?').get(key) ?? null;
  }

  deleteIdem(key) {
    this.s('DELETE FROM idempotency WHERE key = ?').run(key);
  }

  storeIdem(key, { method, path, body, status, text, createdMs }) {
    this.s(
      'INSERT OR REPLACE INTO idempotency (key, method, path, body, status, response, created_ms) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(key, method, path, body, status, text, createdMs);
  }
}

module.exports = { Ledger, DAY_MS, isObj, parseTime };

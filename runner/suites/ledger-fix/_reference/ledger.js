'use strict';
// The ledger's features (2-7, 9-16) as synchronous handlers over one SQLite database.
// Each handler checks its rules in the brief's error order:
// 400 > 404 > 409 INVALID_STATE > 423 > 422 CURRENCY_MISMATCH > 422 LIMIT_EXCEEDED > 422 INSUFFICIENT_FUNDS.

const crypto = require('node:crypto');
const { CURRENCIES, convert, exchangeFee } = require('./money');

const MAX_AMOUNT = 1e12;
const DAY_MS = 24 * 60 * 60 * 1000;
const NO_CURSOR = Number.MAX_SAFE_INTEGER;
const REVERSIBLE = ['deposit', 'withdrawal', 'transfer'];
const TYPES = ['deposit', 'withdrawal', 'transfer', 'capture', 'reversal'];
const MAX_BATCH = 50;

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
    this.index = undefined; // set for a failed item of a batch
  }
}
const invalid = (m) => new ApiError(400, 'VALIDATION_ERROR', m);
const notFound = (m) => new ApiError(404, 'NOT_FOUND', m);
const invalidState = (m) => new ApiError(409, 'INVALID_STATE', m);

const iso = (ms) => new Date(ms).toISOString();
const newId = (prefix) => prefix + crypto.randomBytes(12).toString('hex');
const charCount = (s) => [...s].length;
const isSystem = (accountId) => accountId.includes(':');
const isIntIn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const ok = (data) => ({ status: 200, data });
const created = (data) => ({ status: 201, data });

// ---- field validation (400 VALIDATION_ERROR) ----

function requireAmount(v, field = 'amount') {
  if (!isIntIn(v, 1, MAX_AMOUNT)) throw invalid(`${field} must be an integer from 1 to 1000000000000`);
  return v;
}

function optionalDescription(v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || charCount(v) > 200) {
    throw invalid('description must be a string of at most 200 characters, or null');
  }
  return v;
}

function validName(v) {
  if (typeof v !== 'string') throw invalid('name must be a string');
  const name = v.trim();
  const n = charCount(name);
  if (n < 1 || n > 100) throw invalid('name must be 1 to 100 characters long after trimming');
  return name;
}

function validCurrency(v) {
  if (!CURRENCIES.includes(v)) throw invalid(`currency must be one of ${CURRENCIES.join(', ')}`);
  return v;
}

function validOverdraft(v) {
  if (!isIntIn(v, 0, MAX_AMOUNT)) throw invalid('overdraftLimit must be an integer from 0 to 1000000000000');
  return v;
}

function validDailyLimit(v) {
  if (v === null) return null;
  if (!isIntIn(v, 1, MAX_AMOUNT)) {
    throw invalid('dailyWithdrawalLimit must be an integer from 1 to 1000000000000, or null');
  }
  return v;
}

function accountIdField(v, field) {
  if (typeof v !== 'string') throw invalid(`${field} must be an account id`);
  return v;
}

// ?type=deposit,withdrawal -> ',deposit,withdrawal,' (null when absent).
function parseTypes(query) {
  if (!query.has('type')) return null;
  const parts = query.get('type').split(',');
  if (parts.some((t) => !TYPES.includes(t))) throw invalid(`type must be a comma-separated list of ${TYPES.join(', ')}`);
  return `,${parts.join(',')},`;
}

function parseLimit(raw) {
  if (raw === null) return 20;
  if (!/^\d{1,3}$/.test(raw) || Number(raw) < 1 || Number(raw) > 100) {
    throw invalid('limit must be an integer from 1 to 100');
  }
  return Number(raw);
}

// A cursor is base64url("<last seen seq>.<snapshot seq>"). The snapshot is the newest
// transaction when the first page was read, so later pages never show newer ones.
function encodeCursor(seq, snapshot) {
  return Buffer.from(`${seq}.${snapshot}`).toString('base64url');
}

function decodeCursor(raw) {
  const bad = () => invalid('malformed or unknown cursor');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(raw)) throw bad();
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const m = /^([1-9]\d{0,14})\.([1-9]\d{0,14})$/.exec(text);
  if (!m || encodeCursor(m[1], m[2]) !== raw) throw bad();
  const cursor = { seq: Number(m[1]), snapshot: Number(m[2]) };
  if (cursor.snapshot < cursor.seq) throw bad();
  return cursor;
}

// ISO 8601 date or date-time. Without a zone designator it is read as UTC.
const TIME_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})?)?$/;

function parseTime(raw, field) {
  const bad = () => invalid(`${field} must be an ISO 8601 time`);
  const m = raw === null ? null : TIME_RE.exec(raw);
  if (!m) throw bad();
  const [, y, mo, d, h = '00', mi = '00', s = '00', frac = '', zone = 'Z'] = m;
  const [Y, M, D, H, Mi, S] = [y, mo, d, h, mi, s].map(Number);
  const leap = (Y % 4 === 0 && Y % 100 !== 0) || Y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][M - 1];
  if (!days || D < 1 || D > days || H > 23 || Mi > 59 || S > 59) throw bad();
  const date = new Date(0);
  date.setUTCFullYear(Y, M - 1, D);
  date.setUTCHours(H, Mi, S, Number((frac + '000').slice(0, 3)));
  let ms = date.getTime();
  if (zone !== 'Z') {
    const [zh, zm] = zone.slice(1).split(':').map(Number);
    if (zh > 23 || zm > 59) throw bad();
    ms -= (zone[0] === '+' ? 1 : -1) * (zh * 60 + zm) * 60000;
  }
  return ms;
}

function createLedger(db) {
  const q = {
    insertAccount: db.prepare(`INSERT INTO accounts
      (id, name, currency, status, balance, overdraft_limit, daily_withdrawal_limit, created_ms)
      VALUES (?, ?, ?, 'active', 0, ?, ?, ?)`),
    account: db.prepare('SELECT * FROM accounts WHERE id = ?'),
    accounts: db.prepare('SELECT * FROM accounts ORDER BY seq'),
    updateAccount: db.prepare(`UPDATE accounts
      SET name = ?, overdraft_limit = ?, daily_withdrawal_limit = ? WHERE id = ?`),
    setStatus: db.prepare('UPDATE accounts SET status = ? WHERE id = ?'),
    addBalance: db.prepare('UPDATE accounts SET balance = balance + ? WHERE id = ? RETURNING balance'),
    addSystemBalance: db.prepare(
      'UPDATE system_accounts SET balance = balance + ? WHERE id = ? RETURNING balance'),
    systemAccounts: db.prepare('SELECT * FROM system_accounts'),
    held: db.prepare(`SELECT COALESCE(SUM(amount), 0) AS held FROM holds
      WHERE account_id = ? AND status = 'active' AND expires_ms > ?`),
    insertTxn: db.prepare(`INSERT INTO transactions
      (id, type, status, amount, currency, description, created_ms, account_id, reverses, exchange)
      VALUES (?, ?, 'posted', ?, ?, ?, ?, ?, ?, ?)`),
    insertEntry: db.prepare(
      'INSERT INTO entries (txn_seq, idx, account_id, amount, balance_after) VALUES (?, ?, ?, ?, ?)'),
    txn: db.prepare('SELECT * FROM transactions WHERE id = ?'),
    txnBySeq: db.prepare('SELECT * FROM transactions WHERE seq = ?'),
    maxTxnSeq: db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM transactions'),
    entriesOf: db.prepare('SELECT account_id, amount FROM entries WHERE txn_seq = ? ORDER BY idx'),
    onAccount: db.prepare('SELECT 1 AS hit FROM entries WHERE txn_seq = ? AND account_id = ? LIMIT 1'),
    markReversed: db.prepare(`UPDATE transactions SET status = 'reversed', reversed_by = ? WHERE seq = ?`),
    withdrawnInDay: db.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM transactions
      WHERE account_id = ? AND type = 'withdrawal' AND status = 'posted'
        AND created_ms >= ? AND created_ms < ?`),
    historyPage: db.prepare(`SELECT t.*, SUM(e.amount) AS account_amount, MAX(e.balance_after) AS balance_after
      FROM transactions t JOIN entries e ON e.txn_seq = t.seq AND e.account_id = :acc
      WHERE t.seq <= :snapshot
        AND (t.created_ms < :cms OR (t.created_ms = :cms AND t.seq < :cseq))
        AND (:types IS NULL OR instr(:types, ',' || t.type || ',') > 0)
      GROUP BY t.seq ORDER BY t.created_ms DESC, t.seq DESC LIMIT :lim`),
    balanceBefore: db.prepare(`SELECT COALESCE(SUM(e.amount), 0) AS total
      FROM entries e JOIN transactions t ON t.seq = e.txn_seq
      WHERE e.account_id = ? AND t.created_ms < ?`),
    windowAmounts: db.prepare(`SELECT SUM(e.amount) AS amount
      FROM entries e JOIN transactions t ON t.seq = e.txn_seq
      WHERE e.account_id = ? AND t.created_ms >= ? AND t.created_ms < ? GROUP BY t.seq`),
    insertHold: db.prepare(`INSERT INTO holds
      (id, account_id, amount, currency, status, captured_amount, description, created_ms, expires_ms)
      VALUES (?, ?, ?, ?, 'active', 0, ?, ?, ?)`),
    hold: db.prepare('SELECT * FROM holds WHERE id = ?'),
    holdsOf: db.prepare('SELECT * FROM holds WHERE account_id = ? ORDER BY created_ms DESC, seq DESC'),
    setHold: db.prepare('UPDATE holds SET status = ?, captured_amount = ? WHERE seq = ?'),
  };

  // ---- representations ----

  const heldOf = (accountId, now) => q.held.get(accountId, now).held;

  function accountJson(row, now) {
    const held = heldOf(row.id, now);
    return {
      id: row.id,
      name: row.name,
      currency: row.currency,
      status: row.status,
      balance: row.balance,
      held,
      available: row.balance - held,
      overdraftLimit: row.overdraft_limit,
      dailyWithdrawalLimit: row.daily_withdrawal_limit,
      createdAt: iso(row.created_ms),
    };
  }

  function txnJson(row) {
    return {
      id: row.id,
      type: row.type,
      status: row.status,
      amount: row.amount,
      currency: row.currency,
      description: row.description,
      createdAt: iso(row.created_ms),
      entries: q.entriesOf.all(row.seq).map((e) => ({ accountId: e.account_id, amount: e.amount })),
      reversedBy: row.reversed_by,
      exchange: row.exchange === null ? null : JSON.parse(row.exchange),
      reverses: row.reverses,
    };
  }

  // Expiry is computed when read: from expiresAt on, an active hold is "expired".
  const holdStatus = (row, now) => (row.status === 'active' && now >= row.expires_ms ? 'expired' : row.status);

  function holdJson(row, now) {
    return {
      id: row.id,
      accountId: row.account_id,
      amount: row.amount,
      currency: row.currency,
      status: holdStatus(row, now),
      capturedAmount: row.captured_amount,
      description: row.description,
      createdAt: iso(row.created_ms),
      expiresAt: iso(row.expires_ms),
    };
  }

  // ---- rule checks ----

  function loadAccount(id) {
    const row = q.account.get(id);
    if (!row) throw notFound(`account ${id} not found`);
    return row;
  }

  function loadHold(id) {
    const row = q.hold.get(id);
    if (!row) throw notFound(`hold ${id} not found`);
    return row;
  }

  function ensureOpen(row) {
    if (row.status === 'closed') throw invalidState(`account ${row.id} is closed`);
  }

  function ensureNotFrozen(row) {
    if (row.status === 'frozen') throw new ApiError(423, 'ACCOUNT_FROZEN', `account ${row.id} is frozen`);
  }

  // The funds rule: an account may spend X only if X <= available + overdraftLimit.
  function ensureFunds(row, x, now) {
    const available = row.balance - heldOf(row.id, now);
    if (x > available + row.overdraft_limit) {
      throw new ApiError(422, 'INSUFFICIENT_FUNDS', `account ${row.id} has insufficient funds`);
    }
  }

  // ---- posting ----

  function post(now, { type, amount, currency, description, accountId, entries, exchange = null, reverses = null }) {
    const info = q.insertTxn.run(newId('txn_'), type, amount, currency, description, now, accountId,
      reverses, exchange === null ? null : JSON.stringify(exchange));
    const seq = Number(info.lastInsertRowid);
    const deltas = new Map();
    for (const e of entries) deltas.set(e.accountId, (deltas.get(e.accountId) || 0) + e.amount);
    const after = new Map();
    for (const [accountId, delta] of deltas) {
      const stmt = isSystem(accountId) ? q.addSystemBalance : q.addBalance;
      after.set(accountId, stmt.get(delta, accountId).balance);
    }
    entries.forEach((e, i) => q.insertEntry.run(seq, i, e.accountId, e.amount, after.get(e.accountId)));
    return q.txnBySeq.get(seq);
  }

  // ---- handlers ----

  function createAccount({ body, now }) {
    const name = validName(body.name);
    const currency = validCurrency(body.currency);
    const overdraft = body.overdraftLimit === undefined ? 0 : validOverdraft(body.overdraftLimit);
    const daily = body.dailyWithdrawalLimit === undefined ? null : validDailyLimit(body.dailyWithdrawalLimit);
    const id = newId('acc_');
    q.insertAccount.run(id, name, currency, overdraft, daily, now);
    return created(accountJson(q.account.get(id), now));
  }

  const listAccounts = ({ now }) => ok({ items: q.accounts.all().map((r) => accountJson(r, now)) });

  const getAccount = ({ params, now }) => ok(accountJson(loadAccount(params[0]), now));

  function patchAccount({ params, body, now }) {
    const name = body.name === undefined ? undefined : validName(body.name);
    const overdraft = body.overdraftLimit === undefined ? undefined : validOverdraft(body.overdraftLimit);
    const daily = body.dailyWithdrawalLimit === undefined ? undefined : validDailyLimit(body.dailyWithdrawalLimit);
    const acc = loadAccount(params[0]);
    ensureOpen(acc);
    q.updateAccount.run(
      name === undefined ? acc.name : name,
      overdraft === undefined ? acc.overdraft_limit : overdraft,
      daily === undefined ? acc.daily_withdrawal_limit : daily,
      acc.id);
    return ok(accountJson(loadAccount(acc.id), now));
  }

  // DELETE /accounts/{id}[?sweepTo=<account id>]: a positive balance first moves to sweepTo as a transfer.
  function closeAccount({ params, query, now }) {
    const sweepTo = query.has('sweepTo') ? query.get('sweepTo') : null;
    if (sweepTo !== null && (sweepTo === '' || sweepTo === params[0])) {
      throw invalid('sweepTo must be another account id');
    }
    const acc = loadAccount(params[0]);
    const target = sweepTo === null ? null : loadAccount(sweepTo);
    ensureOpen(acc);
    if (target) ensureOpen(target);
    if (acc.balance < 0 || (acc.balance > 0 && !target)) {
      throw invalidState('only an account with a balance of 0 can be closed');
    }
    if (heldOf(acc.id, now) > 0) throw invalidState('an account with active holds cannot be closed');
    if (target && acc.balance > 0) ensureNotFrozen(acc);
    if (target && target.currency !== acc.currency) {
      throw new ApiError(422, 'CURRENCY_MISMATCH', 'sweepTo must have the same currency');
    }
    if (target && acc.balance > 0) {
      post(now, {
        type: 'transfer', amount: acc.balance, currency: acc.currency, description: 'account closed',
        accountId: acc.id,
        entries: [{ accountId: acc.id, amount: -acc.balance }, { accountId: target.id, amount: acc.balance }],
      });
    }
    q.setStatus.run('closed', acc.id);
    return ok(accountJson(loadAccount(acc.id), now));
  }

  function setFrozen(frozen) {
    return ({ params, now }) => {
      const acc = loadAccount(params[0]);
      ensureOpen(acc);
      if (frozen && acc.status === 'frozen') throw invalidState('account is already frozen');
      if (!frozen && acc.status === 'active') throw invalidState('account is not frozen');
      q.setStatus.run(frozen ? 'frozen' : 'active', acc.id);
      return ok(accountJson(loadAccount(acc.id), now));
    };
  }

  function deposit({ params, body, now }) {
    const amount = requireAmount(body.amount);
    const description = optionalDescription(body.description);
    const acc = loadAccount(params[0]);
    ensureOpen(acc);
    const txn = post(now, {
      type: 'deposit', amount, currency: acc.currency, description, accountId: acc.id,
      entries: [{ accountId: `world:${acc.currency}`, amount: -amount }, { accountId: acc.id, amount }],
    });
    return created(txnJson(txn));
  }

  function withdraw({ params, body, now }) {
    const amount = requireAmount(body.amount);
    const description = optionalDescription(body.description);
    const acc = loadAccount(params[0]);
    ensureOpen(acc);
    ensureNotFrozen(acc);
    if (acc.daily_withdrawal_limit !== null) {
      const dayStart = now - (now % DAY_MS);
      const today = q.withdrawnInDay.get(acc.id, dayStart, dayStart + DAY_MS).total;
      if (today + amount > acc.daily_withdrawal_limit) {
        throw new ApiError(422, 'LIMIT_EXCEEDED', 'the daily withdrawal limit would be exceeded');
      }
    }
    ensureFunds(acc, amount, now);
    const txn = post(now, {
      type: 'withdrawal', amount, currency: acc.currency, description, accountId: acc.id,
      entries: [{ accountId: acc.id, amount: -amount }, { accountId: `world:${acc.currency}`, amount }],
    });
    return created(txnJson(txn));
  }

  function transfer({ body, now }) {
    const fromId = accountIdField(body.from, 'from');
    const toId = accountIdField(body.to, 'to');
    const amount = requireAmount(body.amount);
    const description = optionalDescription(body.description);
    if (body.exchange !== undefined && typeof body.exchange !== 'boolean') {
      throw invalid('exchange must be a boolean');
    }
    if (fromId === toId) throw invalid('from and to must differ');
    const from = loadAccount(fromId);
    const to = loadAccount(toId);
    ensureOpen(from);
    ensureOpen(to);
    ensureNotFrozen(from);
    const base = { type: 'transfer', amount, currency: from.currency, description, accountId: from.id };
    if (from.currency === to.currency) {
      ensureFunds(from, amount, now);
      const entries = [{ accountId: from.id, amount: -amount }, { accountId: to.id, amount }];
      return created(txnJson(post(now, { ...base, entries })));
    }
    if (body.exchange !== true) {
      throw new ApiError(422, 'CURRENCY_MISMATCH', 'the accounts have different currencies');
    }
    const { rate, convertedAmount } = convert(amount, from.currency, to.currency);
    const fee = exchangeFee(amount);
    ensureFunds(from, amount + fee, now);
    const entries = [
      { accountId: from.id, amount: -(amount + fee) },
      { accountId: `fees:${from.currency}`, amount: fee },
      { accountId: `exchange:${from.currency}`, amount },
      { accountId: `exchange:${to.currency}`, amount: -convertedAmount },
      { accountId: to.id, amount: convertedAmount },
    ];
    const exchange = { rate, convertedAmount, fee, toCurrency: to.currency };
    return created(txnJson(post(now, { ...base, entries, exchange })));
  }

  // POST /transfers/batch: every transfer in order, all or none (the request's savepoint undoes a failure).
  function batchTransfers({ body, now }) {
    const list = body.transfers;
    if (!Array.isArray(list) || list.length < 1 || list.length > MAX_BATCH
      || list.some((t) => t === null || typeof t !== 'object' || Array.isArray(t))) {
      throw invalid(`transfers must be an array of 1 to ${MAX_BATCH} objects`);
    }
    const items = list.map((item, index) => {
      try {
        return transfer({ body: item, now }).data;
      } catch (err) {
        if (err instanceof ApiError) err.index = index;
        throw err;
      }
    });
    return created({ items });
  }

  function getTransaction({ params }) {
    const row = q.txn.get(params[0]);
    if (!row) throw notFound(`transaction ${params[0]} not found`);
    return ok(txnJson(row));
  }

  function history({ params, query }) {
    const limit = parseLimit(query.get('limit'));
    const types = parseTypes(query);
    const cursor = query.has('cursor') ? decodeCursor(query.get('cursor')) : null;
    const anchor = cursor ? q.txnBySeq.get(cursor.seq) : null;
    if (cursor && (!anchor || cursor.snapshot > q.maxTxnSeq.get().seq)) {
      throw invalid('malformed or unknown cursor');
    }
    const acc = loadAccount(params[0]);
    if (anchor && !q.onAccount.get(anchor.seq, acc.id)) throw invalid('malformed or unknown cursor');
    const snapshot = cursor ? cursor.snapshot : q.maxTxnSeq.get().seq;
    const rows = q.historyPage.all({
      acc: acc.id,
      snapshot,
      cms: anchor ? anchor.created_ms : NO_CURSOR,
      cseq: anchor ? anchor.seq : NO_CURSOR,
      types,
      lim: limit + 1,
    });
    const page = rows.slice(0, limit);
    const items = page.map((r) => ({ ...txnJson(r), accountAmount: r.account_amount, balanceAfter: r.balance_after }));
    const nextCursor = rows.length > limit ? encodeCursor(page[page.length - 1].seq, snapshot) : null;
    return ok({ items, nextCursor });
  }

  function createHold({ params, body, now }) {
    const amount = requireAmount(body.amount);
    const seconds = body.expiresInSeconds === undefined ? 3600 : body.expiresInSeconds;
    if (!isIntIn(seconds, 1, 604800)) throw invalid('expiresInSeconds must be an integer from 1 to 604800');
    const description = optionalDescription(body.description);
    const acc = loadAccount(params[0]);
    ensureOpen(acc);
    ensureNotFrozen(acc);
    ensureFunds(acc, amount, now);
    const id = newId('hold_');
    q.insertHold.run(id, acc.id, amount, acc.currency, description, now, now + seconds * 1000);
    return created(holdJson(q.hold.get(id), now));
  }

  const getHold = ({ params, now }) => ok(holdJson(loadHold(params[0]), now));

  function listHolds({ params, now }) {
    const acc = loadAccount(params[0]);
    return ok({ items: q.holdsOf.all(acc.id).map((r) => holdJson(r, now)) });
  }

  function captureHold({ params, body, now }) {
    const toId = accountIdField(body.to, 'to');
    if (body.amount !== undefined) requireAmount(body.amount);
    const hold = loadHold(params[0]);
    const amount = body.amount === undefined ? hold.amount : body.amount;
    if (amount > hold.amount) throw invalid('amount may not exceed the hold amount');
    const to = loadAccount(toId);
    if (holdStatus(hold, now) !== 'active') throw invalidState(`hold is ${holdStatus(hold, now)}`);
    ensureOpen(to);
    if (to.currency !== hold.currency) {
      throw new ApiError(422, 'CURRENCY_MISMATCH', 'the account must have the hold currency');
    }
    const txn = post(now, {
      type: 'capture', amount, currency: hold.currency, description: null, accountId: hold.account_id,
      entries: [{ accountId: hold.account_id, amount: -amount }, { accountId: to.id, amount }],
    });
    q.setHold.run('captured', amount, hold.seq);
    return created(txnJson(txn));
  }

  function voidHold({ params, now }) {
    const hold = loadHold(params[0]);
    if (holdStatus(hold, now) !== 'active') throw invalidState(`hold is ${holdStatus(hold, now)}`);
    q.setHold.run('voided', hold.captured_amount, hold.seq);
    return ok(holdJson(loadHold(hold.id), now));
  }

  function reverse({ params, now }) {
    const orig = q.txn.get(params[0]);
    if (!orig) throw notFound(`transaction ${params[0]} not found`);
    if (!REVERSIBLE.includes(orig.type)) throw invalidState(`a ${orig.type} cannot be reversed`);
    if (orig.status === 'reversed') throw invalidState('the transaction is already reversed');
    const entries = q.entriesOf.all(orig.seq).map((e) => ({ accountId: e.account_id, amount: -e.amount }));
    const net = new Map();
    for (const e of entries) {
      if (!isSystem(e.accountId)) net.set(e.accountId, (net.get(e.accountId) || 0) + e.amount);
    }
    const accounts = [...net.keys()].map(loadAccount);
    for (const acc of accounts) ensureOpen(acc);
    for (const acc of accounts) {
      if (net.get(acc.id) < 0) ensureFunds(acc, -net.get(acc.id), now);
    }
    const txn = post(now, {
      type: 'reversal', amount: orig.amount, currency: orig.currency, description: null,
      accountId: orig.account_id, entries, reverses: orig.id,
    });
    q.markReversed.run(txn.id, orig.seq);
    return created(txnJson(txn));
  }

  function systemBalances() {
    const out = {};
    for (const cur of CURRENCIES) out[cur] = { world: 0, fees: 0, exchange: 0 };
    for (const row of q.systemAccounts.all()) out[row.currency][row.kind] = row.balance;
    return ok(out);
  }

  function statement({ params, query }) {
    const from = parseTime(query.get('from'), 'from');
    const to = parseTime(query.get('to'), 'to');
    if (from >= to) throw invalid('from must be before to');
    const acc = loadAccount(params[0]);
    const openingBalance = q.balanceBefore.get(acc.id, from).total;
    let credits = 0;
    let debits = 0;
    const rows = q.windowAmounts.all(acc.id, from, to);
    for (const { amount } of rows) {
      if (amount > 0) credits += amount;
      else debits -= amount;
    }
    return ok({
      accountId: acc.id,
      from: iso(from),
      to: iso(to),
      openingBalance,
      closingBalance: openingBalance + credits - debits,
      credits,
      debits,
      count: rows.length,
    });
  }

  const ID = '([^/]+)';
  const routes = [
    ['GET', '/health', () => ok({ ok: true })],
    ['POST', '/accounts', createAccount],
    ['GET', '/accounts', listAccounts],
    ['GET', `/accounts/${ID}`, getAccount],
    ['PATCH', `/accounts/${ID}`, patchAccount],
    ['DELETE', `/accounts/${ID}`, closeAccount],
    ['POST', `/accounts/${ID}/deposits`, deposit],
    ['POST', `/accounts/${ID}/withdrawals`, withdraw],
    ['GET', `/accounts/${ID}/transactions`, history],
    ['POST', `/accounts/${ID}/holds`, createHold],
    ['GET', `/accounts/${ID}/holds`, listHolds],
    ['POST', `/accounts/${ID}/freeze`, setFrozen(true)],
    ['POST', `/accounts/${ID}/unfreeze`, setFrozen(false)],
    ['GET', `/accounts/${ID}/statement`, statement],
    ['POST', '/transfers', transfer],
    ['POST', '/transfers/batch', batchTransfers],
    ['GET', `/transactions/${ID}`, getTransaction],
    ['POST', `/transactions/${ID}/reverse`, reverse],
    ['GET', `/holds/${ID}`, getHold],
    ['POST', `/holds/${ID}/capture`, captureHold],
    ['POST', `/holds/${ID}/void`, voidHold],
    ['GET', '/system/balances', systemBalances],
  ].map(([method, pattern, handler]) => ({ method, re: new RegExp(`^${pattern}$`), handler }));

  // Returns { handler, params } for a known route, or null.
  function route(method, path) {
    for (const r of routes) {
      const m = r.method === method && r.re.exec(path);
      if (!m) continue;
      try {
        return { handler: r.handler, params: m.slice(1).map(decodeURIComponent) };
      } catch {
        return null;
      }
    }
    return null;
  }

  return { route };
}

module.exports = { createLedger, ApiError };

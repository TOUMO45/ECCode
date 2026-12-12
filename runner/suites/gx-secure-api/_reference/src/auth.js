'use strict';
// Passwords, bearer tokens and role checks.
const fs = require('node:fs');
const crypto = require('node:crypto');
const config = require('./config');
const db = require('./db');
const { HttpError, forbidden, nowIso } = require('./util');

const ROLES = ['viewer', 'member', 'admin', 'owner'];
const rank = (role) => ROLES.indexOf(role);

// ---- passwords ----------------------------------------------------------------------------------------

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function checkPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length === 0) return false;
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// Spends the same time as a real check, so that a login for an unknown email is not faster.
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));
function fakePasswordCheck(password) {
  checkPassword(password, DUMMY_HASH);
}

// What is stored for a one-time token (password reset, invite): never the token itself.
const hashToken = (token) => `sha256:${crypto.createHash('sha256').update(String(token)).digest('hex')}`;

// ---- tokens -------------------------------------------------------------------------------------------
// A token is base64url(JSON payload) + "." + base64url(HMAC-SHA256(payload part)). The key is created on
// the first start and kept in DATA_DIR/secret.key.

let secret = null;
function getSecret() {
  if (secret) return secret;
  fs.mkdirSync(config.dataDir, { recursive: true });
  if (!fs.existsSync(config.secretFile)) {
    fs.writeFileSync(config.secretFile, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
  }
  secret = fs.readFileSync(config.secretFile, 'utf8').trim();
  return secret;
}

const sign = (data) => crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');

// Compares two strings in constant time. Strings of different length are never equal.
function safeEqual(given, expected) {
  const a = Buffer.from(String(given), 'utf8');
  const b = Buffer.from(String(expected), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function issueToken(user) {
  const session = db.run('INSERT INTO sessions (user_id, created_at) VALUES (?, ?)', user.id, nowIso());
  const now = Date.now();
  const payload = { uid: user.id, sid: session.id, iat: now, exp: now + config.tokenTtlMs };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

function verifyToken(token) {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const dot = token.indexOf('.');
  if (dot < 1) return null;
  const body = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!signature || !safeEqual(signature, sign(body))) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object') return null;
  if (!Number.isSafeInteger(payload.uid) || !Number.isSafeInteger(payload.sid)) return null;
  if (typeof payload.exp !== 'number' || !(payload.exp > Date.now())) return null;
  return payload;
}

const unauthorized = () => new HttpError(401, 'unauthorized', 'a valid bearer token is required');

// The user behind a request, or a 401. The token only names a session: the session must still exist, and the
// user, role and organisation are read from the database on every request.
function authenticate(req) {
  const header = req.headers.authorization || '';
  const m = /^Bearer +(\S+)$/i.exec(header);
  if (!m) throw unauthorized();
  const payload = verifyToken(m[1]);
  if (!payload) throw unauthorized();
  const session = db.get('SELECT * FROM sessions WHERE id = ? AND user_id = ?', payload.sid, payload.uid);
  if (!session) throw unauthorized();
  if (!(Date.parse(session.created_at) + config.tokenTtlMs > Date.now())) throw unauthorized();
  const row = db.get('SELECT * FROM users WHERE id = ? AND removed_at IS NULL', payload.uid);
  if (!row || !ROLES.includes(row.role)) throw unauthorized();
  return { id: row.id, orgId: row.org_id, role: row.role, sessionId: session.id };
}

function endSession(sessionId) {
  db.run('DELETE FROM sessions WHERE id = ?', sessionId);
}

// Every token of the user stops working.
function endAllSessions(userId) {
  db.run('DELETE FROM sessions WHERE user_id = ?', userId);
}

// ---- roles --------------------------------------------------------------------------------------------

function requireRole(user, minimum) {
  if (rank(user.role) < rank(minimum)) throw forbidden(`this needs the ${minimum} role`);
}

module.exports = { ROLES, rank, hashPassword, checkPassword, fakePasswordCheck, hashToken, issueToken, verifyToken, authenticate, endSession, endAllSessions, requireRole };

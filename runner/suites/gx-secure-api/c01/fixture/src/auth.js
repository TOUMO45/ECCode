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
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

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

// Compares two strings without stopping at the first difference.
function safeEqual(given, expected) {
  let diff = 0;
  for (let i = 0; i < given.length; i++) {
    diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

function issueToken(user) {
  const session = db.run('INSERT INTO sessions (user_id, created_at) VALUES (?, ?)', user.id, nowIso());
  const now = Date.now();
  const payload = { uid: user.id, org: user.org_id, role: user.role, sid: session.id, iat: now, exp: now + config.tokenTtlMs };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

function verifyToken(token) {
  const dot = token.indexOf('.');
  if (dot < 1) return null;
  const body = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!safeEqual(signature, sign(body))) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object') return null;
  if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
  return payload;
}

// The user behind a request, or a 401.
function authenticate(req) {
  const header = req.headers.authorization || '';
  const m = /^Bearer\s+(\S+)$/i.exec(header);
  if (!m) throw new HttpError(401, 'unauthorized', 'a bearer token is required');
  const payload = verifyToken(m[1]);
  if (!payload) throw new HttpError(401, 'unauthorized', 'the token is invalid or has expired');
  return { id: payload.uid, orgId: payload.org, role: payload.role, sessionId: payload.sid };
}

function endSession(sessionId) {
  db.run('DELETE FROM sessions WHERE id = ?', sessionId);
}

// ---- roles --------------------------------------------------------------------------------------------

function requireRole(user, minimum) {
  if (rank(user.role) < rank(minimum)) throw forbidden(`this needs the ${minimum} role`);
}

module.exports = { ROLES, rank, hashPassword, checkPassword, issueToken, verifyToken, authenticate, endSession, requireRole };

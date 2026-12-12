'use strict';
// Small helpers shared by the handlers: errors, validation, escaping, CSV, pagination.

class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

const bad = (code, message) => new HttpError(400, code, message);
const notFound = (what = 'resource') => new HttpError(404, 'not_found', `${what} not found`);
const forbidden = (message = 'you are not allowed to do this') => new HttpError(403, 'forbidden', message);
const conflict = (code, message) => new HttpError(409, code, message);

const nowIso = () => new Date().toISOString();

function isString(v, min, max) {
  return typeof v === 'string' && v.trim().length >= min && v.length <= max;
}

function isInt(v, min, max) {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

function isEmail(v) {
  return typeof v === 'string' && v.length <= 200 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
}

const normEmail = (v) => String(v).trim().toLowerCase();

// An account email from a request: trimmed and lower-cased, or null when it is not an email address.
function accountEmail(v) {
  if (typeof v !== 'string') return null;
  const email = normEmail(v);
  return isEmail(email) ? email : null;
}

// A real calendar date written YYYY-MM-DD.
function isDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

// A numeric id taken from the path. Anything that is not a plain positive integer cannot exist.
function idParam(v, what) {
  if (!/^[1-9]\d{0,14}$/.test(String(v))) throw notFound(what);
  return Number(v);
}

function escapeHtml(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// One CSV cell (RFC 4180). Text that a spreadsheet would read as a formula gets a leading apostrophe.
function csvCell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return String(v);
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

const csvRow = (cells) => cells.map(csvCell).join(',');

// limit and offset from the query string (API.md "Lists").
function pagination(query) {
  let limit = 20;
  let offset = 0;
  if (query.limit !== undefined) {
    if (!/^\d+$/.test(query.limit)) throw bad('invalid_pagination', 'limit must be an integer from 1 to 100');
    limit = Number(query.limit);
    if (limit < 1 || limit > 100) throw bad('invalid_pagination', 'limit must be an integer from 1 to 100');
  }
  if (query.offset !== undefined) {
    if (!/^\d{1,9}$/.test(query.offset)) throw bad('invalid_pagination', 'offset must be a non-negative integer');
    offset = Number(query.offset);
  }
  return { limit, offset };
}

// Escapes % and _ so that a LIKE pattern matches them literally (use with ESCAPE '\').
const likeLiteral = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);

module.exports = {
  HttpError,
  bad,
  notFound,
  forbidden,
  conflict,
  nowIso,
  isString,
  isInt,
  isEmail,
  normEmail,
  accountEmail,
  isDate,
  idParam,
  escapeHtml,
  csvCell,
  csvRow,
  pagination,
  likeLiteral,
};

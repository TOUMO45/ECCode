'use strict';
// Small checks shared by the table loaders. Each throws INVALID_CATALOG with the place of the problem.
const { fail } = require('../errors');
const { isDateString } = require('../calendar/days');

const bad = (where, msg) => fail('INVALID_CATALOG', `${where}: ${msg}`);

function object(value, where) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad(where, 'must be an object');
  return value;
}

function list(value, where) {
  if (!Array.isArray(value)) bad(where, 'must be a list');
  return value;
}

function text(value, where) {
  if (typeof value !== 'string' || value.trim() === '') bad(where, 'must be a non-empty string');
  return value;
}

function int(value, where, { min = -Infinity, max = Infinity } = {}) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    bad(where, `must be a whole number${min > -Infinity ? ` >= ${min}` : ''}${max < Infinity ? ` <= ${max}` : ''}, got ${JSON.stringify(value)}`);
  }
  return value;
}

function date(value, where) {
  if (!isDateString(value)) bad(where, `must be a date YYYY-MM-DD, got ${JSON.stringify(value)}`);
  return value;
}

function clock(value, where) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) bad(where, `must be a time HH:MM, got ${JSON.stringify(value)}`);
  return value;
}

function oneOf(value, options, where) {
  if (!options.includes(value)) bad(where, `must be one of ${options.join(', ')}, got ${JSON.stringify(value)}`);
  return value;
}

/** Throws when two items of `items` share key(item). */
function unique(items, key, where) {
  const seen = new Set();
  for (const item of items) {
    const k = key(item);
    if (seen.has(k)) bad(where, `duplicate ${k}`);
    seen.add(k);
  }
}

/** A copy of `obj` with only the listed fields that are present (not undefined). */
function pick(obj, fields) {
  const out = {};
  for (const f of fields) if (obj[f] !== undefined) out[f] = obj[f];
  return out;
}

module.exports = { bad, object, list, text, int, date, clock, oneOf, unique, pick };

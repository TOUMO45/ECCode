'use strict';
// Errors the library throws. Every failure a caller can act on is a TidelaneError with a stable `code`
// (docs/api.md lists them). Anything else that escapes is a bug in tidelane.

const CODES = Object.freeze([
  'INVALID_INPUT',
  'INVALID_SHIPMENT',
  'INVALID_CATALOG',
  'UNKNOWN_DEPOT',
  'UNKNOWN_LANE',
  'UNKNOWN_CUSTOMER',
  'DG_CONFLICT',
  'NO_ROUTE',
  'NO_DEPARTURE',
  'NO_TARIFF',
  'NO_FUEL_INDEX',
]);

class TidelaneError extends Error {
  constructor(code, message, details) {
    super(message);
    if (!CODES.includes(code)) throw new Error(`tidelane: unknown error code ${code} (${message})`);
    this.name = 'TidelaneError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }

  toJSON() {
    return { code: this.code, message: this.message, ...(this.details !== undefined ? { details: this.details } : {}) };
  }
}

/** Throws a TidelaneError. Written as a function so that checks read as one line: `ok || fail(...)`. */
function fail(code, message, details) {
  throw new TidelaneError(code, message, details);
}

/** Runs fn; a TidelaneError it throws gets `prefix` in front of its message (same code). */
function withContext(prefix, fn) {
  try {
    return fn();
  } catch (err) {
    if (err instanceof TidelaneError) {
      err.message = `${prefix}: ${err.message}`;
    }
    throw err;
  }
}

module.exports = { TidelaneError, CODES, fail, withContext };

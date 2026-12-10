'use strict';
const fs = require('fs');
const path = require('path');
const tidelane = require('..');

const DATA = path.join(__dirname, '..', 'data');

/** The six tables of data/, parsed fresh (safe to modify). */
function tables() {
  const out = {};
  for (const name of ['depots', 'holidays', 'lanes', 'tariffs', 'fuel', 'customers']) {
    out[name] = JSON.parse(fs.readFileSync(path.join(DATA, `${name}.json`), 'utf8'));
  }
  return out;
}

let shared;
function catalog() {
  shared = shared || tidelane.loadCatalog();
  return shared;
}

/** A shipment request with sensible defaults. */
function request(over = {}) {
  return {
    id: 'T-1',
    customer: 'RIBEIRA',
    from: 'LIS',
    to: 'MAD',
    ready: '2026-06-17T10:00',
    pieces: [{ count: 2, dims: '120x80x100', weight: 200 }],
    ...over,
  };
}

/** Asserts that fn throws a TidelaneError with `code`. */
function throwsCode(assert, fn, code) {
  assert.throws(fn, (err) => err instanceof tidelane.TidelaneError && err.code === code);
}

module.exports = { tidelane, tables, catalog, request, throwsCode };

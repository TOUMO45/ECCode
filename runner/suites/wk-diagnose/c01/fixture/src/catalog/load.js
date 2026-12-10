'use strict';
// Building the catalog from its six tables (docs/data.md).
const fs = require('fs');
const path = require('path');
const { fail } = require('../errors');
const { Catalog } = require('./catalog');
const { normalizeDepots } = require('./depots');
const { normalizeLanes } = require('./lanes');
const { normalizeTariffs } = require('./tariffs');
const { normalizeFuel } = require('./fuel');
const { normalizeCustomers } = require('./customers');
const { holidaySets } = require('../calendar/holidays');

const TABLES = ['depots', 'holidays', 'lanes', 'tariffs', 'fuel', 'customers'];
const DEFAULT_DIR = path.join(__dirname, '..', '..', 'data');

/** Builds a catalog from table contents: { depots, holidays, lanes, tariffs, fuel, customers }. */
function buildCatalog(tables) {
  if (!tables || typeof tables !== 'object') fail('INVALID_CATALOG', 'tables must be an object');
  for (const name of TABLES) {
    if (tables[name] === undefined) fail('INVALID_CATALOG', `missing table ${name}`);
  }
  const depots = normalizeDepots(tables.depots);
  const holidays = holidaySets(tables.holidays, depots);
  const { vehicleTypes, lanes } = normalizeLanes(tables.lanes, depots);
  const tariffs = normalizeTariffs(tables.tariffs, lanes);
  const fuel = normalizeFuel(tables.fuel);
  const customers = normalizeCustomers(tables.customers);
  return new Catalog({ depots, holidays, vehicleTypes, lanes, tariffs, fuel, customers });
}

/** Reads the six tables from `dir` (default: the package's data/) and builds the catalog. */
function loadCatalog(dir = DEFAULT_DIR) {
  const tables = {};
  for (const name of TABLES) {
    const file = path.join(dir, `${name}.json`);
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (err) {
      fail('INVALID_CATALOG', `cannot read ${file}: ${err.code || err.message}`);
    }
    try {
      tables[name] = JSON.parse(text);
    } catch (err) {
      fail('INVALID_CATALOG', `${file} is not valid JSON: ${err.message}`);
    }
  }
  return buildCatalog(tables);
}

module.exports = { buildCatalog, loadCatalog, TABLES, DEFAULT_DIR };

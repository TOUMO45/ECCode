'use strict';
// depots.json (docs/data.md). A depot's effective cutoff is its own `cutoff`, else the network default.
const check = require('./check');
const { parseClock } = require('../calendar/clock');
const { VAT_RATES } = require('../pricing/vat');

const DEPOT_FIELDS = ['code', 'name', 'country', 'cutOff'];

function normalizeDepot(raw, defaults, where) {
  check.object(raw, where);
  const own = check.pick(raw, DEPOT_FIELDS);
  const depot = { ...defaults, ...own };
  if (!/^[A-Z]{3}$/.test(depot.code || '')) check.bad(`${where}.code`, `must be three capital letters, got ${JSON.stringify(raw.code)}`);
  check.text(depot.name, `${where}.name`);
  check.oneOf(depot.country, Object.keys(VAT_RATES), `${where}.country`);
  check.clock(depot.cutoff, `${where}.cutoff`);
  return Object.freeze({
    code: depot.code,
    name: depot.name,
    country: depot.country,
    cutoff: depot.cutoff,
    cutoffMinutes: parseClock(depot.cutoff),
  });
}

/** depots.json content -> list of frozen depots, in file order. */
function normalizeDepots(table) {
  check.object(table, 'depots');
  const defaults = check.object(table.defaults, 'depots.defaults');
  check.clock(defaults.cutoff, 'depots.defaults.cutoff');
  const depots = check.list(table.depots, 'depots.depots').map((raw, i) => normalizeDepot(raw, { cutoff: defaults.cutoff }, `depots[${i}]`));
  if (depots.length === 0) check.bad('depots.depots', 'must not be empty');
  check.unique(depots, (d) => d.code, 'depots');
  return depots;
}

module.exports = { normalizeDepots };

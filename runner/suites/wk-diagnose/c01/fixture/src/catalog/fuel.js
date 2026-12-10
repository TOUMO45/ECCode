'use strict';
// fuel.json (docs/data.md): the fuel surcharge rate of each month, in basis points.
const check = require('./check');

function normalizeFuel(table) {
  check.object(table, 'fuel');
  const index = check.object(table.index, 'fuel.index');
  const out = new Map();
  for (const [month, rate] of Object.entries(index)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) check.bad('fuel.index', `bad month ${JSON.stringify(month)}`);
    out.set(month, check.int(rate, `fuel.index.${month}`, { min: 0, max: 10000 }));
  }
  return out;
}

module.exports = { normalizeFuel };

'use strict';
// Holidays per depot (docs/calendar.md): the national holidays of the depot's country plus the depot's own
// local holidays. A local holiday belongs to one depot only.
const { fail } = require('../errors');
const { parseDate } = require('./days');

function dateList(list, where) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) fail('INVALID_CATALOG', `holidays ${where} must be a list of dates`);
  return list.map((d) => {
    try {
      return parseDate(d);
    } catch (err) {
      fail('INVALID_CATALOG', `holidays ${where}: ${err.message}`);
    }
  });
}

/**
 * Builds the holiday set of every depot. `table` is holidays.json; `depots` the normalized depots.
 * Returns Map(code -> Set(day number)).
 */
function holidaySets(table, depots) {
  if (!table || typeof table !== 'object') fail('INVALID_CATALOG', 'holidays must be an object');
  const national = table.national || {};
  const local = table.local || {};
  for (const code of Object.keys(local)) {
    if (!depots.some((d) => d.code === code)) fail('INVALID_CATALOG', `holidays.local names unknown depot ${code}`);
  }
  // Parse each country's list once; every depot then gets its own copy.
  const byCountry = new Map();
  const sets = new Map();
  for (const depot of depots) {
    if (!byCountry.has(depot.country)) {
      byCountry.set(depot.country, dateList(national[depot.country], `national.${depot.country}`));
    }
    const days = new Set(byCountry.get(depot.country));
    for (const day of dateList(local[depot.code], `local.${depot.code}`)) days.add(day);
    sets.set(depot.code, days);
  }
  return sets;
}

module.exports = { holidaySets };

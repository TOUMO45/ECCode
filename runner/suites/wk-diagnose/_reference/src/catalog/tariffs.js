'use strict';
// tariffs.json (docs/data.md): versions of each lane's tariff, each valid from `validFrom` until the next.
const check = require('./check');
const { parseDate } = require('../calendar/days');

function normalizeBands(bands, where) {
  check.list(bands, where);
  if (bands.length === 0) check.bad(where, 'must not be empty');
  let previous = 0;
  return bands.map((raw, i) => {
    const w = `${where}[${i}]`;
    check.object(raw, w);
    const last = i === bands.length - 1;
    if (raw.upToKg === null) {
      if (!last) check.bad(`${w}.upToKg`, 'only the last band may be open (null)');
    } else {
      check.int(raw.upToKg, `${w}.upToKg`, { min: previous + 1 });
      if (last) check.bad(`${w}.upToKg`, 'the last band must be open (null)');
      previous = raw.upToKg;
    }
    return Object.freeze({ upToKg: raw.upToKg, per100Kg: check.int(raw.per100Kg, `${w}.per100Kg`, { min: 1 }) });
  });
}

/** tariffs.json content -> Map(lane id -> versions sorted by validFrom, oldest first). */
function normalizeTariffs(table, lanes) {
  check.object(table, 'tariffs');
  const laneIds = new Set(lanes.map((l) => l.id));
  const byLane = new Map();
  check.list(table.tariffs, 'tariffs.tariffs').forEach((raw, i) => {
    const where = `tariffs[${i}]`;
    check.object(raw, where);
    if (!laneIds.has(raw.lane)) check.bad(`${where}.lane`, `unknown lane ${JSON.stringify(raw.lane)}`);
    check.date(raw.validFrom, `${where}.validFrom`);
    const version = Object.freeze({
      lane: raw.lane,
      validFrom: raw.validFrom,
      fromDay: parseDate(raw.validFrom),
      minimum: check.int(raw.minimum, `${where}.minimum`, { min: 0 }),
      bands: Object.freeze(normalizeBands(raw.bands, `${where}.bands`)),
    });
    if (!byLane.has(raw.lane)) byLane.set(raw.lane, []);
    byLane.get(raw.lane).push(version);
  });
  for (const [lane, versions] of byLane) {
    versions.sort((a, b) => a.fromDay - b.fromDay);
    check.unique(versions, (v) => v.validFrom, `tariffs of ${lane}`);
  }
  return byLane;
}

/** The version in force on `day` (latest fromDay on or before it), or null. `versions` oldest first. */
function versionOn(versions, day) {
  let found = null;
  for (const v of versions || []) {
    if (v.fromDay <= day) found = v;
    else break;
  }
  return found;
}

module.exports = { normalizeTariffs, versionOn };

'use strict';
// lanes.json (docs/data.md): vehicle types and lanes.
const check = require('./check');
const { parseClock } = require('../calendar/clock');
const { weekdayNumber } = require('../calendar/days');

const DEPARTURE_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

function normalizeVehicleTypes(table) {
  const types = check.object(table, 'lanes.vehicles');
  const out = new Map();
  for (const [name, raw] of Object.entries(types)) {
    const where = `lanes.vehicles.${name}`;
    check.object(raw, where);
    out.set(name, Object.freeze({
      type: name,
      maxKg: check.int(raw.maxKg, `${where}.maxKg`, { min: 1 }),
      maxLitres: check.int(raw.maxLitres, `${where}.maxLitres`, { min: 1 }),
      positions: check.int(raw.positions, `${where}.positions`, { min: 1 }),
      quarters: raw.positions * 4,
    }));
  }
  return out;
}

function normalizeLane(raw, where, depotsByCode, vehicleTypes) {
  check.object(raw, where);
  const id = check.text(raw.id, `${where}.id`);
  const from = depotsByCode.get(raw.from);
  const to = depotsByCode.get(raw.to);
  if (!from) check.bad(`${where}.from`, `unknown depot ${JSON.stringify(raw.from)}`);
  if (!to) check.bad(`${where}.to`, `unknown depot ${JSON.stringify(raw.to)}`);
  if (from === to) check.bad(where, 'from and to must differ');
  const departs = check.list(raw.departs, `${where}.departs`);
  if (departs.length === 0) check.bad(`${where}.departs`, 'must not be empty');
  for (const d of departs) check.oneOf(d, DEPARTURE_DAYS, `${where}.departs`);
  const vehicle = vehicleTypes.get(raw.vehicle);
  if (!vehicle) check.bad(`${where}.vehicle`, `unknown vehicle type ${JSON.stringify(raw.vehicle)}`);
  if (raw.cutoff !== undefined) check.clock(raw.cutoff, `${where}.cutoff`);
  // The lane's own cutoff wins; else the origin depot's effective cutoff (its own, or the network default).
  const cutoff = raw.cutoff !== undefined ? raw.cutoff : from.cutoff;
  return Object.freeze({
    id,
    from: from.code,
    to: to.code,
    km: check.int(raw.km, `${where}.km`, { min: 1 }),
    transitDays: check.int(raw.transitDays, `${where}.transitDays`, { min: 1, max: 30 }),
    departs: Object.freeze([...new Set(departs)]),
    departWeekdays: new Set(departs.map(weekdayNumber)),
    vehicle,
    vehicles: check.int(raw.vehicles, `${where}.vehicles`, { min: 1, max: 20 }),
    cutoff,
    cutoffMinutes: parseClock(cutoff),
  });
}

/** lanes.json content -> { vehicleTypes: Map, lanes: [lane] } (lanes in file order). */
function normalizeLanes(table, depots) {
  check.object(table, 'lanes');
  const vehicleTypes = normalizeVehicleTypes(table.vehicles);
  const depotsByCode = new Map(depots.map((d) => [d.code, d]));
  const lanes = check.list(table.lanes, 'lanes.lanes').map((raw, i) => normalizeLane(raw, `lanes[${i}]`, depotsByCode, vehicleTypes));
  check.unique(lanes, (l) => l.id, 'lanes');
  return { vehicleTypes, lanes };
}

module.exports = { normalizeLanes, DEPARTURE_DAYS };

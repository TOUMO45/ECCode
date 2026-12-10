'use strict';
// Load planning (docs/consolidation.md).
const { fail, TidelaneError } = require('../errors');
const { formatDay } = require('../calendar/days');
const { normalizeShipment } = require('../shipments/normalize');
const { bestRoute } = require('../routing/route');
const { departures, arrivalDay, readyAfterArrival } = require('../routing/schedule');
const { Vehicle, fitsEmptyVehicle } = require('./vehicle');
const { loadingOrder } = require('./order');

/** All vehicles of all departures, created on first use. */
class Fleet {
  constructor() {
    this.byKey = new Map();
  }

  vehicle(lane, day, number) {
    const key = `${lane.id}|${day}|${number}`;
    if (!this.byKey.has(key)) this.byKey.set(key, new Vehicle(lane, day, number));
    return this.byKey.get(key);
  }

  /** The lowest-numbered vehicle of lane's departure on `day` that can take `shipment`, or null. */
  vehicleFor(lane, day, shipment) {
    for (let n = 1; n <= lane.vehicles; n++) {
      const v = this.vehicle(lane, day, n);
      if (v.canTake(shipment)) return v;
    }
    return null;
  }

  usedVehicles() {
    return [...this.byKey.values()].filter((v) => v.shipments.length > 0);
  }
}

/**
 * Places one shipment on the lanes of its route, leg by leg. Returns the legs, or a reason string when it
 * cannot be planned (then nothing of it stays in the fleet).
 */
function placeShipment(catalog, fleet, shipment) {
  let route;
  try {
    route = bestRoute(catalog, shipment);
  } catch (err) {
    if (err instanceof TidelaneError && (err.code === 'NO_ROUTE' || err.code === 'NO_DEPARTURE')) return err.code;
    throw err;
  }
  if (!route.lanes.every((lane) => fitsEmptyVehicle(lane, shipment))) return 'TOO_LARGE';
  const placed = [];
  let ready = shipment.readyAt;
  for (const lane of route.lanes) {
    let found = null;
    for (const day of departures(catalog, lane, ready)) {
      const vehicle = fleet.vehicleFor(lane, day, shipment);
      if (vehicle) {
        found = { lane, vehicle, departDay: day, arriveDay: arrivalDay(catalog, lane, day) };
        break;
      }
    }
    if (!found) {
      for (const p of placed) p.vehicle.remove(shipment);
      return 'NO_CAPACITY';
    }
    found.vehicle.add(shipment);
    placed.push(found);
    ready = readyAfterArrival(found.arriveDay);
  }
  return placed;
}

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function plan(catalog, requests) {
  if (!Array.isArray(requests)) fail('INVALID_INPUT', 'plan takes a list of shipment requests');
  const shipments = requests.map((r) => normalizeShipment(catalog, r));
  const ids = new Set();
  for (const s of shipments) {
    if (ids.has(s.id)) fail('INVALID_SHIPMENT', `shipment id ${s.id} appears twice`);
    ids.add(s.id);
  }
  const fleet = new Fleet();
  const planned = {};
  const unplanned = [];
  for (const shipment of loadingOrder(shipments)) {
    const result = placeShipment(catalog, fleet, shipment);
    if (typeof result === 'string') {
      unplanned.push({ id: shipment.id, reason: result });
      continue;
    }
    planned[shipment.id] = {
      legs: result.map((p) => ({
        lane: p.lane.id,
        from: p.lane.from,
        to: p.lane.to,
        depart: formatDay(p.departDay),
        arrive: formatDay(p.arriveDay),
        vehicle: p.vehicle.number,
      })),
      eta: formatDay(result[result.length - 1].arriveDay),
    };
  }
  const loads = fleet
    .usedVehicles()
    .sort((a, b) => a.day - b.day || byText(a.lane.id, b.lane.id) || a.number - b.number)
    .map((v) => ({
      lane: v.lane.id,
      date: formatDay(v.day),
      vehicle: v.number,
      shipments: v.shipments.map((s) => s.id),
      kg: v.kg,
      litres: v.litres,
      positions: v.quarters / 4,
    }));
  return { loads, shipments: planned, unplanned };
}

module.exports = { plan };

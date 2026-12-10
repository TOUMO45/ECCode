'use strict';
// The catalog: every table, checked and indexed. Read-only; one catalog serves any number of calls.
const { fail } = require('../errors');
const { formatDay, monthKey } = require('../calendar/days');
const { DepotCalendar } = require('../calendar/workdays');
const { versionOn } = require('./tariffs');

class Catalog {
  constructor({ depots, holidays, vehicleTypes, lanes, tariffs, fuel, customers }) {
    this.depots = depots; // [depot], file order
    this.depotsByCode = new Map(depots.map((d) => [d.code, d]));
    this.calendars = new Map(depots.map((d) => [d.code, new DepotCalendar(d.code, holidays.get(d.code) || new Set())]));
    this.vehicleTypes = vehicleTypes;
    this.lanes = lanes; // [lane], file order
    this.lanesById = new Map(lanes.map((l) => [l.id, l]));
    this.lanesByOrigin = new Map();
    for (const lane of [...lanes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      if (!this.lanesByOrigin.has(lane.from)) this.lanesByOrigin.set(lane.from, []);
      this.lanesByOrigin.get(lane.from).push(lane);
    }
    this.tariffs = tariffs; // Map(lane id -> versions, oldest first)
    this.fuel = fuel; // Map('YYYY-MM' -> bp)
    this.customers = customers; // Map(id -> customer)
    Object.freeze(this);
  }

  depot(code) {
    return this.depotsByCode.get(code) || fail('UNKNOWN_DEPOT', `unknown depot ${JSON.stringify(code)}`);
  }

  hasDepot(code) {
    return this.depotsByCode.has(code);
  }

  calendar(code) {
    return this.calendars.get(code) || fail('UNKNOWN_DEPOT', `unknown depot ${JSON.stringify(code)}`);
  }

  lane(id) {
    return this.lanesById.get(id) || fail('UNKNOWN_LANE', `unknown lane ${JSON.stringify(id)}`);
  }

  /** Lanes leaving depot `code`, sorted by id. */
  lanesFrom(code) {
    return this.lanesByOrigin.get(code) || [];
  }

  /** The tariff version of lane `laneId` in force on `day`; NO_TARIFF when there is none. */
  tariff(laneId, day) {
    const version = versionOn(this.tariffs.get(laneId), day);
    return version || fail('NO_TARIFF', `no tariff for lane ${laneId} on ${formatDay(day)}`);
  }

  /** The fuel surcharge rate (bp) of the month `day` falls in; NO_FUEL_INDEX when the month is missing. */
  fuelRate(day) {
    const key = monthKey(day);
    const rate = this.fuel.get(key);
    return rate !== undefined ? rate : fail('NO_FUEL_INDEX', `no fuel index for ${key}`);
  }

  customer(id) {
    return this.customers.get(id) || fail('UNKNOWN_CUSTOMER', `unknown customer ${JSON.stringify(id)}`);
  }
}

module.exports = { Catalog };

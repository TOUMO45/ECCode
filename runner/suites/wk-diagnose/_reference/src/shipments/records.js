'use strict';
// Shipment records for invoicing (docs/invoicing.md): a request plus the legs it travelled and its
// promised and delivered days.
const { fail, withContext } = require('../errors');
const { parseDate } = require('../calendar/days');
const { normalizeShipment } = require('./normalize');

const invalid = (msg) => fail('INVALID_SHIPMENT', msg);

function dateField(record, name, { required }) {
  const value = record[name];
  if (value === undefined || value === null) {
    if (required) invalid(`${name} is required`);
    return null;
  }
  try {
    return parseDate(value, name);
  } catch (err) {
    return invalid(err.message);
  }
}

/** record.legs -> [{ lane, departDay }], checked: real lanes, from `from` to `to`, days not going back. */
function normalizeLegs(catalog, record) {
  const legs = record.legs;
  if (!Array.isArray(legs) || legs.length === 0) invalid('legs must be a non-empty list');
  let at = record.from;
  let lastDay = -Infinity;
  const out = legs.map((leg, i) => {
    if (!leg || typeof leg !== 'object') invalid(`legs[${i}] must be an object`);
    const lane = catalog.lane(leg.lane);
    if (lane.from !== at) invalid(`legs[${i}] (${lane.id}) does not leave from ${at}`);
    const departDay = dateField(leg, 'depart', { required: true });
    if (departDay < lastDay) invalid(`legs[${i}] departs before the leg before it`);
    at = lane.to;
    lastDay = departDay;
    return { lane, departDay };
  });
  if (at !== record.to) invalid(`legs end at ${at}, not at ${record.to}`);
  return out;
}

/** The delivered day of a record (day number), or null when it has none. INVALID_SHIPMENT when malformed. */
function deliveredDayOf(record) {
  return withContext(`shipment ${record && record.id}`, () => dateField(record, 'delivered', { required: false }));
}

/** A full record: { shipment, legs, promisedDay, deliveredDay }. */
function normalizeRecord(catalog, record) {
  const shipment = normalizeShipment(catalog, record);
  return withContext(`shipment ${shipment.id}`, () => ({
    shipment,
    legs: normalizeLegs(catalog, record),
    promisedDay: dateField(record, 'promised', { required: false }),
    deliveredDay: dateField(record, 'delivered', { required: true }),
  }));
}

module.exports = { normalizeRecord, normalizeLegs, deliveredDayOf };

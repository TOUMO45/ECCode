'use strict';
// A shipment request -> a checked, measured shipment (docs/units.md, docs/dangerous-goods.md).
const { fail, withContext } = require('../errors');
const { parseStamp } = require('../calendar/clock');
const { parseDims, parseWeight } = require('../units/parse');
const { measure } = require('../units/measure');
const { classOf } = require('../dg/classes');
const { conflictWithin } = require('../dg/segregation');
const { isAccessorial } = require('../pricing/accessorials');

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const SERVICES = ['standard', 'express'];
const MAX_COUNT = 999;

const invalid = (msg) => fail('INVALID_SHIPMENT', msg);

function normalizeLine(raw, where) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) invalid(`${where} must be an object`);
  if (!Number.isInteger(raw.count) || raw.count < 1 || raw.count > MAX_COUNT) invalid(`${where}.count must be a whole number from 1 to ${MAX_COUNT}, got ${JSON.stringify(raw.count)}`);
  const dims = withContext(`${where}.dims`, () => parseDims(raw.dims));
  const grams = withContext(`${where}.weight`, () => parseWeight(raw.weight));
  if (raw.stackable !== undefined && typeof raw.stackable !== 'boolean') invalid(`${where}.stackable must be true or false`);
  let dg = null;
  if (raw.dg !== undefined && raw.dg !== null) {
    dg = classOf(raw.dg);
    if (!dg) invalid(`${where}.dg ${JSON.stringify(raw.dg)} is not a dangerous goods class we accept`);
  }
  return { count: raw.count, dims, grams, stackable: raw.stackable !== false, dg };
}

function normalizeAccessorials(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) invalid('accessorials must be a list');
  const seen = new Set();
  for (const code of list) {
    if (!isAccessorial(code)) invalid(`unknown accessorial ${JSON.stringify(code)}`);
    if (seen.has(code)) invalid(`accessorial ${code} given twice`);
    seen.add(code);
  }
  return [...list];
}

/**
 * Checks and measures a request. Returns a frozen shipment:
 * { id, customer, from, to, ready, readyAt: {day, minutes}, service, accessorials, lines, dgClasses,
 *   grossKg, litres, volumetricKg, chargeableKg, quarters, request }
 */
function normalizeShipment(catalog, request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) invalid('a shipment must be an object');
  const id = request.id;
  if (typeof id !== 'string' || !ID_RE.test(id)) invalid(`shipment id must be 1-40 letters, digits, '.', '_' or '-', got ${JSON.stringify(id)}`);
  return withContext(`shipment ${id}`, () => {
    catalog.customer(request.customer);
    catalog.depot(request.from);
    catalog.depot(request.to);
    if (request.from === request.to) invalid('from and to must be different depots');
    let readyAt;
    try {
      readyAt = parseStamp(request.ready, 'ready');
    } catch (err) {
      invalid(err.message);
    }
    const service = request.service === undefined ? 'standard' : request.service;
    if (!SERVICES.includes(service)) invalid(`service must be standard or express, got ${JSON.stringify(service)}`);
    if (!Array.isArray(request.pieces) || request.pieces.length === 0) invalid('pieces must be a non-empty list');
    const lines = request.pieces.map((raw, i) => normalizeLine(raw, `pieces[${i}]`));
    const dgClasses = [...new Set(lines.map((l) => l.dg).filter(Boolean))];
    const conflict = conflictWithin(dgClasses);
    if (conflict) fail('DG_CONFLICT', `classes ${conflict[0]} and ${conflict[1]} may not travel together`);
    const accessorials = normalizeAccessorials(request.accessorials);
    return Object.freeze({
      id,
      customer: request.customer,
      from: request.from,
      to: request.to,
      ready: request.ready,
      readyAt,
      service,
      accessorials,
      lines,
      dgClasses,
      ...measure(lines),
      request,
    });
  });
}

/** The API view of a normalized shipment (docs/api.md). */
function publicShipment(shipment) {
  const { request, readyAt, lines, ...rest } = shipment;
  return { ...request, ...rest, accessorials: [...rest.accessorials], dgClasses: [...rest.dgClasses] };
}

module.exports = { normalizeShipment, publicShipment };

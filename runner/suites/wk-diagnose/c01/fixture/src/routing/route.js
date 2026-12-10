'use strict';
// Choosing a route (docs/routing.md): earliest ETA, then fewer lanes, then fewer km, then the depot codes.
const { fail } = require('../errors');
const { formatDay } = require('../calendar/days');
const { normalizeShipment } = require('../shipments/normalize');
const { simplePaths, pathKey } = require('./graph');
const { scheduleCapacityFree } = require('./schedule');

function compareCandidates(a, b) {
  return a.eta - b.eta || a.legs.length - b.legs.length || a.km - b.km || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

/**
 * The best route of a normalized shipment from its ready time, without capacity.
 * -> { lanes, legs: [{ lane, departDay, arriveDay }], eta, km, key }
 */
function bestRoute(catalog, shipment) {
  const paths = simplePaths(catalog, shipment.from, shipment.to);
  if (paths.length === 0) fail('NO_ROUTE', `no route from ${shipment.from} to ${shipment.to}`);
  const candidates = [];
  for (const lanes of paths) {
    const legs = scheduleCapacityFree(catalog, lanes, shipment.readyAt);
    if (!legs) continue;
    candidates.push({
      lanes,
      legs,
      eta: legs[legs.length - 1].arriveDay,
      km: lanes.reduce((s, l) => s + l.km, 0),
      key: pathKey(lanes),
    });
  }
  if (candidates.length === 0) fail('NO_DEPARTURE', `no departure within the planning window from ${shipment.from} to ${shipment.to}`);
  candidates.sort(compareCandidates);
  return candidates[0];
}

function publicRouteLeg(leg) {
  return { lane: leg.lane.id, from: leg.lane.from, to: leg.lane.to, depart: formatDay(leg.departDay), arrive: formatDay(leg.arriveDay) };
}

/** The API's route(catalog, request) (docs/api.md). */
function route(catalog, request) {
  const shipment = normalizeShipment(catalog, request);
  const best = bestRoute(catalog, shipment);
  return { legs: best.legs.map(publicRouteLeg), eta: formatDay(best.eta), km: best.km };
}

module.exports = { bestRoute, route, publicRouteLeg, compareCandidates };

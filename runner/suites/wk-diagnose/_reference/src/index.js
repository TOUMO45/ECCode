'use strict';
// The library API (docs/api.md).
const { TidelaneError, fail } = require('./errors');
const { buildCatalog, loadCatalog } = require('./catalog/load');
const { normalizeShipment, publicShipment } = require('./shipments/normalize');
const { route } = require('./routing/route');
const { plan } = require('./consolidation/plan');
const { quote } = require('./pricing/quote');
const { invoice } = require('./invoicing/invoice');
const { classOf } = require('./dg/classes');
const { compatible } = require('./dg/segregation');

function depotCalendar(catalog, code) {
  return catalog.calendar(code).publicView();
}

function dgCompatible(a, b) {
  const ca = classOf(a);
  const cb = classOf(b);
  if (!ca) fail('INVALID_INPUT', `unknown dangerous goods class ${JSON.stringify(a)}`);
  if (!cb) fail('INVALID_INPUT', `unknown dangerous goods class ${JSON.stringify(b)}`);
  return compatible(ca, cb);
}

module.exports = {
  TidelaneError,
  loadCatalog,
  buildCatalog,
  normalizeShipment: (catalog, request) => publicShipment(normalizeShipment(catalog, request)),
  route,
  plan,
  quote,
  invoice,
  depotCalendar,
  dgCompatible,
};

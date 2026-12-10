'use strict';
// Quotes (docs/pricing.md): route a request, then price it on that route.
const { percentOf } = require('../money/arith');
const { formatDay } = require('../calendar/days');
const { normalizeShipment } = require('../shipments/normalize');
const { bestRoute } = require('../routing/route');
const { priceShipment, publicLeg } = require('./freight');

function quote(catalog, request) {
  const shipment = normalizeShipment(catalog, request);
  const route = bestRoute(catalog, shipment);
  const price = priceShipment(catalog, shipment, route.legs);
  const vat = percentOf(price.net, price.vatRate);
  return {
    id: shipment.id,
    customer: shipment.customer,
    from: shipment.from,
    to: shipment.to,
    service: shipment.service,
    legs: price.legs.map(publicLeg),
    eta: formatDay(route.eta),
    chargeableKg: shipment.chargeableKg,
    freight: price.freight,
    fuelRate: price.fuelRate,
    fuel: price.fuel,
    accessorials: price.accessorials,
    net: price.net,
    vatRate: price.vatRate,
    vat,
    total: price.net + vat,
  };
}

module.exports = { quote };

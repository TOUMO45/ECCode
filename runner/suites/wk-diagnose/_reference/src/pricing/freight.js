'use strict';
// Freight (docs/pricing.md): each leg priced with its lane's tariff version on its departure day; the
// freight is the sum of the legs, times 150% for express.
const { mulDivRound, percentOf, sumCents } = require('../money/arith');
const { formatDay } = require('../calendar/days');
const { accessorialCharges } = require('./accessorials');
const { vatRateFor } = require('./vat');

const EXPRESS_PERCENT = 150;

/** The band of a tariff version for a chargeable weight: the first whose upToKg is at least the weight. */
function bandFor(version, chargeableKg) {
  return version.bands.find((b) => b.upToKg === null || chargeableKg <= b.upToKg);
}

/** One leg's charge: weight x per100Kg / 100, rounded, never below the version's minimum. */
function legCharge(version, chargeableKg) {
  const band = bandFor(version, chargeableKg);
  const amount = mulDivRound(chargeableKg, band.per100Kg, 100);
  return Math.max(amount, version.minimum);
}

/**
 * legs: [{ lane, departDay, ... }] (lane objects from the catalog).
 * -> { legs: [{ ...leg, tariffFrom, charge }], freight }
 */
function freightFor(catalog, shipment, legs) {
  const priced = legs.map((leg) => {
    const version = catalog.tariff(leg.lane.id, leg.departDay);
    return { ...leg, tariffFrom: version.validFrom, charge: legCharge(version, shipment.chargeableKg) };
  });
  let freight = sumCents(priced.map((l) => l.charge));
  if (shipment.service === 'express') freight = mulDivRound(freight, EXPRESS_PERCENT, 100);
  return { legs: priced, freight };
}

/**
 * Every charge of a shipment travelling on `legs` (see freightFor), without VAT amounts: those are
 * computed per quote or per invoice. -> { legs, freight, fuelRate, fuel, accessorials, net, vatRate }
 */
function priceShipment(catalog, shipment, legs) {
  const { legs: priced, freight } = freightFor(catalog, shipment, legs);
  const fuelRate = catalog.fuelRate(legs[0].departDay);
  const fuel = percentOf(freight, fuelRate);
  const accessorials = accessorialCharges(shipment.accessorials);
  const net = sumCents([freight, fuel, ...accessorials.map((a) => a.amount)]);
  return { legs: priced, freight, fuelRate, fuel, accessorials, net, vatRate: vatRateFor(catalog, shipment) };
}

/** A priced leg as the API shows it. */
function publicLeg(leg) {
  return {
    lane: leg.lane.id,
    from: leg.lane.from,
    to: leg.lane.to,
    depart: formatDay(leg.departDay),
    ...(leg.arriveDay !== undefined ? { arrive: formatDay(leg.arriveDay) } : {}),
    tariffFrom: leg.tariffFrom,
    charge: leg.charge,
  };
}

module.exports = { bandFor, legCharge, freightFor, priceShipment, publicLeg, EXPRESS_PERCENT };

'use strict';
// The lines of one shipment record on an invoice (docs/invoicing.md).
const { formatRate } = require('../money/format');
const { priceShipment } = require('../pricing/freight');
const { LABELS } = require('../pricing/accessorials');
const { lateCredit } = require('./credits');

/** -> [{ shipment, kind, code?, description, amount, vatRate }] */
function recordLines(catalog, record) {
  const { shipment, legs } = record;
  const price = priceShipment(catalog, shipment, legs);
  const base = { shipment: shipment.id };
  const vatRate = price.vatRate;
  const route = legs.map((l) => l.lane.id).join(', ');
  const lines = [
    { ...base, kind: 'freight', description: `Freight ${route}${shipment.service === 'express' ? ' (express)' : ''}`, amount: price.freight, vatRate },
    { ...base, kind: 'fuel', description: `Fuel surcharge ${formatRate(price.fuelRate)}`, amount: price.fuel, vatRate },
  ];
  for (const a of price.accessorials) {
    lines.push({ ...base, kind: 'accessorial', code: a.code, description: LABELS[a.code], amount: a.amount, vatRate });
  }
  const credit = lateCredit(catalog, record, price.freight);
  if (credit) {
    lines.push({ ...base, kind: 'credit', description: `Late delivery credit (${credit.days} working day${credit.days === 1 ? '' : 's'}, ${credit.percent}%)`, amount: credit.amount, vatRate });
  }
  return lines;
}

module.exports = { recordLines };

'use strict';
// Late-delivery credits (docs/invoicing.md): 10% of the freight per working day late at the destination
// depot, at most 50%, as a negative amount.
const { percentOf, percentToBp } = require('../money/arith');

const PERCENT_PER_DAY = 10;
const MAX_PERCENT = 50;

/**
 * The credit of a record, or null when there is none.
 * -> { days, percent, amount } with amount < 0.
 */
function lateCredit(catalog, record, freight) {
  const { shipment, promisedDay, deliveredDay } = record;
  if (promisedDay === null || deliveredDay <= promisedDay) return null;
  const days = catalog.calendar(shipment.to).workingDaysBetween(promisedDay, deliveredDay);
  if (days === 0) return null;
  const percent = Math.min(days * PERCENT_PER_DAY, MAX_PERCENT);
  const amount = percentOf(-freight, percentToBp(percent));
  return amount === 0 ? null : { days, percent, amount };
}

module.exports = { lateCredit, PERCENT_PER_DAY, MAX_PERCENT };

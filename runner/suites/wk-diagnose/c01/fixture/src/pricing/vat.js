'use strict';
// VAT (docs/pricing.md): the standard rate of the origin country, or 0% (reverse charge) for a
// cross-border shipment of a customer with a VAT number.

const VAT_RATES = Object.freeze({ PT: 2300, ES: 2100 });

/** The VAT rate (bp) of a normalized shipment. */
function vatRateFor(catalog, shipment) {
  const from = catalog.depot(shipment.from);
  const to = catalog.depot(shipment.to);
  const customer = catalog.customer(shipment.customer);
  if (from.country !== to.country && customer.vatNumber) return 0;
  return VAT_RATES[from.country];
}

module.exports = { VAT_RATES, vatRateFor };

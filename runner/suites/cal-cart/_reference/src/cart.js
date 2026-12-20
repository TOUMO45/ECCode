'use strict';
// A shopping cart and its totals. See docs/RULES.md.
const { percentOff, freeItems } = require('./discounts');
const { rateFor, taxCents } = require('./tax');

const SHIPPING = 499;
const FREE_SHIPPING_FROM = 5000;
const CODES = [undefined, null, 'TENOFF', 'B2G1'];

/** The discount of one line under a code. */
function lineDiscount(code, gross, qty, unitCents) {
  if (code === 'TENOFF') return percentOff(gross, 10);
  if (code === 'B2G1') return freeItems(qty, 2, 1) * unitCents;
  return 0;
}

/** An empty cart for a region ("north" or "south"), priced from a catalog. */
function createCart(catalog, { region }) {
  rateFor(region, 'books'); // throws for an unknown region
  const items = []; // { sku, qty }, in the order the skus were first added
  const view = ({ sku, qty }) => {
    const unitCents = catalog.price(sku);
    return { sku, qty, unitCents, amountCents: unitCents * qty };
  };

  return {
    add(sku, qty) {
      catalog.price(sku); // throws for an unknown sku
      if (!Number.isInteger(qty) || qty < 1) throw new RangeError('qty must be a whole number of 1 or more');
      const line = items.find((l) => l.sku === sku);
      if (line) line.qty += qty;
      else items.push({ sku, qty });
    },

    remove(sku) {
      const i = items.findIndex((l) => l.sku === sku);
      if (i !== -1) items.splice(i, 1);
    },

    lines() {
      return items.map(view);
    },

    totals({ code } = {}) {
      if (!CODES.includes(code)) throw new Error(`unknown code: ${code}`);
      let subtotal = 0;
      let discount = 0;
      let tax = 0;
      for (const { sku, qty } of items) {
        const unitCents = catalog.price(sku);
        const gross = unitCents * qty;
        const off = lineDiscount(code, gross, qty, unitCents);
        subtotal += gross;
        discount += off;
        tax += taxCents(gross - off, rateFor(region, catalog.category(sku)));
      }
      const shipping = subtotal - discount >= FREE_SHIPPING_FROM ? 0 : SHIPPING;
      return { subtotal, discount, shipping, tax, total: subtotal - discount + shipping + tax };
    },
  };
}

module.exports = { createCart };

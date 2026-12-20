'use strict';
// Sales tax. Rates are percents. See docs/RULES.md.

const RATES = {
  north: { books: 5, other: 20 },
  south: { books: 0, other: 10 },
};

/** The tax rate in a region for a product category. Throws for an unknown region. */
function rateFor(region, category) {
  if (!Object.hasOwn(RATES, region)) throw new Error(`unknown region: ${region}`);
  const rates = RATES[region];
  return category === 'books' ? rates.books : rates.other;
}

/** Tax at `rate` percent of cents, rounded to whole cents, half up. */
function taxCents(cents, rate) {
  return Math.floor((cents * rate + 50) / 100);
}

module.exports = { rateFor, taxCents };

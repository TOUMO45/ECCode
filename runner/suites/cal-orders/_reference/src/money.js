'use strict';
// Money helpers. Amounts are integer cents everywhere.

/** Writes integer cents as units, a point and two digits: 1205 -> "12.05", -250 -> "-2.50". */
function formatCents(n) {
  if (!Number.isInteger(n)) throw new TypeError('formatCents takes an integer number of cents');
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const units = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, '0');
  return `${sign}${units}.${cents}`;
}

/** The amount of one order line. */
function lineTotal(unitCents, qty) {
  return unitCents * qty;
}

/** The sum of a list of amounts. */
function sumCents(list) {
  return list.reduce((total, n) => total + n, 0);
}

module.exports = { formatCents, lineTotal, sumCents };

'use strict';
// Discounts. Amounts are whole cents. See docs/RULES.md.

/** pct percent of cents, rounded to whole cents, half up: 10% of 1995 is 200. */
function percentOff(cents, pct) {
  return Math.floor((cents * pct + 50) / 100);
}

/** How many of qty items of one sku are free under "buy `buy`, get `get` free". */
function freeItems(qty, buy, get) {
  return Math.floor(qty / (buy + get)) * get;
}

module.exports = { percentOff, freeItems };

'use strict';
// tillsum: pricing rules for a shopping cart. docs/RULES.md is the contract.
const { createCatalog } = require('./src/catalog');
const { createCart } = require('./src/cart');
const { percentOff, freeItems } = require('./src/discounts');
const { rateFor, taxCents } = require('./src/tax');

module.exports = { createCatalog, createCart, percentOff, freeItems, rateFor, taxCents };

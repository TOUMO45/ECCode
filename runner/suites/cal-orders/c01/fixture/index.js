'use strict';
// orderdesk: the order API of a small online shop. docs/RULES.md is the contract.
const { createStore } = require('./src/store');
const { createHandlers } = require('./src/handlers');
const { formatCents, lineTotal, sumCents } = require('./src/money');
const { isSku, isQuantity, isAddress } = require('./src/rules');

module.exports = { createStore, createHandlers, formatCents, lineTotal, sumCents, isSku, isQuantity, isAddress };

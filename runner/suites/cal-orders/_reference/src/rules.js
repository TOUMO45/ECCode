'use strict';
// Checks for values that come from clients. Each returns true or false and never throws.

const SKU = /^[A-Z]{3}-\d{3}$/;

/** A SKU is three capital letters, a hyphen and three digits, like "TEA-001". */
function isSku(s) {
  return typeof s === 'string' && SKU.test(s);
}

/** A quantity is a whole number from 1 to 99. */
function isQuantity(n) {
  return Number.isInteger(n) && n >= 1 && n <= 99;
}

const filled = (v) => typeof v === 'string' && v.trim() !== '';

/** An address has a street, a city and a zip, each a non-empty string. */
function isAddress(a) {
  return a !== null && typeof a === 'object' && filled(a.street) && filled(a.city) && filled(a.zip);
}

module.exports = { isSku, isQuantity, isAddress };

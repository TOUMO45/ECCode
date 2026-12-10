'use strict';
// Unit factors (docs/units.md). Lengths go to millimetres, weights to grams.

const MM_PER = Object.freeze({ mm: 1, cm: 10, m: 1000, in: 25.4 });
const GRAMS_PER = Object.freeze({ kg: 1000, lb: 453.59237, lbs: 453.59237 });

/** A length in `unit` -> whole millimetres (nearest). */
function toMillimetres(value, unit) {
  const f = MM_PER[unit];
  if (f === undefined) throw new TypeError(`unknown length unit ${unit}`);
  return Math.round(value * f);
}

/** A weight in `unit` -> whole grams (nearest). */
function toGrams(value, unit) {
  const f = GRAMS_PER[unit];
  if (f === undefined) throw new TypeError(`unknown weight unit ${unit}`);
  return Math.round(value * f);
}

/** grams -> kilograms rounded up to a whole kilogram. */
function gramsToKgUp(grams) {
  return Math.floor((grams + 999) / 1000);
}

/** mm3 -> litres, nearest, a half litre up. */
function cubicMmToLitres(mm3) {
  return Math.floor((mm3 + 500000) / 1000000);
}

module.exports = { MM_PER, GRAMS_PER, toMillimetres, toGrams, gramsToKgUp, cubicMmToLitres };

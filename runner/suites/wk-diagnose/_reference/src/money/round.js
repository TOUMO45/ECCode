'use strict';
// Decimal rounding helpers for numbers that are not cents (shown quantities, report percentages).
// Amounts of money never go through these: they are integers, see arith.js.

/** Rounds x to `digits` decimals, halves to even (banker's rounding), as the 2025 statements did. */
function roundHalfEven(x, digits = 0) {
  const f = 10 ** digits;
  const y = x * f;
  const r = Math.round(y);
  const isHalf = Math.abs(y % 1) === 0.5;
  const v = isHalf ? (r % 2 === 0 ? r : r - 1) : r;
  return v / f;
}

/** Rounds x to `digits` decimals, halves up. Shown quantities only (positions in a plan, m3 in reports). */
function roundTo(x, digits = 0) {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}

module.exports = { roundHalfEven, roundTo };

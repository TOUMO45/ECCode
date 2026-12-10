'use strict';
// Integer cents arithmetic. Amounts are integers (cents); rates are integers (basis points, 1 bp = 0.01%).
// Rule (docs/overview.md): a computed amount is rounded to the nearest cent, halves away from zero.

const BP_PER_UNIT = 10000;

function assertCents(value, what = 'amount') {
  if (!Number.isSafeInteger(value)) throw new TypeError(`${what} must be a whole number of cents, got ${value}`);
  return value;
}

/**
 * round(a * b / d) for integers a, b and a positive integer d, halves away from zero, without floating-point
 * error (the product stays far below 2^53 for any amount we handle).
 */
function mulDivRound(a, b, d) {
  assertCents(a, 'a');
  assertCents(b, 'b');
  if (!Number.isSafeInteger(d) || d <= 0) throw new TypeError(`divisor must be a positive integer, got ${d}`);
  const n = a * b;
  const sign = n < 0 ? -1 : 1;
  const abs = Math.abs(n);
  const q = Math.floor(abs / d);
  const r = abs - q * d;
  const v = 2 * r >= d ? q + 1 : q;
  return sign * v || 0; // never -0
}

/** `cents` times a rate in basis points, rounded. percentOf(12345, 1000) is 10% of 123.45 = 1235 (12.35). */
function percentOf(cents, basisPoints) {
  return mulDivRound(cents, basisPoints, BP_PER_UNIT);
}

/** Sum of a list of amounts. */
function sumCents(list) {
  let total = 0;
  for (const v of list) total += assertCents(v);
  return assertCents(total, 'sum');
}

/** Percent (a whole number such as 30) to basis points. */
function percentToBp(percent) {
  return Math.round(percent * 100);
}

module.exports = { mulDivRound, percentOf, sumCents, assertCents, percentToBp, BP_PER_UNIT };

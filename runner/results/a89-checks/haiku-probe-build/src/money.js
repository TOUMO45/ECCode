'use strict';

// Decimal places per currency. Amounts are stored in minor units.
const DECIMALS = Object.freeze({ USD: 2, EUR: 2, GBP: 2, JPY: 0 });
const CURRENCIES = Object.freeze(Object.keys(DECIMALS));
const MAX_AMOUNT = 1000000000000;

// Units of the target currency for one unit of the source, exactly as written.
const RATES = Object.freeze({
  USD: { EUR: '0.9150', GBP: '0.7860', JPY: '151.40' },
  EUR: { USD: '1.0930', GBP: '0.8590', JPY: '165.45' },
  GBP: { USD: '1.2720', EUR: '1.1640', JPY: '192.60' },
  JPY: { USD: '0.006605', EUR: '0.006044', GBP: '0.005192' },
});

function isCurrency(value) {
  return typeof value === 'string' && CURRENCIES.includes(value);
}

// Rounds num/den (both BigInt, num >= 0, den > 0) to an integer, half to even.
function roundHalfEven(num, den) {
  const q = num / den;
  const twice = 2n * (num % den);
  if (twice > den) return q + 1n;
  if (twice === den) return q % 2n === 0n ? q : q + 1n;
  return q;
}

// convertedAmount = amount x rate x 10^(decimals(to) - decimals(from)), computed exactly.
function convert(amount, from, to) {
  const text = RATES[from][to];
  const [whole, frac = ''] = text.split('.');
  const n = BigInt(whole + frac); // rate = n / 10^k
  const k = frac.length;
  const e = (DECIMALS[to] - DECIMALS[from]) - k;
  let num = BigInt(amount) * n;
  let den = 1n;
  if (e >= 0) num *= 10n ** BigInt(e);
  else den = 10n ** BigInt(-e);
  return Number(roundHalfEven(num, den));
}

// 1% of the amount, half to even, and at least 1.
function feeFor(amount) {
  return Math.max(1, Number(roundHalfEven(BigInt(amount), 100n)));
}

module.exports = { DECIMALS, CURRENCIES, MAX_AMOUNT, RATES, isCurrency, convert, feeFor };

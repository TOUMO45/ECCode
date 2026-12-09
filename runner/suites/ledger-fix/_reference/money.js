'use strict';
// Currencies, exchange rates and exact half-to-even arithmetic (feature 11).

const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY'];
const DECIMALS = { USD: 2, EUR: 2, GBP: 2, JPY: 0 };

// Units of the target currency for one unit of the source currency,
// kept as the exact strings of the brief's table.
const RATES = {
  USD: { EUR: '0.9150', GBP: '0.7860', JPY: '151.40' },
  EUR: { USD: '1.0930', GBP: '0.8590', JPY: '165.45' },
  GBP: { USD: '1.2720', EUR: '1.1640', JPY: '192.60' },
  JPY: { USD: '0.006605', EUR: '0.006044', GBP: '0.005192' },
};

// "0.9150" -> { units: 9150n, scale: 4 }, so rate = units / 10^scale.
function parseDecimal(text) {
  const [whole, frac = ''] = text.split('.');
  return { units: BigInt(whole + frac), scale: frac.length };
}

// Round num / den (num >= 0, den > 0, both BigInt) to an integer, half to even.
function divHalfEven(num, den) {
  const q = num / den;
  const twice = (num % den) * 2n;
  if (twice > den) return q + 1n;
  if (twice < den) return q;
  return q % 2n === 0n ? q : q + 1n;
}

// convertedAmount = amount x rate x 10^(decimals of target - decimals of source),
// rounded half to even, computed exactly.
function convert(amount, source, target) {
  const rate = RATES[source][target];
  const { units, scale } = parseDecimal(rate);
  const shift = DECIMALS[target] - DECIMALS[source];
  let num = BigInt(amount) * units;
  let den = 10n ** BigInt(scale);
  if (shift >= 0) num *= 10n ** BigInt(shift);
  else den *= 10n ** BigInt(-shift);
  return { rate, convertedAmount: Number(divHalfEven(num, den)) };
}

// fee = 1% of the amount, rounded half to even, at least 1.
function exchangeFee(amount) {
  const fee = Number(divHalfEven(BigInt(amount), 100n));
  return Math.max(fee, 1);
}

module.exports = { CURRENCIES, DECIMALS, RATES, convert, exchangeFee, divHalfEven };

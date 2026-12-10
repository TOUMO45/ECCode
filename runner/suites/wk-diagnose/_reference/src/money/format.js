'use strict';
// Formatting amounts and rates for people (text and CSV reports). The API itself returns integer cents.

/** 123456 -> "1,234.56"; -1235 -> "-12.35". `grouping: false` drops the thousands separator. */
function formatCents(cents, { grouping = true } = {}) {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const units = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  let whole = String(units);
  if (grouping) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${whole}.${rest}`;
}

/** 2300 -> "23%"; 1325 -> "13.25%"; 0 -> "0%". */
function formatRate(basisPoints) {
  const whole = Math.trunc(basisPoints / 100);
  const frac = Math.abs(basisPoints % 100);
  if (frac === 0) return `${whole}%`;
  return `${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}%`;
}

/** "1,234.56" or "1234.56" or "-0.5" -> cents. Used when reading amounts typed by people. */
function parseAmount(text) {
  const m = /^\s*(-)?(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?\s*$/.exec(String(text));
  if (!m) throw new TypeError(`not an amount: ${JSON.stringify(text)}`);
  const units = Number(m[2].replace(/,/g, ''));
  const cents = Number((m[3] || '').padEnd(2, '0'));
  const v = units * 100 + cents;
  return m[1] ? -v : v;
}

module.exports = { formatCents, formatRate, parseAmount };

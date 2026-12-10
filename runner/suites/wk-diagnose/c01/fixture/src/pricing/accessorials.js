'use strict';
// Accessorial services and their flat fees in cents (docs/pricing.md).

const FEES = Object.freeze({
  'tail-lift': 3500,
  residential: 2250,
  appointment: 1500,
});

const LABELS = Object.freeze({
  'tail-lift': 'Tail lift',
  residential: 'Residential delivery',
  appointment: 'Delivery by appointment',
});

function isAccessorial(code) {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(FEES, code);
}

/** codes -> [{ code, amount }], in the given order. The codes are already checked. */
function accessorialCharges(codes) {
  return codes.map((code) => ({ code, amount: FEES[code] }));
}

module.exports = { FEES, LABELS, isAccessorial, accessorialCharges };

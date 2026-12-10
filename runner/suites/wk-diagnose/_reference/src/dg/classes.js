'use strict';
// Dangerous goods classes we accept (docs/dangerous-goods.md).

const CLASSES = Object.freeze({
  '2.1': 'flammable gas',
  '2.2': 'non-flammable, non-toxic gas',
  '2.3': 'toxic gas',
  3: 'flammable liquid',
  4.1: 'flammable solid',
  4.2: 'spontaneously combustible',
  4.3: 'dangerous when wet',
  5.1: 'oxidizer',
  5.2: 'organic peroxide',
  6.1: 'toxic substance',
  8: 'corrosive',
  9: 'miscellaneous',
});

/**
 * '5.1', 5.1, '3', 3 -> the class as a string ('5.1', '3'); null for anything we do not accept.
 * Numbers go through String(): 5.1 -> '5.1', 3 -> '3'. '3.0' and '05.1' are not accepted.
 */
function classOf(value) {
  const key = typeof value === 'number' ? String(value) : value;
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(CLASSES, key) ? key : null;
}

function describe(cls) {
  return CLASSES[cls] || 'unknown';
}

module.exports = { CLASSES, classOf, describe };

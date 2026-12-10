'use strict';
// May two lots of dangerous goods share a vehicle? (docs/dangerous-goods.md)
const { INCOMPATIBLE } = require('./table');

/** true when class a and class b may travel together. Both are class strings ('3', '5.1'). */
function compatible(a, b) {
  const banned = INCOMPATIBLE.get(a);
  return !(banned && banned.has(b));
}

/** true when no class in `as` is incompatible with a class in `bs`. Goods without a class: empty lists. */
function canShare(as, bs) {
  for (const a of as) {
    for (const b of bs) {
      if (!compatible(a, b)) return false;
    }
  }
  return true;
}

/** The first incompatible pair within one list of classes, as [a, b], or null. */
function conflictWithin(classes) {
  for (let i = 0; i < classes.length; i++) {
    for (let j = i + 1; j < classes.length; j++) {
      if (!compatible(classes[i], classes[j])) return [classes[i], classes[j]];
    }
  }
  return null;
}

module.exports = { compatible, canShare, conflictWithin };

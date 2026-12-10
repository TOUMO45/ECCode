'use strict';
// The segregation table (docs/dangerous-goods.md), written once per pair: each class lists the classes
// after it that it may not travel with. symmetric() fills in the other direction, so that a lookup works
// whichever class comes first.

const ROWS = Object.freeze({
  '2.1': ['2.3', '5.1', '5.2'],
  '2.3': ['3'],
  3: ['5.1', '5.2'],
  4.1: ['5.1', '5.2'],
  4.2: ['5.1', '5.2', '8'],
  4.3: ['5.1', '8'],
});

/** { a: [b, ...] } -> the same relation in both directions, as Map(class -> Set(classes)). */
function symmetric(rows) {
  const out = new Map(Object.entries(rows).map(([a, list]) => [a, new Set(list)]));
  for (const [a, list] of Object.entries(rows)) {
    for (const b of list) {
      if (!out.has(b)) out.set(b, new Set());
      out.get(b).add(a);
    }
  }
  return out;
}

const INCOMPATIBLE = symmetric(ROWS);

module.exports = { ROWS, INCOMPATIBLE, symmetric };

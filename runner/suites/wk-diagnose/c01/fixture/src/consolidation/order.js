'use strict';
// Loading order (docs/consolidation.md): express first, then earlier ready time, then id.
const { compareStamps } = require('../calendar/clock');

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function compareLoadingOrder(a, b) {
  const ea = a.service === 'express' ? 0 : 1;
  const eb = b.service === 'express' ? 0 : 1;
  return ea - eb || compareStamps(a.readyAt, b.readyAt) || byText(a.id, b.id);
}

function loadingOrder(shipments) {
  return [...shipments].sort(compareLoadingOrder);
}

module.exports = { loadingOrder, compareLoadingOrder };

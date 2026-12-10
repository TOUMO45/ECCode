'use strict';
// Monthly invoices (docs/invoicing.md).
const { fail } = require('../errors');
const { formatDay, monthRange } = require('../calendar/days');
const { percentOf, sumCents } = require('../money/arith');
const { normalizeRecord, deliveredDayOf } = require('../shipments/records');
const { recordLines } = require('./lines');

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The records of `customerId` delivered between first and last (both included), normalized and sorted. */
function recordsOfMonth(catalog, shipments, customerId, { first, last }) {
  const out = [];
  for (const record of shipments) {
    if (!record || typeof record !== 'object' || record.customer !== customerId) continue;
    const day = deliveredDayOf(record);
    if (day === null || day < first || day > last) continue;
    out.push(normalizeRecord(catalog, record));
  }
  const ids = new Set();
  for (const r of out) {
    if (ids.has(r.shipment.id)) fail('INVALID_SHIPMENT', `shipment ${r.shipment.id} appears twice on the invoice`);
    ids.add(r.shipment.id);
  }
  return out.sort((a, b) => a.deliveredDay - b.deliveredDay || byText(a.shipment.id, b.shipment.id));
}

/** Lines grouped by VAT rate, highest rate first: [{ rate, net, vat }]. */
function vatGroups(lines) {
  const byRate = new Map();
  for (const line of lines) byRate.set(line.vatRate, (byRate.get(line.vatRate) || 0) + line.amount);
  return [...byRate.entries()].sort((a, b) => b[0] - a[0]).map(([rate, net]) => ({ rate, net, vat: percentOf(net, rate) }));
}

function invoice(catalog, request) {
  if (!request || typeof request !== 'object') fail('INVALID_INPUT', 'invoice takes { customer, month, shipments, number }');
  const customer = catalog.customer(request.customer);
  const range = monthRange(request.month);
  if (!Array.isArray(request.shipments)) fail('INVALID_INPUT', 'shipments must be a list of shipment records');
  if (request.number !== undefined && (typeof request.number !== 'string' || request.number === '')) fail('INVALID_INPUT', 'number must be a non-empty string');
  const records = recordsOfMonth(catalog, request.shipments, customer.id, range);
  const lines = records.flatMap((r) => recordLines(catalog, r));
  const groups = vatGroups(lines);
  const net = sumCents(lines.map((l) => l.amount));
  const vat = sumCents(groups.map((g) => g.vat));
  return {
    number: request.number === undefined ? 'DRAFT' : request.number,
    customer: customer.id,
    month: request.month,
    period: { from: formatDay(range.first), to: formatDay(range.last) },
    lines,
    net,
    vatGroups: groups,
    vat,
    total: net + vat,
  };
}

module.exports = { invoice, vatGroups };

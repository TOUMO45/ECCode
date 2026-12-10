'use strict';
// Text output of the CLI (docs/cli.md, --format text). For people: the layout is not part of the contract.
const { formatCents, formatRate } = require('../money/format');
const { roundTo } = require('../money/round');
const { table } = require('./table');

function routeText(r) {
  const rows = r.legs.map((l) => [l.lane, l.depart, l.arrive]);
  return [table(['lane', 'departs', 'arrives'], rows), '', `ETA ${r.eta}, ${r.km} km`].join('\n');
}

function quoteText(q) {
  const rows = q.legs.map((l) => [l.lane, l.depart, l.arrive, l.tariffFrom, formatCents(l.charge)]);
  const out = [
    `Quote ${q.id} for ${q.customer}: ${q.from} -> ${q.to} (${q.service}), chargeable ${q.chargeableKg} kg`,
    '',
    table(['lane', 'departs', 'arrives', 'tariff', 'charge'], rows, { align: [, , , , 'right'] }),
    '',
    `Freight           ${formatCents(q.freight).padStart(12)}`,
    `Fuel ${formatRate(q.fuelRate).padEnd(12)} ${formatCents(q.fuel).padStart(12)}`,
  ];
  for (const a of q.accessorials) out.push(`${a.code.padEnd(17)} ${formatCents(a.amount).padStart(12)}`);
  out.push(`Net               ${formatCents(q.net).padStart(12)}`);
  out.push(`VAT ${formatRate(q.vatRate).padEnd(13)} ${formatCents(q.vat).padStart(12)}`);
  out.push(`Total             ${formatCents(q.total).padStart(12)}`);
  out.push('', `ETA ${q.eta}`);
  return out.join('\n');
}

function planText(p) {
  const rows = p.loads.map((l) => [l.date, l.lane, l.vehicle, l.shipments.join(' '), l.kg, l.litres, roundTo(l.positions, 2)]);
  const out = [table(['date', 'lane', 'vehicle', 'shipments', 'kg', 'litres', 'positions'], rows, { align: [, , 'right', , 'right', 'right', 'right'] })];
  const ids = Object.keys(p.shipments).sort();
  if (ids.length) {
    out.push('', table(['shipment', 'route', 'eta'], ids.map((id) => [id, p.shipments[id].legs.map((l) => `${l.lane}@${l.depart}#${l.vehicle}`).join(' '), p.shipments[id].eta])));
  }
  if (p.unplanned.length) out.push('', 'Not planned:', ...p.unplanned.map((u) => `  ${u.id}: ${u.reason}`));
  return out.join('\n');
}

function invoiceText(inv) {
  const rows = inv.lines.map((l) => [l.shipment, l.description, formatRate(l.vatRate), formatCents(l.amount)]);
  const out = [
    `Invoice ${inv.number}  customer ${inv.customer}  period ${inv.period.from} to ${inv.period.to}`,
    '',
    table(['shipment', 'description', 'VAT', 'amount'], rows, { align: [, , 'right', 'right'] }),
    '',
    `Net    ${formatCents(inv.net).padStart(12)}`,
  ];
  for (const g of inv.vatGroups) out.push(`VAT ${formatRate(g.rate).padEnd(3)} on ${formatCents(g.net)}: ${formatCents(g.vat)}`);
  out.push(`VAT    ${formatCents(inv.vat).padStart(12)}`, `Total  ${formatCents(inv.total).padStart(12)}`);
  return out.join('\n');
}

function calendarText(days) {
  return days.join('\n');
}

module.exports = { routeText, quoteText, planText, invoiceText, calendarText };

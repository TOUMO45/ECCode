'use strict';
// CSV of invoice lines (docs/cli.md, --format csv). Amounts with a dot and two decimals, no grouping.
const { formatCents } = require('../money/format');

function cell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function row(values) {
  return values.map(cell).join(',');
}

function invoiceCsv(inv) {
  const out = [row(['invoice', 'customer', 'shipment', 'kind', 'code', 'description', 'vat_rate_bp', 'amount'])];
  for (const l of inv.lines) {
    out.push(row([inv.number, inv.customer, l.shipment, l.kind, l.code || '', l.description, l.vatRate, formatCents(l.amount, { grouping: false })]));
  }
  return `${out.join('\n')}\n`;
}

module.exports = { invoiceCsv };

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { tidelane, catalog, throwsCode } = require('./helpers');

const records = require('../examples/records.json');

test('the invoice example of docs/invoicing.md', () => {
  const inv = tidelane.invoice(catalog(), { customer: 'RIBEIRA', month: '2026-09', shipments: records, number: 'TL-2026-0142' });
  assert.deepStrictEqual(inv.lines.map((l) => [l.shipment, l.kind, l.amount, l.vatRate]), [
    ['RT-2201', 'freight', 77562, 0],
    ['RT-2201', 'fuel', 10277, 0],
    ['RT-2204', 'freight', 18876, 2300],
    ['RT-2204', 'fuel', 2501, 2300],
    ['RT-2204', 'accessorial', 1500, 2300],
    ['RT-2204', 'credit', -1888, 2300],
  ]);
  assert.deepStrictEqual(inv.vatGroups, [{ rate: 2300, net: 20989, vat: 4827 }, { rate: 0, net: 87839, vat: 0 }]);
  assert.strictEqual(inv.total, 113655);
});

test('only the customer and the month are invoiced', () => {
  const june = records.map((r, i) => ({ ...r, id: `J-${i}`, delivered: `2026-06-${10 + i}` }));
  const other = { ...records[0], id: 'O-1', customer: 'ATLANTICO' };
  const inv = tidelane.invoice(catalog(), { customer: 'RIBEIRA', month: '2026-09', shipments: [...records, ...june, other] });
  assert.deepStrictEqual([...new Set(inv.lines.map((l) => l.shipment))], ['RT-2201', 'RT-2204']);
  assert.strictEqual(inv.number, 'DRAFT');
});

test('an empty month', () => {
  const inv = tidelane.invoice(catalog(), { customer: 'RIBEIRA', month: '2026-06', shipments: records });
  assert.deepStrictEqual([inv.lines, inv.net, inv.vat, inv.total], [[], 0, 0, 0]);
  assert.deepStrictEqual(inv.period, { from: '2026-06-01', to: '2026-06-30' });
});

test('records on the invoice need valid legs', () => {
  const bad = { ...records[0], legs: [{ lane: 'LIS-OPO', depart: '2026-09-01' }] };
  throwsCode(assert, () => tidelane.invoice(catalog(), { customer: 'RIBEIRA', month: '2026-09', shipments: [bad] }), 'INVALID_SHIPMENT');
  const unknown = { ...records[0], legs: [{ lane: 'LIS-NYC', depart: '2026-09-01' }] };
  throwsCode(assert, () => tidelane.invoice(catalog(), { customer: 'RIBEIRA', month: '2026-09', shipments: [unknown] }), 'UNKNOWN_LANE');
});

test('bad requests', () => {
  throwsCode(assert, () => tidelane.invoice(catalog(), { customer: 'NOBODY', month: '2026-09', shipments: [] }), 'UNKNOWN_CUSTOMER');
  throwsCode(assert, () => tidelane.invoice(catalog(), { customer: 'RIBEIRA', month: 'Sept', shipments: [] }), 'INVALID_INPUT');
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { legCharge } = require('../src/pricing/freight');
const { tidelane, tables, catalog, request, throwsCode } = require('./helpers');

const example = require('../examples/quote.json');

test('the quote example of docs/api.md', () => {
  assert.deepStrictEqual(tidelane.quote(catalog(), example), {
    id: 'Q-1001',
    customer: 'RIBEIRA',
    from: 'LIS',
    to: 'MAD',
    service: 'standard',
    legs: [{ lane: 'LIS-MAD', from: 'LIS', to: 'MAD', depart: '2026-06-17', arrive: '2026-06-19', tariffFrom: '2026-01-01', charge: 74828 }],
    eta: '2026-06-19',
    chargeableKg: 2878,
    freight: 74828,
    fuelRate: 1325,
    fuel: 9915,
    accessorials: [{ code: 'tail-lift', amount: 3500 }],
    net: 88243,
    vatRate: 0,
    vat: 0,
    total: 88243,
  });
});

test('band limits are inclusive', () => {
  const version = catalog().tariffs.get('LIS-MAD')[0];
  assert.strictEqual(legCharge(version, 500), 19500);
  assert.strictEqual(legCharge(version, 501), 15531);
});

test('the minimum charge', () => {
  const q = tidelane.quote(catalog(), request({ pieces: [{ count: 1, dims: '60x40x50', weight: 20 }] }));
  assert.strictEqual(q.freight, 6500);
});

test('express is 150% of the freight', () => {
  const std = tidelane.quote(catalog(), example);
  const exp = tidelane.quote(catalog(), { ...example, service: 'express' });
  assert.strictEqual(exp.freight, 112242);
  assert.strictEqual(exp.fuel, 14872);
  assert.strictEqual(exp.eta, std.eta);
});

test('VAT: domestic, reverse charge, consumer', () => {
  const c = catalog();
  assert.strictEqual(tidelane.quote(c, request({ to: 'OPO' })).vatRate, 2300);
  assert.strictEqual(tidelane.quote(c, request({ from: 'MAD', to: 'BCN' })).vatRate, 2100);
  assert.strictEqual(tidelane.quote(c, request({ to: 'MAD' })).vatRate, 0);
  assert.strictEqual(tidelane.quote(c, request({ to: 'MAD', customer: 'MERCEARIA' })).vatRate, 2300);
  assert.strictEqual(tidelane.quote(c, request({ from: 'MAD', to: 'LIS', customer: 'CASAMORA' })).vatRate, 2100);
});

test('a domestic quote with VAT adds up', () => {
  const q = tidelane.quote(catalog(), request({ to: 'OPO', accessorials: ['residential'] }));
  assert.strictEqual(q.net, q.freight + q.fuel + 2250);
  assert.strictEqual(q.total, q.net + q.vat);
});

test('a missing fuel month is NO_FUEL_INDEX', () => {
  const t = tables();
  delete t.fuel.index['2026-06'];
  throwsCode(assert, () => tidelane.quote(tidelane.buildCatalog(t), example), 'NO_FUEL_INDEX');
});

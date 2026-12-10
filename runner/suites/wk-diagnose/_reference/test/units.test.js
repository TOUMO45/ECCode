'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseDims, parseWeight } = require('../src/units/parse');
const { measure } = require('../src/units/measure');
const { tidelane, catalog, request, throwsCode } = require('./helpers');

test('dims in every unit become whole millimetres', () => {
  assert.deepStrictEqual(parseDims('120x80x150'), { length: 1200, width: 800, height: 1500 });
  assert.deepStrictEqual(parseDims('120 x 80 x 150 cm'), { length: 1200, width: 800, height: 1500 });
  assert.deepStrictEqual(parseDims('1200x800x1500mm'), { length: 1200, width: 800, height: 1500 });
  assert.deepStrictEqual(parseDims('1.2x0.8x1.5 m'), { length: 1200, width: 800, height: 1500 });
  assert.deepStrictEqual(parseDims('48x40x60in'), { length: 1219, width: 1016, height: 1524 });
  assert.deepStrictEqual(parseDims('120X80×150'), { length: 1200, width: 800, height: 1500 });
});

test('bad dims are refused', () => {
  for (const bad of ['120x80', '120x80x150ft', 'axbxc', '0x80x100', '1400x80x100', '', null]) {
    throwsCode(assert, () => parseDims(bad), 'INVALID_SHIPMENT');
  }
});

test('weights in kg and lb become grams', () => {
  assert.strictEqual(parseWeight(210), 210000);
  assert.strictEqual(parseWeight('210'), 210000);
  assert.strictEqual(parseWeight('210 kg'), 210000);
  assert.strictEqual(parseWeight('12.3kg'), 12300);
  assert.strictEqual(parseWeight('396.8 lb'), 179985);
  assert.strictEqual(parseWeight('10 lbs'), 4536);
  throwsCode(assert, () => parseWeight(0), 'INVALID_SHIPMENT');
  throwsCode(assert, () => parseWeight('30001'), 'INVALID_SHIPMENT');
  throwsCode(assert, () => parseWeight('heavy'), 'INVALID_SHIPMENT');
});

test('the measuring example of docs/units.md', () => {
  const s = tidelane.normalizeShipment(catalog(), request({ pieces: [{ count: 6, dims: '120x80x150', weight: 210 }] }));
  assert.strictEqual(s.grossKg, 1260);
  assert.strictEqual(s.litres, 8640);
  assert.strictEqual(s.volumetricKg, 2878);
  assert.strictEqual(s.chargeableKg, 2878);
  assert.strictEqual(s.quarters, 24);
});

test('non-stackable pieces are measured 2.2 m high', () => {
  const line = { count: 2, dims: { length: 1200, width: 800, height: 1000 }, grams: 100000 };
  assert.strictEqual(measure([{ ...line, stackable: true }]).litres, 1920);
  assert.strictEqual(measure([{ ...line, stackable: false }]).litres, 4224);
  const tall = { count: 1, dims: { length: 1200, width: 800, height: 2400 }, grams: 100000, stackable: false };
  assert.strictEqual(measure([tall]).litres, 2304);
});

test('gross weight rounds up after summing grams', () => {
  const m = measure([{ count: 3, dims: { length: 100, width: 100, height: 100 }, grams: 333334, stackable: true }]);
  assert.strictEqual(m.grossKg, 1001);
  assert.strictEqual(m.chargeableKg, 1001);
});

test('a 1200x1000 pallet takes 5 quarters', () => {
  const s = tidelane.normalizeShipment(catalog(), request({ pieces: [{ count: 3, dims: '120x100x100', weight: 100 }] }));
  assert.strictEqual(s.quarters, 15);
});

test('requests are checked', () => {
  const c = catalog();
  throwsCode(assert, () => tidelane.normalizeShipment(c, request({ id: '' })), 'INVALID_SHIPMENT');
  throwsCode(assert, () => tidelane.normalizeShipment(c, request({ customer: 'NOPE' })), 'UNKNOWN_CUSTOMER');
  throwsCode(assert, () => tidelane.normalizeShipment(c, request({ to: 'XXX' })), 'UNKNOWN_DEPOT');
  throwsCode(assert, () => tidelane.normalizeShipment(c, request({ to: 'LIS' })), 'INVALID_SHIPMENT');
  throwsCode(assert, () => tidelane.normalizeShipment(c, request({ ready: '2026-06-17 10:00' })), 'INVALID_SHIPMENT');
  throwsCode(assert, () => tidelane.normalizeShipment(c, request({ pieces: [] })), 'INVALID_SHIPMENT');
  throwsCode(assert, () => tidelane.normalizeShipment(c, request({ service: 'overnight' })), 'INVALID_SHIPMENT');
  throwsCode(assert, () => tidelane.normalizeShipment(c, request({ accessorials: ['tail-lift', 'tail-lift'] })), 'INVALID_SHIPMENT');
  throwsCode(assert, () => tidelane.normalizeShipment(c, request({ pieces: [{ count: 1, dims: '120x80x100', weight: 10, dg: '7' }] })), 'INVALID_SHIPMENT');
});

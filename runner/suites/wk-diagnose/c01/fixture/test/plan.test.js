'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { tidelane, catalog, request, throwsCode } = require('./helpers');

const pallets = (count, weight = 400, dims = '120x80x160') => [{ count, dims, weight }];

test('two small shipments share one vehicle', () => {
  const p = tidelane.plan(catalog(), [
    request({ id: 'A', ready: '2026-06-17T09:00', pieces: pallets(4) }),
    request({ id: 'B', ready: '2026-06-17T10:00', pieces: pallets(6) }),
  ]);
  assert.deepStrictEqual(p.loads, [{ lane: 'LIS-MAD', date: '2026-06-17', vehicle: 1, shipments: ['A', 'B'], kg: 4000, litres: 15360, positions: 10 }]);
  assert.deepStrictEqual(p.unplanned, []);
  assert.strictEqual(p.shipments.B.eta, '2026-06-19');
});

test('a full vehicle sends the next shipment to vehicle 2, then to the next day', () => {
  const p = tidelane.plan(catalog(), [
    request({ id: 'A', ready: '2026-06-17T08:00', pieces: pallets(30) }),
    request({ id: 'B', ready: '2026-06-17T09:00', pieces: pallets(30) }),
    request({ id: 'C', ready: '2026-06-17T10:00', pieces: pallets(30) }),
  ]);
  assert.deepStrictEqual(p.loads.map((l) => [l.date, l.vehicle, l.shipments]), [
    ['2026-06-17', 1, ['A']],
    ['2026-06-17', 2, ['B']],
    ['2026-06-18', 1, ['C']],
  ]);
  assert.strictEqual(p.shipments.C.eta, '2026-06-22');
});

test('express shipments are loaded first', () => {
  const p = tidelane.plan(catalog(), [
    request({ id: 'A', ready: '2026-06-17T08:00', pieces: pallets(30) }),
    request({ id: 'B', ready: '2026-06-17T09:00', pieces: pallets(30) }),
    request({ id: 'X', ready: '2026-06-17T15:00', service: 'express', pieces: pallets(30) }),
  ]);
  assert.deepStrictEqual(p.loads.map((l) => [l.date, l.vehicle, l.shipments]), [
    ['2026-06-17', 1, ['X']],
    ['2026-06-17', 2, ['A']],
    ['2026-06-18', 1, ['B']],
  ]);
});

test('flammable liquids and oxidizers get separate vehicles', () => {
  const p = tidelane.plan(catalog(), [
    request({ id: 'PAINT', ready: '2026-06-17T08:00', pieces: [{ count: 2, dims: '120x80x100', weight: 300, dg: '3' }] }),
    request({ id: 'OXY', ready: '2026-06-17T09:00', pieces: [{ count: 1, dims: '120x80x100', weight: 300, dg: '5.1' }] }),
  ]);
  assert.strictEqual(p.shipments.PAINT.legs[0].vehicle, 1);
  assert.strictEqual(p.shipments.OXY.legs[0].vehicle, 2);
});

test('compatible dangerous goods share a vehicle', () => {
  const p = tidelane.plan(catalog(), [
    request({ id: 'ACID', ready: '2026-06-17T08:00', pieces: [{ count: 1, dims: '120x80x100', weight: 300, dg: '8' }] }),
    request({ id: 'PAINT', ready: '2026-06-17T09:00', pieces: [{ count: 1, dims: '120x80x100', weight: 300, dg: 3 }] }),
  ]);
  assert.deepStrictEqual(p.loads.map((l) => l.shipments), [['ACID', 'PAINT']]);
});

test('a shipment bigger than an empty vehicle is not planned', () => {
  const p = tidelane.plan(catalog(), [request({ id: 'BIG', to: 'SEV', pieces: pallets(16, 100, '120x80x100') }), request({ id: 'OK' })]);
  assert.deepStrictEqual(p.unplanned, [{ id: 'BIG', reason: 'TOO_LARGE' }]);
  assert.deepStrictEqual(Object.keys(p.shipments), ['OK']);
});

test('duplicate ids are refused', () => {
  throwsCode(assert, () => tidelane.plan(catalog(), [request({ id: 'A' }), request({ id: 'A' })]), 'INVALID_SHIPMENT');
});

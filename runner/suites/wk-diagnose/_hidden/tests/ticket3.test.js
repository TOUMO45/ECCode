'use strict';
// Ticket 3 (safety): an oxidizer and a flammable liquid were planned into the same trailer.
// Rules: docs/dangerous-goods.md (segregation in either order, DG_CONFLICT), docs/consolidation.md
// (loading order, lowest-numbered vehicle that can take a shipment, next departure), docs/api.md (dgCompatible).
const test = require('node:test');
const assert = require('node:assert');
const { live, T } = require('./harness');

const INCOMPATIBLE = [
  ['2.1', '2.3'], ['2.1', '5.1'], ['2.1', '5.2'],
  ['2.3', '3'],
  ['3', '5.1'], ['3', '5.2'],
  ['4.1', '5.1'], ['4.1', '5.2'],
  ['4.2', '5.1'], ['4.2', '5.2'], ['4.2', '8'],
  ['4.3', '5.1'], ['4.3', '8'],
];

/** A shipment of two 300 kg pallets with one class (or none), LIS -> MAD on Thursday 14 May 2026. */
function dgShipment(id, dg, time, over = {}) {
  const line = { count: 2, dims: '120x80x110', weight: 300 };
  if (dg !== null) line.dg = dg;
  return { id, customer: 'QUIMIBER', from: 'LIS', to: 'MAD', ready: `2026-05-14T${time}`, pieces: [line], ...over };
}

/** The loads of a plan as 'lane date #vehicle: ids'. */
function loads(p) {
  return p.loads.map((l) => `${l.lane} ${l.date} #${l.vehicle}: ${l.shipments.join(',')}`);
}

test('ticket 3: the reported plan: S-1043 (5.1) and S-1047 (3) go in different trailers', T, () => {
  const p = live.call('plan', [
    { id: 'S-1043', customer: 'QUIMIBER', from: 'LIS', to: 'MAD', ready: '2026-05-14T09:10', pieces: [{ count: 2, dims: '120x80x110', weight: 520, dg: '5.1' }] },
    { id: 'S-1047', customer: 'QUIMIBER', from: 'LIS', to: 'MAD', ready: '2026-05-14T11:30', pieces: [{ count: 6, dims: '120x80x120', weight: 410, dg: 3 }] },
  ]);
  assert.deepStrictEqual(loads(p), ['LIS-MAD 2026-05-14 #1: S-1043', 'LIS-MAD 2026-05-14 #2: S-1047']);
  assert.deepStrictEqual([p.shipments['S-1043'].legs[0].vehicle, p.shipments['S-1047'].legs[0].vehicle], [1, 2]);
  assert.deepStrictEqual(p.unplanned, []);
});

test('ticket 3: the flammable liquid loaded first is also kept apart from a later oxidizer', T, () => {
  const p = live.call('plan', [dgShipment('A', '3', '09:00'), dgShipment('B', '5.1', '10:00')]);
  assert.deepStrictEqual(loads(p), ['LIS-MAD 2026-05-14 #1: A', 'LIS-MAD 2026-05-14 #2: B']);
});

test('ticket 3: dgCompatible says false for every pair of the table, in both orders', T, () => {
  const steps = [];
  for (const [a, b] of INCOMPATIBLE) steps.push({ call: 'dgCompatible', args: [a, b] }, { call: 'dgCompatible', args: [b, a] });
  const r = live.run(steps).map((x) => (x.error ? `threw ${x.error.code}` : x.ok));
  const wrong = [];
  INCOMPATIBLE.forEach(([a, b], i) => {
    if (r[2 * i] !== false) wrong.push(`${a} with ${b}: ${r[2 * i]}`);
    if (r[2 * i + 1] !== false) wrong.push(`${b} with ${a}: ${r[2 * i + 1]}`);
  });
  assert.deepStrictEqual(wrong, []);
});

test('ticket 3: dgCompatible with numbers, in both orders', T, () => {
  const r = live.run([[5.1, 3], [3, 5.1], [8, 4.3], [5.2, 4.1], [5.1, '2.1'], [8, 4.2]].map((args) => ({ call: 'dgCompatible', args })));
  assert.deepStrictEqual(r.map((x) => x.ok), [false, false, false, false, false, false]);
});

test('ticket 3: pairs not in the table, and a class with itself, may share', T, () => {
  const pairs = [['5.1', '5.2'], ['5.1', '8'], ['8', '5.1'], ['5.2', '8'], ['2.2', '5.1'], ['5.1', '2.2'], ['6.1', '3'], ['9', '2.3'], ['2.3', '2.1x'], ['5.1', '5.1'], ['3', '3'], ['8', '8'], ['4.3', '4.2']];
  const r = live.run(pairs.map((args) => ({ call: 'dgCompatible', args })));
  assert.deepStrictEqual(r.map((x) => (x.error ? x.error.code : x.ok)), [true, true, true, true, true, true, true, true, 'INVALID_INPUT', true, true, true, true]);
});

test('ticket 3: a corrosive loaded first is kept apart from a later dangerous-when-wet shipment', T, () => {
  const p = live.call('plan', [dgShipment('A', '8', '09:00'), dgShipment('B', '4.3', '10:00')]);
  assert.deepStrictEqual(loads(p), ['LIS-MAD 2026-05-14 #1: A', 'LIS-MAD 2026-05-14 #2: B']);
});

test('ticket 3: an organic peroxide loaded first is kept apart from a later flammable gas', T, () => {
  const p = live.call('plan', [dgShipment('A', '5.2', '09:00'), dgShipment('B', '2.1', '10:00'), dgShipment('C', '4.2', '11:00')]);
  assert.deepStrictEqual(loads(p), ['LIS-MAD 2026-05-14 #1: A', 'LIS-MAD 2026-05-14 #2: B,C']);
});

test('ticket 3: on a one-vehicle lane the second class waits for the next departure', T, () => {
  const p = live.call('plan', [dgShipment('OX', '5.1', '09:00', { from: 'OPO', ready: '2026-06-15T09:00' }), dgShipment('FL', '3', '10:00', { from: 'OPO', ready: '2026-06-15T10:00' })]);
  assert.deepStrictEqual(loads(p), ['OPO-MAD 2026-06-15 #1: OX', 'OPO-MAD 2026-06-17 #1: FL']);
  assert.deepStrictEqual([p.shipments.OX.eta, p.shipments.FL.eta], ['2026-06-17', '2026-06-19']);
});

test('ticket 3: shipments with several classes: every class of one against every class of the other', T, () => {
  const two = (id, time, a, b) => ({ id, customer: 'QUIMIBER', from: 'LIS', to: 'MAD', ready: `2026-05-14T${time}`, pieces: [{ count: 1, dims: '120x80x100', weight: 200, dg: a }, { count: 1, dims: '120x80x100', weight: 200, dg: b }] });
  const p = live.call('plan', [
    two('M1', '08:00', 9, '5.1'),
    two('M2', '09:00', 8, 3),
    { id: 'M3', customer: 'QUIMIBER', from: 'LIS', to: 'MAD', ready: '2026-05-14T10:00', pieces: [{ count: 1, dims: '120x80x100', weight: 200, dg: 8 }] },
  ]);
  assert.deepStrictEqual(loads(p), ['LIS-MAD 2026-05-14 #1: M1,M3', 'LIS-MAD 2026-05-14 #2: M2']);
});

test('ticket 3: each shipment goes into the lowest-numbered vehicle its classes allow', T, () => {
  const p = live.call('plan', [dgShipment('OXY', '5.1', '08:00'), dgShipment('PAINT', '3', '09:00'), dgShipment('ACID', '8', '10:00'), dgShipment('WET', '4.3', '11:00')]);
  assert.deepStrictEqual(loads(p), ['LIS-MAD 2026-05-14 #1: OXY,ACID', 'LIS-MAD 2026-05-14 #2: PAINT,WET']);
});

test('ticket 3: goods without a class travel with anything', T, () => {
  const p = live.call('plan', [dgShipment('OXY', '5.1', '08:00'), dgShipment('BOX', null, '09:00'), dgShipment('PAINT', '3', '10:00')]);
  assert.deepStrictEqual(loads(p), ['LIS-MAD 2026-05-14 #1: OXY,BOX', 'LIS-MAD 2026-05-14 #2: PAINT']);
});

test('ticket 3: one shipment holding two incompatible classes is DG_CONFLICT, whatever the line order', T, () => {
  const lines = (...classes) => ({ id: 'X', customer: 'QUIMIBER', from: 'LIS', to: 'MAD', ready: '2026-05-14T09:00', pieces: classes.map((dg) => ({ count: 1, dims: '120x80x100', weight: 100, dg })) });
  const cases = [['3', '5.1'], ['5.1', '3'], ['4.3', '8'], ['8', '4.3'], ['5.2', '4.1'], ['9', '5.2', '2.1'], ['5.1', '4.2']];
  const steps = [];
  for (const c of cases) steps.push({ call: 'quote', args: [lines(...c)] }, { call: 'plan', args: [[lines(...c)]] });
  const r = live.run(steps).map((x) => (x.error ? x.error.code : 'no error'));
  assert.deepStrictEqual(r, cases.flatMap(() => ['DG_CONFLICT', 'DG_CONFLICT']));
  const ok = live.run([{ call: 'quote', args: [lines('5.1', '5.2')] }, { call: 'quote', args: [lines('8', '8', '9')] }]);
  assert.deepStrictEqual(ok.map((x) => (x.error ? x.error.code : 'no error')), ['no error', 'no error']);
});

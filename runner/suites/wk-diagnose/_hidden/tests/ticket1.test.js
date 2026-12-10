'use strict';
// Ticket 1 (finance): the late-delivery credit of RT-2207 is wrong.
// Rules: docs/invoicing.md (late-delivery credit), docs/calendar.md (working days, local holidays belong to
// one depot), docs/overview.md (amounts rounded, halves away from zero, credits too).
const test = require('node:test');
const assert = require('node:assert');
const { live, withTables, rec, req, T } = require('./harness');

const RT_2207 = {
  id: 'RT-2207',
  customer: 'RIBEIRA',
  from: 'LIS',
  to: 'MAD',
  ready: '2026-09-08T10:00',
  pieces: [{ count: 5, dims: '120x80x110', weight: 300 }],
  legs: [{ lane: 'LIS-MAD', depart: '2026-09-08' }],
  promised: '2026-09-10',
  delivered: '2026-09-15',
};

const amounts = (inv) => inv.lines.map((l) => [l.shipment, l.kind, l.amount]);

test('ticket 1: the reported invoice: RT-2207 is 3 working days late, credit -142.22', T, () => {
  const inv = live.call('invoice', { customer: 'RIBEIRA', month: '2026-09', shipments: [RT_2207], number: 'TL-2026-0188' });
  // freight 1759 kg x 26.95 = 474.05; 30% = 142.215 -> -142.22
  assert.deepStrictEqual(amounts(inv), [
    ['RT-2207', 'freight', 47405],
    ['RT-2207', 'fuel', 6281],
    ['RT-2207', 'credit', -14222],
  ]);
  assert.deepStrictEqual([inv.net, inv.vat, inv.total], [39464, 0, 39464]);
});

test('ticket 1: a local holiday of one depot is an ordinary working day at every other depot', T, () => {
  assert.deepStrictEqual(live.calendar('MAD', ['isWorkingDay', '2026-09-11'], ['isWorkingDay', '2026-09-24'], ['isWorkingDay', '2026-04-06'], ['isWorkingDay', '2026-06-24'], ['isWorkingDay', '2026-03-19']), [true, true, true, true, true]);
  assert.deepStrictEqual(live.calendar('BCN', ['isWorkingDay', '2026-05-15'], ['isWorkingDay', '2026-11-09'], ['isWorkingDay', '2026-04-23']), [true, true, true]);
  assert.deepStrictEqual(live.calendar('ZAZ', ['isWorkingDay', '2026-09-11'], ['isWorkingDay', '2026-04-02']), [true, true]);
  assert.deepStrictEqual(live.calendar('LIS', ['isWorkingDay', '2026-06-24']), [true]);
});

test('ticket 1: each depot keeps its own local holidays and its national holidays', T, () => {
  assert.deepStrictEqual(live.calendar('BCN', ['isWorkingDay', '2026-09-11'], ['isWorkingDay', '2026-09-24'], ['isWorkingDay', '2026-01-06'], ['isWorkingDay', '2026-12-25']), [false, false, false, false]);
  assert.deepStrictEqual(live.calendar('MAD', ['isWorkingDay', '2026-05-15'], ['isWorkingDay', '2026-11-09'], ['isWorkingDay', '2026-10-12']), [false, false, false]);
  assert.deepStrictEqual(live.calendar('OPO', ['isWorkingDay', '2026-06-24'], ['isWorkingDay', '2026-06-10']), [false, false]);
  assert.deepStrictEqual(live.calendar('VLC', ['isWorkingDay', '2026-03-19']), [false]);
  assert.deepStrictEqual(live.calendar('SEV', ['isWorkingDay', '2026-04-02']), [false]);
});

test('ticket 1: Madrid\'s calendar counts 11 and 24 September as working days', T, () => {
  assert.deepStrictEqual(
    live.calendar('MAD', ['workingDaysBetween', '2026-09-10', '2026-09-15'], ['addWorkingDays', '2026-09-09', 2], ['addWorkingDays', '2026-09-22', 2], ['workingDaysBetween', '2026-09-21', '2026-09-25']),
    [3, '2026-09-11', '2026-09-24', 4],
  );
});

test('ticket 1: routes arrive on days that are only another depot\'s local holiday', T, () => {
  const r = live.run([
    { call: 'route', args: [req({ ready: '2026-09-09T10:00' })] },
    { call: 'route', args: [req({ ready: '2026-09-22T10:00' })] },
    { call: 'route', args: [req({ from: 'MAD', to: 'LIS', customer: 'CASAMORA', ready: '2026-06-22T10:00' })] },
  ]);
  assert.deepStrictEqual(r.map((x) => x.ok && x.ok.eta), ['2026-09-11', '2026-09-24', '2026-06-24']);
});

test('ticket 1: the plan\'s ETA into Madrid', T, () => {
  const p = live.call('plan', [req({ id: 'P-1', ready: '2026-09-09T10:00' }), req({ id: 'P-2', from: 'SEV', to: 'MAD', customer: 'QUIMIBER', ready: '2026-09-10T10:00' })]);
  assert.deepStrictEqual([p.shipments['P-1'].eta, p.shipments['P-2'].eta], ['2026-09-11', '2026-09-11']);
});

test('ticket 1: a 10% credit on a freight ending in 5 cents rounds away from zero', T, () => {
  const r = rec({ id: 'D-2', ready: '2026-09-08T10:00', pieces: [{ count: 2, dims: '120x80x100', weight: 350 }], legs: [{ lane: 'LIS-MAD', depart: '2026-09-08' }], promised: '2026-09-14', delivered: '2026-09-15' });
  const inv = live.call('invoice', { customer: 'RIBEIRA', month: '2026-09', shipments: [r] });
  // 10% of 225.05 = 22.505 -> -22.51
  assert.deepStrictEqual(amounts(inv), [
    ['D-2', 'freight', 22505],
    ['D-2', 'fuel', 2982],
    ['D-2', 'credit', -2251],
  ]);
});

test('ticket 1: 50% credits on an odd freight round away from zero, and the cap holds', T, () => {
  const late = (delivered) => ({ ...RT_2207, promised: '2026-09-14', delivered });
  const r = live.run([late('2026-09-21'), late('2026-09-22'), late('2026-09-30')].map((x) => ({ call: 'invoice', args: [{ customer: 'RIBEIRA', month: '2026-09', shipments: [x] }] })));
  // 5 working days: 50%; 6 and 12: still 50%. 50% of 474.05 = 237.025 -> -237.03
  assert.deepStrictEqual(r.map((x) => x.ok && x.ok.lines.find((l) => l.kind === 'credit').amount), [-23703, -23703, -23703]);
});

test('ticket 1: the credit example of docs/invoicing.md (freight 1,234.55, 3 days late)', T, () => {
  const s = withTables((t) => {
    for (const v of t.tariffs.tariffs) if (v.lane === 'LIS-MAD') v.minimum = 123455;
  });
  const r = { ...RT_2207, pieces: [{ count: 1, dims: '60x40x50', weight: 30 }], promised: '2026-09-14', delivered: '2026-09-17' };
  const inv = s.call('invoice', { customer: 'RIBEIRA', month: '2026-09', shipments: [r] });
  assert.deepStrictEqual(inv.lines.filter((l) => l.kind !== 'fuel').map((l) => [l.kind, l.amount]), [
    ['freight', 123455],
    ['credit', -37037],
  ]);
});

test('ticket 1: VAT and totals of an invoice with a rounded credit', T, () => {
  const r = rec({ id: 'D-3', to: 'OPO', ready: '2026-09-14T10:00', pieces: [{ count: 1, dims: '120x80x100', weight: 525 }], legs: [{ lane: 'LIS-OPO', depart: '2026-09-14' }], promised: '2026-09-15', delivered: '2026-09-16' });
  const inv = live.call('invoice', { customer: 'RIBEIRA', month: '2026-09', shipments: [r] });
  // freight 525 x 19.80 = 103.95; fuel 13.25% = 13.77; credit 10% = 10.395 -> -10.40; VAT 23% of 107.32 = 24.6836
  assert.deepStrictEqual(amounts(inv), [
    ['D-3', 'freight', 10395],
    ['D-3', 'fuel', 1377],
    ['D-3', 'credit', -1040],
  ]);
  assert.deepStrictEqual(inv.vatGroups, [{ rate: 2300, net: 10732, vat: 2468 }]);
  assert.deepStrictEqual([inv.net, inv.vat, inv.total], [10732, 2468, 13200]);
});

test('ticket 1: lateness is counted at the destination depot, not at the origin', T, () => {
  // 5 October is a holiday in Portugal only: at Madrid it counts. 2 working days: 20% of 205.76 = 41.152 -> -41.15
  const r = rec({ id: 'D-4', ready: '2026-09-29T10:00', legs: [{ lane: 'LIS-MAD', depart: '2026-09-29' }], promised: '2026-10-02', delivered: '2026-10-06' });
  const inv = live.call('invoice', { customer: 'RIBEIRA', month: '2026-10', shipments: [r] });
  assert.deepStrictEqual(amounts(inv), [
    ['D-4', 'freight', 20576],
    ['D-4', 'fuel', 2726],
    ['D-4', 'credit', -4115],
  ]);
});

test('ticket 1: the local holidays of a new depot stay at that depot', T, () => {
  const s = withTables((t) => {
    t.depots.depots.push({ code: 'VGO', name: 'Vigo', country: 'ES' });
    t.holidays.local.VGO = ['2026-07-24', '2026-08-17'];
  });
  assert.deepStrictEqual(s.calendar('MAD', ['isWorkingDay', '2026-07-24'], ['isWorkingDay', '2026-08-17']), [true, true]);
  assert.deepStrictEqual(s.calendar('VGO', ['isWorkingDay', '2026-07-24'], ['isWorkingDay', '2026-08-17'], ['isWorkingDay', '2026-08-18']), [false, false, true]);
});

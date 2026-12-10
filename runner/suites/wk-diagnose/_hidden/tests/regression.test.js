'use strict';
// Documented behaviour that already works in the starting code and must keep working (docs/*.md).
const test = require('node:test');
const assert = require('node:assert');
const { live, withTables, cli, req, rec, tables, T } = require('./harness');

const pal = (count, weight = 400, dims = '120x80x160', more = {}) => ({ count, dims, weight, ...more });
const measures = (s) => ({ grossKg: s.grossKg, litres: s.litres, volumetricKg: s.volumetricKg, chargeableKg: s.chargeableKg, quarters: s.quarters });

// ---------------------------------------------------------------- measuring (docs/units.md)

test('regression: the measuring example of docs/units.md', T, () => {
  const s = live.call('normalizeShipment', req({ pieces: [{ count: 6, dims: '120x80x150', weight: 210 }] }));
  assert.deepStrictEqual(measures(s), { grossKg: 1260, litres: 8640, volumetricKg: 2878, chargeableKg: 2878, quarters: 24 });
});

test('regression: dims in mm, cm, m and in', T, () => {
  const [a, b, c, d, e] = live.run(
    ['1200x800x1500mm', '120x80x150', '1.2x0.8x1.5 m', '120 X 80 × 150 cm', '48x40x60in'].map((dims) => ({ call: 'normalizeShipment', args: [req({ pieces: [{ count: 1, dims, weight: 100 }] })] })),
  ).map((r) => r.ok && measures(r.ok));
  const pallet = { grossKg: 100, litres: 1440, volumetricKg: 480, chargeableKg: 480, quarters: 4 };
  assert.deepStrictEqual([a, b, c, d], [pallet, pallet, pallet, pallet]);
  // 48x40x60 in = 1219 x 1016 x 1524 mm: 1887.48 litres -> 1887; footprint 5.16 quarters -> 6
  assert.deepStrictEqual(e, { grossKg: 100, litres: 1887, volumetricKg: 629, chargeableKg: 629, quarters: 6 });
});

test('regression: weights in kg and lb, gross weight rounded up after summing', T, () => {
  const s = live.call('normalizeShipment', req({
    pieces: [
      { count: 2, dims: '60x40x30', weight: '396.8 lb' },
      { count: 1, dims: '60x40x30', weight: '10 lbs' },
      { count: 3, dims: '60x40x30', weight: '12.3kg' },
      { count: 1, dims: '60x40x30', weight: 210 },
    ],
  }));
  // 359970 g + 4536 g + 36900 g + 210000 g = 611406 g -> 612 kg
  assert.strictEqual(s.grossKg, 612);
});

test('regression: chargeable weight is the larger of gross and volumetric weight', T, () => {
  const [light, heavy] = live.run([
    { call: 'normalizeShipment', args: [req({ pieces: [pal(2, 50, '120x80x200')] })] },
    { call: 'normalizeShipment', args: [req({ pieces: [pal(2, 900, '120x80x50')] })] },
  ]).map((r) => measures(r.ok));
  assert.deepStrictEqual(light, { grossKg: 100, litres: 3840, volumetricKg: 1279, chargeableKg: 1279, quarters: 8 });
  assert.deepStrictEqual(heavy, { grossKg: 1800, litres: 960, volumetricKg: 320, chargeableKg: 1800, quarters: 8 });
});

test('regression: non-stackable pieces are measured 2.2 m high unless taller', T, () => {
  const [low, tall, stack] = live.run([
    { call: 'normalizeShipment', args: [req({ pieces: [pal(1, 100, '120x80x100', { stackable: false })] })] },
    { call: 'normalizeShipment', args: [req({ pieces: [pal(1, 100, '120x80x250', { stackable: false })] })] },
    { call: 'normalizeShipment', args: [req({ pieces: [pal(1, 100, '120x80x100', { stackable: true })] })] },
  ]).map((r) => r.ok.litres);
  assert.deepStrictEqual([low, tall, stack], [2112, 2400, 960]);
});

test('regression: floor positions are counted in quarters, rounded up per piece', T, () => {
  const s = live.call('normalizeShipment', req({ pieces: [pal(3, 100, '120x100x100'), pal(2, 20, '60x40x50'), pal(1, 100, '130x110x100'), pal(1, 100, '80x120x100')] }));
  assert.strictEqual(s.quarters, 15 + 2 + 6 + 4);
});

test('regression: dgClasses lists each class once, in line order', T, () => {
  const s = live.call('normalizeShipment', req({ pieces: [pal(1, 50, '60x40x50', { dg: 9 }), pal(1, 50, '60x40x50', { dg: '8' }), pal(1, 50, '60x40x50'), pal(1, 50, '60x40x50', { dg: '9' })] }));
  assert.deepStrictEqual(s.dgClasses, ['9', '8']);
});

test('regression: malformed requests are INVALID_SHIPMENT', T, () => {
  const bad = [
    { id: 'has space' },
    { id: 'x'.repeat(41) },
    { pieces: [] },
    { pieces: [pal(0)] },
    { pieces: [pal(1000)] },
    { pieces: [pal(2.5)] },
    { pieces: [{ count: 1, dims: '120x80', weight: 10 }] },
    { pieces: [{ count: 1, dims: '1400x80x100', weight: 10 }] },
    { pieces: [{ count: 1, dims: '120x80x100ft', weight: 10 }] },
    { pieces: [{ count: 1, dims: '120x80x100', weight: 0 }] },
    { pieces: [{ count: 1, dims: '120x80x100', weight: '31000' }] },
    { pieces: [{ count: 1, dims: '120x80x100', weight: '20 stone' }] },
    { pieces: [{ count: 1, dims: '120x80x100', weight: 10, stackable: 'no' }] },
    { pieces: [{ count: 1, dims: '120x80x100', weight: 10, dg: '7' }] },
    { pieces: [{ count: 1, dims: '120x80x100', weight: 10, dg: '3.0' }] },
    { accessorials: ['forklift'] },
    { accessorials: ['tail-lift', 'tail-lift'] },
    { service: 'overnight' },
    { ready: '2026-06-16T10:00:00' },
    { ready: '2026-06-16T10:00Z' },
    { ready: '2026-06-31T10:00' },
    { to: 'LIS' },
  ];
  const codes = live.run(bad.map((over) => ({ call: 'normalizeShipment', args: [req(over)] }))).map((r) => (r.error ? r.error.code : 'no error'));
  assert.deepStrictEqual(codes, bad.map(() => 'INVALID_SHIPMENT'));
});

test('regression: unknown customers and depots', T, () => {
  assert.strictEqual(live.codeOf('normalizeShipment', req({ customer: 'NOBODY' })), 'UNKNOWN_CUSTOMER');
  assert.strictEqual(live.codeOf('normalizeShipment', req({ to: 'FAO' })), 'UNKNOWN_DEPOT');
  assert.strictEqual(live.codeOf('route', req({ from: 'XYZ' })), 'UNKNOWN_DEPOT');
});

// ---------------------------------------------------------------- calendars (docs/calendar.md)

test('regression: working days: weekends, national holidays and a depot\'s own local holidays', T, () => {
  assert.deepStrictEqual(live.calendar('LIS', ['isWorkingDay', '2026-06-10'], ['isWorkingDay', '2026-06-13'], ['isWorkingDay', '2026-06-15'], ['isWorkingDay', '2026-12-01']), [false, false, true, false]);
  assert.deepStrictEqual(live.calendar('MAD', ['isWorkingDay', '2026-12-08'], ['isWorkingDay', '2026-05-15'], ['isWorkingDay', '2026-06-10'], ['isWorkingDay', '2026-12-25']), [false, false, true, false]);
  assert.deepStrictEqual(live.calendar('ZAZ', ['isWorkingDay', '2026-04-23'], ['isWorkingDay', '2026-04-22']), [false, true]);
  assert.deepStrictEqual(live.calendar('OPO', ['isWorkingDay', '2026-06-24']), [false]);
});

test('regression: adding working days', T, () => {
  assert.deepStrictEqual(live.calendar('LIS', ['addWorkingDays', '2026-06-08', 2], ['addWorkingDays', '2026-06-13', 0], ['addWorkingDays', '2026-06-13', 1], ['addWorkingDays', '2026-06-17', 3]), ['2026-06-11', '2026-06-13', '2026-06-15', '2026-06-22']);
  assert.deepStrictEqual(live.calendar('MAD', ['addWorkingDays', '2026-12-04', 2], ['addWorkingDays', '2026-12-23', 2]), ['2026-12-09', '2026-12-28']);
});

test('regression: working days between two days', T, () => {
  assert.deepStrictEqual(live.calendar('MAD', ['workingDaysBetween', '2026-12-04', '2026-12-09'], ['workingDaysBetween', '2026-12-09', '2026-12-04'], ['workingDaysBetween', '2026-12-09', '2026-12-09']), [2, 0, 0]);
  assert.deepStrictEqual(live.calendar('LIS', ['workingDaysBetween', '2026-06-05', '2026-06-12'], ['workingDaysBetween', '2026-06-13', '2026-06-15']), [4, 1]);
});

test('regression: calendar arguments are checked', T, () => {
  assert.match(live.calendar('LIS', ['isWorkingDay', '2026-02-30'])[0], /^threw INVALID_INPUT/);
  assert.match(live.calendar('LIS', ['isWorkingDay', '17/06/2026'])[0], /^threw INVALID_INPUT/);
  assert.match(live.calendar('XYZ', ['isWorkingDay', '2026-06-17'])[0], /^threw UNKNOWN_DEPOT/);
});

// ---------------------------------------------------------------- routing (docs/routing.md)

test('regression: the routing example of docs/routing.md', T, () => {
  assert.deepStrictEqual(live.call('route', req({ ready: '2026-06-17T15:00' })), {
    legs: [{ lane: 'LIS-MAD', from: 'LIS', to: 'MAD', depart: '2026-06-17', arrive: '2026-06-19' }],
    eta: '2026-06-19',
    km: 625,
  });
  assert.deepStrictEqual(live.call('route', req({ ready: '2026-06-17T16:30' })), {
    legs: [{ lane: 'LIS-MAD', from: 'LIS', to: 'MAD', depart: '2026-06-18', arrive: '2026-06-22' }],
    eta: '2026-06-22',
    km: 625,
  });
});

test('regression: ready exactly at the cutoff makes that day\'s departure (network default 16:00)', T, () => {
  const [a, b] = live.run([{ call: 'route', args: [req({ ready: '2026-06-16T16:00' })] }, { call: 'route', args: [req({ ready: '2026-06-16T16:01' })] }]);
  assert.strictEqual(a.ok.legs[0].depart, '2026-06-16');
  assert.strictEqual(b.ok.legs[0].depart, '2026-06-17');
});

test('regression: goods ready on a weekend, a holiday or a non-running day wait for the next departure', T, () => {
  const r = live.run([
    { call: 'route', args: [req({ ready: '2026-06-27T09:00' })] },
    { call: 'route', args: [req({ ready: '2026-06-10T09:00' })] },
    { call: 'route', args: [req({ from: 'MAD', to: 'OPO', ready: '2026-06-17T09:00' })] },
  ]);
  assert.deepStrictEqual(r.map((x) => [x.ok.legs[0].depart, x.ok.eta]), [
    ['2026-06-29', '2026-07-01'],
    ['2026-06-11', '2026-06-15'],
    ['2026-06-18', '2026-06-22'],
  ]);
});

test('regression: transit days are counted with the destination depot\'s calendar', T, () => {
  const r = live.run([
    { call: 'route', args: [req({ from: 'MAD', to: 'LIS', ready: '2026-06-09T10:00' })] },
    { call: 'route', args: [req({ from: 'LIS', to: 'MAD', ready: '2026-06-08T10:00' })] },
  ]);
  assert.deepStrictEqual(r.map((x) => x.ok.eta), ['2026-06-12', '2026-06-10']);
});

test('regression: routes over a hub', T, () => {
  assert.deepStrictEqual(live.call('route', req({ to: 'BCN' })), {
    legs: [
      { lane: 'LIS-MAD', from: 'LIS', to: 'MAD', depart: '2026-06-16', arrive: '2026-06-18' },
      { lane: 'MAD-BCN', from: 'MAD', to: 'BCN', depart: '2026-06-18', arrive: '2026-06-19' },
    ],
    eta: '2026-06-19',
    km: 1245,
  });
  const r = live.call('route', req({ customer: 'PORTOFIX', from: 'OPO', to: 'VLC', ready: '2026-06-15T10:00' }));
  assert.deepStrictEqual([r.legs.map((l) => `${l.lane}@${l.depart}`), r.eta, r.km], [['OPO-MAD@2026-06-15', 'MAD-VLC@2026-06-17'], '2026-06-18', 915]);
});

test('regression: on the same ETA the shorter route wins', T, () => {
  const r = live.call('route', req({ customer: 'PORTOFIX', from: 'OPO', to: 'SEV', ready: '2026-05-20T10:00' }));
  assert.deepStrictEqual([r.legs.map((l) => l.lane), r.eta, r.km], [['OPO-LIS', 'LIS-SEV'], '2026-05-25', 773]);
});

test('regression: on the same ETA fewer lanes win, even when longer', T, () => {
  const s = withTables((t) => {
    t.lanes.lanes.find((l) => l.id === 'LIS-SEV').km = 2000;
  });
  const r = s.call('route', req({ to: 'SEV', ready: '2026-06-15T10:00' }));
  assert.deepStrictEqual([r.legs.map((l) => `${l.lane}@${l.depart}`), r.eta, r.km], [['LIS-SEV@2026-06-16'], '2026-06-18', 2000]);
});

test('regression: the last tie-break is the depot codes in character order', T, () => {
  const s = withTables((t) => {
    const lane = (id) => t.lanes.lanes.find((l) => l.id === id);
    lane('OPO-MAD').km = 313;
    lane('MAD-SEV').km = 460;
    lane('OPO-LIS').id = 'Z-OPO-LIS';
    for (const v of t.tariffs.tariffs) if (v.lane === 'OPO-LIS') v.lane = 'Z-OPO-LIS';
  });
  const r = s.call('route', req({ customer: 'PORTOFIX', from: 'OPO', to: 'SEV', ready: '2026-05-20T10:00' }));
  assert.deepStrictEqual([r.legs.map((l) => l.lane), r.eta, r.km], [['Z-OPO-LIS', 'LIS-SEV'], '2026-05-25', 773]);
});

function withFaroAndTavira(holidaysAtSev = []) {
  return withTables((t) => {
    t.depots.depots.push({ code: 'FAO', name: 'Faro', country: 'PT' }, { code: 'TAV', name: 'Tavira', country: 'PT' });
    t.lanes.lanes.push(
      { id: 'SEV-FAO', from: 'SEV', to: 'FAO', km: 200, transitDays: 1, departs: ['Mon'], vehicle: 'rigid', vehicles: 1 },
      { id: 'FAO-TAV', from: 'FAO', to: 'TAV', km: 30, transitDays: 1, departs: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], vehicle: 'rigid', vehicles: 1 },
    );
    t.holidays.local.SEV = [...t.holidays.local.SEV, ...holidaysAtSev];
  });
}

test('regression: NO_ROUTE without a path of at most three lanes', T, () => {
  const s = withFaroAndTavira();
  const r = s.call('route', req({ to: 'TAV', ready: '2026-06-16T10:00' }));
  assert.deepStrictEqual(r.legs.map((l) => l.lane), ['LIS-SEV', 'SEV-FAO', 'FAO-TAV']);
  assert.strictEqual(s.codeOf('route', req({ customer: 'PORTOFIX', from: 'OPO', to: 'TAV' })), 'NO_ROUTE');
  const isolated = withTables((t) => t.depots.depots.push({ code: 'FAO', name: 'Faro', country: 'PT' }));
  assert.strictEqual(isolated.codeOf('route', req({ to: 'FAO' })), 'NO_ROUTE');
});

test('regression: NO_DEPARTURE when no route has a departure within 60 days', T, () => {
  const mondays = [];
  for (let d = Date.UTC(2026, 5, 22); d <= Date.UTC(2026, 7, 24); d += 7 * 86400000) mondays.push(new Date(d).toISOString().slice(0, 10));
  const s = withFaroAndTavira(mondays);
  assert.strictEqual(s.codeOf('route', req({ to: 'FAO', ready: '2026-06-16T10:00' })), 'NO_DEPARTURE');
  assert.strictEqual(s.call('route', req({ to: 'FAO', ready: '2026-06-30T10:00' })).eta, '2026-09-01');
});

// ---------------------------------------------------------------- load planning (docs/consolidation.md)

test('regression: shipments share a vehicle; loads list them in loading order', T, () => {
  const p = live.call('plan', [req({ id: 'B', ready: '2026-06-16T10:00', pieces: [pal(6)] }), req({ id: 'A', ready: '2026-06-16T09:00', pieces: [pal(4)] })]);
  assert.deepStrictEqual(p, {
    loads: [{ lane: 'LIS-MAD', date: '2026-06-16', vehicle: 1, shipments: ['A', 'B'], kg: 4000, litres: 15360, positions: 10 }],
    shipments: {
      A: { legs: [{ lane: 'LIS-MAD', from: 'LIS', to: 'MAD', depart: '2026-06-16', arrive: '2026-06-18', vehicle: 1 }], eta: '2026-06-18' },
      B: { legs: [{ lane: 'LIS-MAD', from: 'LIS', to: 'MAD', depart: '2026-06-16', arrive: '2026-06-18', vehicle: 1 }], eta: '2026-06-18' },
    },
    unplanned: [],
  });
});

test('regression: a full vehicle sends the next shipment to vehicle 2, then to the next departure', T, () => {
  const p = live.call('plan', ['A', 'B', 'C'].map((id, i) => req({ id, ready: `2026-06-16T${String(8 + i).padStart(2, '0')}:00`, pieces: [pal(30)] })));
  assert.deepStrictEqual(p.loads.map((l) => [l.date, l.lane, l.vehicle, l.shipments, l.positions]), [
    ['2026-06-16', 'LIS-MAD', 1, ['A'], 30],
    ['2026-06-16', 'LIS-MAD', 2, ['B'], 30],
    ['2026-06-17', 'LIS-MAD', 1, ['C'], 30],
  ]);
  assert.deepStrictEqual([p.shipments.B.eta, p.shipments.C.eta], ['2026-06-18', '2026-06-19']);
});

test('regression: express shipments are loaded first, then by ready time, then by id', T, () => {
  const p = live.call('plan', [
    req({ id: 'B', ready: '2026-06-16T08:00', pieces: [pal(30)] }),
    req({ id: 'A', ready: '2026-06-16T08:00', pieces: [pal(30)] }),
    req({ id: 'X', ready: '2026-06-16T15:00', service: 'express', pieces: [pal(30)] }),
  ]);
  assert.deepStrictEqual(p.loads.map((l) => [l.date, l.vehicle, l.shipments]), [
    ['2026-06-16', 1, ['X']],
    ['2026-06-16', 2, ['A']],
    ['2026-06-17', 1, ['B']],
  ]);
});

test('regression: weight, volume and floor positions each limit a vehicle', T, () => {
  const lisSev = (id, piece) => req({ id, to: 'SEV', ready: `2026-06-15T${id === 'A' ? '09' : '10'}:00`, pieces: [piece] });
  const byWeight = live.call('plan', [lisSev('A', pal(2, 4500, '120x80x100')), lisSev('B', pal(1, 600, '120x80x100'))]);
  const byVolume = live.call('plan', [lisSev('A', pal(5, 100, '120x80x400')), lisSev('B', pal(6, 100, '120x80x400'))]);
  const byFloor = live.call('plan', [lisSev('A', pal(14, 100, '120x80x50')), lisSev('B', pal(2, 100, '120x80x50'))]);
  for (const p of [byWeight, byVolume, byFloor]) {
    assert.deepStrictEqual(p.loads.map((l) => [l.lane, l.date, l.shipments]), [
      ['LIS-SEV', '2026-06-16', ['A']],
      ['LIS-SEV', '2026-06-18', ['B']],
    ]);
  }
  const fits = live.call('plan', [lisSev('A', pal(2, 4500, '120x80x100')), lisSev('B', pal(1, 500, '120x80x100'))]);
  assert.deepStrictEqual(fits.loads.map((l) => [l.date, l.shipments, l.kg]), [['2026-06-16', ['A', 'B'], 9500]]);
});

test('regression: dangerous goods: lower class first is kept apart; compatible goods share', T, () => {
  const dg = (id, cls, hour) => req({ id, customer: 'QUIMIBER', ready: `2026-06-16T${hour}:00`, pieces: [pal(2, 300, '120x80x100', { dg: cls })] });
  const apart = live.call('plan', [dg('PAINT', '3', '08'), dg('OXY', '5.1', '09')]);
  assert.deepStrictEqual(apart.loads.map((l) => [l.vehicle, l.shipments]), [[1, ['PAINT']], [2, ['OXY']]]);
  const share = live.call('plan', [dg('ACID', '8', '08'), dg('PAINT', 3, '09'), dg('GLUE', '3', '10'), req({ id: 'PLAIN', customer: 'QUIMIBER', ready: '2026-06-16T11:00' })]);
  assert.deepStrictEqual(share.loads.map((l) => [l.vehicle, l.shipments]), [[1, ['ACID', 'PAINT', 'GLUE', 'PLAIN']]]);
});

test('regression: shipments that cannot be planned are listed and take no room', T, () => {
  const s = withTables((t) => t.depots.depots.push({ code: 'FAO', name: 'Faro', country: 'PT' }));
  const p = s.call('plan', [
    req({ id: 'BIG', to: 'SEV', ready: '2026-06-16T09:00', pieces: [pal(16, 100, '120x80x100')] }),
    req({ id: 'NOWHERE', to: 'FAO', ready: '2026-06-16T09:30' }),
    req({ id: 'OK', to: 'SEV', ready: '2026-06-16T10:00', pieces: [pal(15, 100, '120x80x100')] }),
  ]);
  assert.deepStrictEqual(p.unplanned, [{ id: 'BIG', reason: 'TOO_LARGE' }, { id: 'NOWHERE', reason: 'NO_ROUTE' }]);
  assert.deepStrictEqual(Object.keys(p.shipments), ['OK']);
  assert.deepStrictEqual(p.loads.map((l) => [l.lane, l.date, l.shipments, l.positions]), [['LIS-SEV', '2026-06-16', ['OK'], 15]]);
});

test('regression: on a route over a hub, each lane is planned from the arrival before it', T, () => {
  const p = live.call('plan', [
    req({ id: 'A', ready: '2026-06-16T08:00', pieces: [pal(30)] }),
    req({ id: 'B', ready: '2026-06-16T08:30', pieces: [pal(30)] }),
    req({ id: 'C', to: 'BCN', ready: '2026-06-16T09:00', pieces: [pal(10)] }),
    req({ id: 'D', customer: 'PORTOFIX', from: 'OPO', to: 'BCN', ready: '2026-06-17T14:00', service: 'express', pieces: [pal(4, 300, '120x80x100')] }),
  ]);
  assert.deepStrictEqual(p.shipments.C, {
    legs: [
      { lane: 'LIS-MAD', from: 'LIS', to: 'MAD', depart: '2026-06-17', arrive: '2026-06-19', vehicle: 1 },
      { lane: 'MAD-BCN', from: 'MAD', to: 'BCN', depart: '2026-06-19', arrive: '2026-06-22', vehicle: 1 },
    ],
    eta: '2026-06-22',
  });
  assert.deepStrictEqual(p.shipments.D.legs.map((l) => `${l.lane}@${l.depart}#${l.vehicle}`), ['OPO-MAD@2026-06-17#1', 'MAD-BCN@2026-06-19#1']);
  assert.deepStrictEqual(p.loads.find((l) => l.lane === 'MAD-BCN').shipments, ['D', 'C']);
});

test('regression: plan checks its input', T, () => {
  assert.strictEqual(live.codeOf('plan', [req({ id: 'A' }), req({ id: 'A' })]), 'INVALID_SHIPMENT');
  assert.strictEqual(live.codeOf('plan', [req({ id: 'A' }), req({ id: 'B', customer: 'NOBODY' })]), 'UNKNOWN_CUSTOMER');
  assert.strictEqual(live.codeOf('plan', req()), 'INVALID_INPUT');
  assert.deepStrictEqual(live.call('plan', []), { loads: [], shipments: {}, unplanned: [] });
});

// ---------------------------------------------------------------- pricing (docs/pricing.md)

const QUOTE_EXAMPLE = { id: 'Q-1001', customer: 'RIBEIRA', from: 'LIS', to: 'MAD', ready: '2026-06-17T15:00', pieces: [{ count: 6, dims: '120x80x150', weight: '210 kg' }], accessorials: ['tail-lift'] };

test('regression: the quote example of docs/api.md', T, () => {
  assert.deepStrictEqual(live.call('quote', QUOTE_EXAMPLE), {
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

test('regression: band limits are inclusive, and the minimum charge applies', T, () => {
  const one = (weight) => req({ pieces: [{ count: 1, dims: '60x40x50', weight }] });
  const r = live.run([500, 501, 1000, 1001, 100, 20].map((w) => ({ call: 'quote', args: [one(w)] })));
  assert.deepStrictEqual(r.map((x) => [x.ok.chargeableKg, x.ok.freight]), [
    [500, 19500],
    [501, 15531],
    [1000, 31000],
    [1001, 26026],
    [100, 6500],
    [40, 6500],
  ]);
});

test('regression: the freight of a route over a hub is the sum of its legs', T, () => {
  const q = live.call('quote', req({ to: 'BCN' }));
  assert.deepStrictEqual(q.legs.map((l) => [l.lane, l.tariffFrom, l.charge]), [
    ['LIS-MAD', '2026-01-01', 19840],
    ['MAD-BCN', '2026-01-01', 19712],
  ]);
  assert.strictEqual(q.freight, 39552);
  assert.strictEqual(q.chargeableKg, 640);
});

test('regression: the tariff version and the fuel rate follow the departure day', T, () => {
  const r = live.run([
    { call: 'quote', args: [req({ ready: '2026-06-30T10:00' })] },
    { call: 'quote', args: [req({ ready: '2026-06-30T17:00' })] },
    { call: 'quote', args: [req({ ready: '2027-01-05T10:00' })] },
    { call: 'quote', args: [req({ from: 'MAD', to: 'LIS', customer: 'CASAMORA', ready: '2026-07-01T10:00' })] },
  ]);
  assert.deepStrictEqual(r.map((x) => [x.ok.legs[0].depart, x.ok.legs[0].tariffFrom, x.ok.freight, x.ok.fuelRate, x.ok.fuel]), [
    ['2026-06-30', '2026-01-01', 19840, 1325, 2629],
    ['2026-07-01', '2026-07-01', 20576, 1300, 2675],
    ['2027-01-05', '2027-01-01', 21120, 1400, 2957],
    ['2026-07-01', '2026-07-01', 20576, 1300, 2675],
  ]);
});

test('regression: express is 150% of the freight, and fuel is charged on that', T, () => {
  const q = live.call('quote', { ...QUOTE_EXAMPLE, service: 'express' });
  assert.deepStrictEqual([q.service, q.freight, q.fuel, q.net, q.eta], ['express', 112242, 14872, 130614, '2026-06-19']);
  assert.deepStrictEqual(q.legs.map((l) => l.charge), [74828]);
});

test('regression: accessorials are flat fees, in the order given', T, () => {
  const q = live.call('quote', req({ to: 'OPO', accessorials: ['appointment', 'tail-lift', 'residential'] }));
  assert.deepStrictEqual(q.accessorials, [
    { code: 'appointment', amount: 1500 },
    { code: 'tail-lift', amount: 3500 },
    { code: 'residential', amount: 2250 },
  ]);
  assert.strictEqual(q.net, q.freight + q.fuel + 7250);
});

test('regression: VAT: origin country rate, reverse charge only cross-border with a VAT number', T, () => {
  const r = live.run([
    { call: 'quote', args: [req({ to: 'OPO' })] },
    { call: 'quote', args: [req({ from: 'MAD', to: 'BCN' })] },
    { call: 'quote', args: [req()] },
    { call: 'quote', args: [req({ customer: 'MERCEARIA' })] },
    { call: 'quote', args: [req({ from: 'MAD', to: 'LIS', customer: 'CASAMORA' })] },
    { call: 'quote', args: [req({ from: 'MAD', to: 'LIS', customer: 'CERAMICAS' })] },
  ]);
  assert.deepStrictEqual(r.map((x) => x.ok.vatRate), [2300, 2100, 0, 2300, 2100, 0]);
  for (const { ok: q } of r) {
    assert.strictEqual(q.vat, Math.round((q.net * q.vatRate) / 10000));
    assert.strictEqual(q.total, q.net + q.vat);
  }
  // LIS-OPO, 640 kg: freight 640 x 19.80 = 126.72, fuel 13.25% = 16.79, VAT 23% of 143.51 = 33.0073
  assert.deepStrictEqual([r[0].ok.freight, r[0].ok.fuel, r[0].ok.vat, r[0].ok.total], [12672, 1679, 3301, 17652]);
});

test('regression: NO_TARIFF and NO_FUEL_INDEX', T, () => {
  const noJanuary = withTables((t) => {
    t.tariffs.tariffs = t.tariffs.tariffs.filter((v) => !(v.lane === 'LIS-MAD' && v.validFrom === '2026-01-01'));
  });
  assert.strictEqual(noJanuary.codeOf('quote', req()), 'NO_TARIFF');
  assert.strictEqual(noJanuary.call('quote', req({ ready: '2026-07-01T10:00' })).legs[0].tariffFrom, '2026-07-01');
  const noJune = withTables((t) => {
    delete t.fuel.index['2026-06'];
  });
  assert.strictEqual(noJune.codeOf('quote', req()), 'NO_FUEL_INDEX');
});

// ---------------------------------------------------------------- invoicing (docs/invoicing.md)

const INVOICE_EXAMPLE = [
  { id: 'RT-2201', customer: 'RIBEIRA', from: 'LIS', to: 'MAD', ready: '2026-09-01T10:00', pieces: [{ count: 6, dims: '120x80x150', weight: 210 }], legs: [{ lane: 'LIS-MAD', depart: '2026-09-01' }], promised: '2026-09-03', delivered: '2026-09-03' },
  { id: 'RT-2204', customer: 'RIBEIRA', from: 'LIS', to: 'OPO', ready: '2026-09-14T17:00', pieces: [{ count: 3, dims: '120x80x120', weight: 180 }], accessorials: ['appointment'], legs: [{ lane: 'LIS-OPO', depart: '2026-09-14' }], promised: '2026-09-15', delivered: '2026-09-16' },
];

test('regression: the invoice example of docs/invoicing.md (lines and totals)', T, () => {
  const inv = live.call('invoice', { customer: 'RIBEIRA', month: '2026-09', shipments: INVOICE_EXAMPLE, number: 'TL-2026-0142' });
  assert.deepStrictEqual([inv.number, inv.customer, inv.month], ['TL-2026-0142', 'RIBEIRA', '2026-09']);
  assert.deepStrictEqual(inv.lines.map(({ description, ...l }) => l), [
    { shipment: 'RT-2201', kind: 'freight', amount: 77562, vatRate: 0 },
    { shipment: 'RT-2201', kind: 'fuel', amount: 10277, vatRate: 0 },
    { shipment: 'RT-2204', kind: 'freight', amount: 18876, vatRate: 2300 },
    { shipment: 'RT-2204', kind: 'fuel', amount: 2501, vatRate: 2300 },
    { shipment: 'RT-2204', kind: 'accessorial', code: 'appointment', amount: 1500, vatRate: 2300 },
    { shipment: 'RT-2204', kind: 'credit', amount: -1888, vatRate: 2300 },
  ]);
  assert.deepStrictEqual(inv.vatGroups, [{ rate: 2300, net: 20989, vat: 4827 }, { rate: 0, net: 87839, vat: 0 }]);
  assert.deepStrictEqual([inv.net, inv.vat, inv.total], [108828, 4827, 113655]);
});

test('regression: an invoice holds the customer\'s records delivered in the month, by delivered day then id', T, () => {
  const inv = live.call('invoice', {
    customer: 'RIBEIRA',
    month: '2026-06',
    shipments: [
      rec({ id: 'R-B', delivered: '2026-06-18' }),
      rec({ id: 'R-A', delivered: '2026-06-18' }),
      rec({ id: 'R-C', ready: '2026-06-08T10:00', legs: [{ lane: 'LIS-MAD', depart: '2026-06-08' }], promised: '2026-06-10', delivered: '2026-06-10' }),
      rec({ id: 'R-OTHER', customer: 'ATLANTICO' }),
      rec({ id: 'R-MAY', ready: '2026-05-12T10:00', legs: [{ lane: 'LIS-MAD', depart: '2026-05-12' }], promised: '2026-05-14', delivered: '2026-05-14' }),
      rec({ id: 'R-ONROAD', delivered: undefined }),
      null,
    ],
  });
  assert.deepStrictEqual([...new Set(inv.lines.map((l) => l.shipment))], ['R-C', 'R-A', 'R-B']);
  assert.strictEqual(inv.number, 'DRAFT');
});

test('regression: late-delivery credits: 10% of the freight per working day late at the destination, at most 50%', T, () => {
  const credit = (delivered) => {
    const inv = live.call('invoice', { customer: 'RIBEIRA', month: delivered.slice(0, 7), shipments: [rec({ delivered })] });
    const lines = inv.lines.filter((l) => l.kind === 'credit');
    return [inv.lines[0].amount, lines.length ? lines[0].amount : null, inv.net];
  };
  assert.deepStrictEqual(credit('2026-06-19'), [19840, -1984, 19840 + 2629 - 1984]);
  assert.deepStrictEqual(credit('2026-06-22'), [19840, -3968, 19840 + 2629 - 3968]);
  assert.deepStrictEqual(credit('2026-07-27'), [19840, -9920, 19840 + 2629 - 9920]);
});

test('regression: no credit when on time, early, without a promised day, or late only over a weekend', T, () => {
  const lines = (over) => live.call('invoice', { customer: 'RIBEIRA', month: '2026-06', shipments: [rec(over)] }).lines.map((l) => l.kind);
  const plain = ['freight', 'fuel'];
  assert.deepStrictEqual(lines({ promised: '2026-06-18', delivered: '2026-06-18' }), plain);
  assert.deepStrictEqual(lines({ promised: '2026-06-19', delivered: '2026-06-18' }), plain);
  assert.deepStrictEqual(lines({ promised: undefined, delivered: '2026-06-26' }), plain);
  assert.deepStrictEqual(lines({ promised: '2026-06-19', delivered: '2026-06-20' }), plain);
});

test('regression: VAT groups, highest rate first', T, () => {
  const inv = live.call('invoice', {
    customer: 'CERAMICAS',
    month: '2026-06',
    shipments: [
      rec({ id: 'C-1', customer: 'CERAMICAS', from: 'MAD', to: 'BCN', legs: [{ lane: 'MAD-BCN', depart: '2026-06-16' }], promised: '2026-06-17', delivered: '2026-06-17' }),
      rec({ id: 'C-2', customer: 'CERAMICAS', from: 'LIS', to: 'OPO', legs: [{ lane: 'LIS-OPO', depart: '2026-06-16' }], promised: '2026-06-17', delivered: '2026-06-17' }),
      rec({ id: 'C-3', customer: 'CERAMICAS', from: 'MAD', to: 'LIS', legs: [{ lane: 'MAD-LIS', depart: '2026-06-16' }], promised: '2026-06-18', delivered: '2026-06-18' }),
    ],
  });
  assert.deepStrictEqual(inv.vatGroups.map((g) => g.rate), [2300, 2100, 0]);
  for (const g of inv.vatGroups) {
    assert.strictEqual(g.net, inv.lines.filter((l) => l.vatRate === g.rate).reduce((s, l) => s + l.amount, 0));
    assert.strictEqual(g.vat, Math.round((g.net * g.rate) / 10000));
  }
  assert.strictEqual(inv.total, inv.net + inv.vat);
  assert.deepStrictEqual(inv.vatGroups, [
    { rate: 2300, net: 14351, vat: 3301 },
    { rate: 2100, net: 22324, vat: 4688 },
    { rate: 0, net: 22469, vat: 0 },
  ]);
});

test('regression: express records and accessorials on the invoice', T, () => {
  const inv = live.call('invoice', { customer: 'RIBEIRA', month: '2026-06', shipments: [rec({ service: 'express', accessorials: ['residential', 'tail-lift'] })] });
  assert.deepStrictEqual(inv.lines.map((l) => [l.kind, l.code || null, l.amount]), [
    ['freight', null, 29760],
    ['fuel', null, 3943],
    ['accessorial', 'residential', 2250],
    ['accessorial', 'tail-lift', 3500],
  ]);
  assert.strictEqual(inv.total, 29760 + 3943 + 2250 + 3500);
});

test('regression: invoice input is checked', T, () => {
  const inv = (over, shipments = [rec()]) => live.codeOf('invoice', { customer: 'RIBEIRA', month: '2026-06', shipments, ...over });
  assert.strictEqual(inv({ customer: 'NOBODY' }), 'UNKNOWN_CUSTOMER');
  assert.strictEqual(inv({ month: '2026-13' }), 'INVALID_INPUT');
  assert.strictEqual(inv({ month: 'June' }), 'INVALID_INPUT');
  assert.strictEqual(inv({}, [rec({ legs: [{ lane: 'LIS-OPO', depart: '2026-06-16' }] })]), 'INVALID_SHIPMENT');
  assert.strictEqual(inv({}, [rec({ legs: [] })]), 'INVALID_SHIPMENT');
  assert.strictEqual(inv({}, [rec({ legs: [{ lane: 'LIS-NYC', depart: '2026-06-16' }] })]), 'UNKNOWN_LANE');
  assert.strictEqual(inv({}, [rec({ to: 'BCN', legs: [{ lane: 'LIS-MAD', depart: '2026-06-16' }, { lane: 'MAD-BCN', depart: '2026-06-15' }] })]), 'INVALID_SHIPMENT');
  assert.strictEqual(inv({}, [rec(), rec()]), 'INVALID_SHIPMENT');
  assert.deepStrictEqual(live.call('invoice', { customer: 'RIBEIRA', month: '2026-06', shipments: [rec({ customer: 'ATLANTICO', legs: 'broken' })] }).lines, []);
});

test('regression: an invoice with nothing to bill', T, () => {
  const inv = live.call('invoice', { customer: 'ATLANTICO', month: '2026-06', shipments: [rec()] });
  assert.deepStrictEqual([inv.number, inv.lines, inv.vatGroups, inv.net, inv.vat, inv.total, inv.period], ['DRAFT', [], [], 0, 0, 0, { from: '2026-06-01', to: '2026-06-30' }]);
});

// ---------------------------------------------------------------- dangerous goods (docs/dangerous-goods.md)

test('regression: dgCompatible with the lower class first', T, () => {
  const pairs = [['3', '5.1'], ['2.1', '2.3'], ['2.3', '2.1'], ['2.3', '3'], ['3', '2.3'], ['4.2', '5.2'], ['3', '8'], ['9', '5.1'], ['6.1', '8'], ['3', '3'], [3, 5.1], ['2.2', '2.1']];
  assert.deepStrictEqual(live.run(pairs.map((args) => ({ call: 'dgCompatible', args }))).map((r) => r.ok), [false, false, false, false, false, false, true, true, true, true, false, true]);
  assert.strictEqual(live.codeOf('dgCompatible', '7', '3'), 'INVALID_INPUT');
});

// ---------------------------------------------------------------- catalog (docs/data.md)

test('regression: broken tables are INVALID_CATALOG', T, () => {
  const cases = [
    (t) => t.depots.depots.push({ code: 'LIS', name: 'again', country: 'PT' }),
    (t) => (t.depots.depots[0].country = 'FR'),
    (t) => (t.depots.defaults.cutoff = '4pm'),
    (t) => (t.lanes.lanes[0].departs = ['Sat']),
    (t) => (t.lanes.lanes[0].transitDays = 0),
    (t) => (t.lanes.lanes[0].cutoff = '18h30'),
    (t) => (t.lanes.lanes[0].vehicle = 'barge'),
    (t) => t.tariffs.tariffs[0].bands.reverse(),
    (t) => t.tariffs.tariffs.push({ ...t.tariffs.tariffs[0] }),
    (t) => (t.holidays.local.XYZ = ['2026-01-02']),
    (t) => (t.fuel.index['2026-13'] = 100),
  ];
  const codes = live.run(cases.map((change) => {
    const t = tables();
    change(t);
    return { call: 'buildCatalog', args: [t] };
  })).map((r) => (r.error ? r.error.code : 'no error'));
  assert.deepStrictEqual(codes, cases.map(() => 'INVALID_CATALOG'));
});

test('regression: loadCatalog() reads the package\'s data/ tables', T, () => {
  const [a, b] = live.run([{ call: 'loadCatalog.quote', args: [QUOTE_EXAMPLE] }, { call: 'quote', args: [QUOTE_EXAMPLE] }]);
  assert.deepStrictEqual(a.ok, b.ok);
});

// ---------------------------------------------------------------- CLI (docs/cli.md)

test('regression: CLI quote and plan in JSON print the API results', T, () => {
  const q = cli(['quote', 'q.json', '--format', 'json'], { 'q.json': QUOTE_EXAMPLE });
  assert.strictEqual(q.status, 0, q.stderr);
  assert.deepStrictEqual(JSON.parse(q.stdout), live.call('quote', QUOTE_EXAMPLE));
  const requests = [req({ id: 'A', pieces: [pal(4)] }), req({ id: 'B', pieces: [pal(6)] })];
  const p = cli(['plan', 'p.json', '--format', 'json'], { 'p.json': requests });
  assert.strictEqual(p.status, 0, p.stderr);
  assert.deepStrictEqual(JSON.parse(p.stdout), live.call('plan', requests));
});

test('regression: CLI invoice as CSV', T, () => {
  const r = cli(['invoice', 'r.json', '--customer', 'RIBEIRA', '--month', '2026-09', '--format', 'csv'], { 'r.json': INVOICE_EXAMPLE });
  assert.strictEqual(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.strictEqual(lines.length, 7);
  assert.match(lines[1], /,RT-2201,freight,.*,0,775\.62$/);
  assert.match(lines[6], /,RT-2204,credit,.*,2300,-18\.88$/);
});

test('regression: CLI exit codes', T, () => {
  assert.strictEqual(cli(['teleport']).status, 2);
  assert.strictEqual(cli(['quote']).status, 2);
  assert.strictEqual(cli(['quote', 'q.json', '--colour', 'red'], { 'q.json': QUOTE_EXAMPLE }).status, 2);
  const r = cli(['quote', 'q.json'], { 'q.json': { ...QUOTE_EXAMPLE, customer: 'NOBODY' } });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /^error UNKNOWN_CUSTOMER: /);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { tidelane, tables, catalog, request, throwsCode } = require('./helpers');

test('the routing example of docs/routing.md', () => {
  const early = tidelane.route(catalog(), request({ ready: '2026-06-17T15:00' }));
  assert.deepStrictEqual(early, {
    legs: [{ lane: 'LIS-MAD', from: 'LIS', to: 'MAD', depart: '2026-06-17', arrive: '2026-06-19' }],
    eta: '2026-06-19',
    km: 625,
  });
  const late = tidelane.route(catalog(), request({ ready: '2026-06-17T16:30' }));
  assert.strictEqual(late.legs[0].depart, '2026-06-18');
  assert.strictEqual(late.eta, '2026-06-22');
});

test('ready exactly at the cutoff still makes the departure', () => {
  assert.strictEqual(tidelane.route(catalog(), request({ ready: '2026-06-17T16:00' })).legs[0].depart, '2026-06-17');
  assert.strictEqual(tidelane.route(catalog(), request({ ready: '2026-06-17T16:01' })).legs[0].depart, '2026-06-18');
});

test('ready on a weekend leaves on the next departure day', () => {
  const r = tidelane.route(catalog(), request({ ready: '2026-06-20T09:00' }));
  assert.strictEqual(r.legs[0].depart, '2026-06-22');
});

test('a route over a hub', () => {
  const r = tidelane.route(catalog(), request({ from: 'LIS', to: 'BCN', ready: '2026-06-16T10:00' }));
  assert.deepStrictEqual(r.legs.map((l) => [l.lane, l.depart, l.arrive]), [
    ['LIS-MAD', '2026-06-16', '2026-06-18'],
    ['MAD-BCN', '2026-06-18', '2026-06-19'],
  ]);
  assert.strictEqual(r.km, 1245);
});

test('no departures on a national holiday', () => {
  // 10 June is a holiday in Portugal: nothing leaves Lisbon.
  const r = tidelane.route(catalog(), request({ ready: '2026-06-10T09:00' }));
  assert.strictEqual(r.legs[0].depart, '2026-06-11');
});

test('a destination with no lanes in is NO_ROUTE', () => {
  const t = tables();
  t.depots.depots.push({ code: 'FAO', name: 'Faro', country: 'PT' });
  throwsCode(assert, () => tidelane.route(tidelane.buildCatalog(t), request({ to: 'FAO' })), 'NO_ROUTE');
});

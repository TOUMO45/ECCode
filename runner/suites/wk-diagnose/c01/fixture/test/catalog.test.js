'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseDate } = require('../src/calendar/days');
const { tidelane, tables, catalog, throwsCode } = require('./helpers');

test('the live tables load', () => {
  const c = catalog();
  assert.strictEqual(c.depots.length, 7);
  assert.strictEqual(c.lanes.length, 20);
  assert.strictEqual(c.customer('RIBEIRA').vatNumber, 'PT509876543');
  assert.strictEqual(c.customer('MERCEARIA').vatNumber, null);
});

test('loadCatalog and buildCatalog agree', () => {
  const built = tidelane.buildCatalog(tables());
  assert.deepStrictEqual(built.lanes.map((l) => l.id), catalog().lanes.map((l) => l.id));
});

test('a depot without a cutoff uses the network default', () => {
  const c = catalog();
  assert.strictEqual(c.depot('LIS').cutoff, '16:00');
  assert.strictEqual(c.lane('LIS-MAD').cutoff, '16:00');
});

test('a lane cutoff wins', () => {
  assert.strictEqual(catalog().lane('LIS-OPO').cutoff, '18:30');
  assert.strictEqual(catalog().lane('MAD-BCN').cutoff, '19:00');
});

test('tariff versions: the latest validFrom on or before the day', () => {
  const c = catalog();
  assert.strictEqual(c.tariff('LIS-MAD', parseDate('2026-06-30')).validFrom, '2026-01-01');
  assert.strictEqual(c.tariff('LIS-MAD', parseDate('2026-07-01')).validFrom, '2026-07-01');
  assert.strictEqual(c.tariff('LIS-MAD', parseDate('2027-03-01')).validFrom, '2027-01-01');
  assert.strictEqual(c.tariff('MAD-LIS', parseDate('2026-07-15')).validFrom, '2026-07-01');
  throwsCode(assert, () => c.tariff('LIS-MAD', parseDate('2025-12-31')), 'NO_TARIFF');
});

test('fuel rates by month', () => {
  assert.strictEqual(catalog().fuelRate(parseDate('2026-06-17')), 1325);
  throwsCode(assert, () => catalog().fuelRate(parseDate('2025-12-17')), 'NO_FUEL_INDEX');
});

test('broken tables are refused', () => {
  const cases = [
    (t) => t.depots.depots.push({ code: 'LIS', name: 'again', country: 'PT' }),
    (t) => (t.depots.depots[0].country = 'FR'),
    (t) => (t.depots.defaults.cutoff = '5pm'),
    (t) => (t.lanes.lanes[0].departs = ['Sat']),
    (t) => (t.lanes.lanes[0].to = 'NYC'),
    (t) => (t.lanes.lanes[0].vehicle = 'barge'),
    (t) => t.tariffs.tariffs[0].bands.reverse(),
    (t) => (t.tariffs.tariffs[0].lane = 'LIS-NYC'),
    (t) => t.tariffs.tariffs.push({ ...t.tariffs.tariffs[0] }),
    (t) => (t.holidays.local.XYZ = ['2026-01-02']),
    (t) => (t.holidays.national.PT[0] = '2026-02-30'),
    (t) => (t.fuel.index['2026-13'] = 100),
    (t) => t.customers.customers.push({ id: 'RIBEIRA', name: 'x', country: 'PT' }),
  ];
  for (const change of cases) {
    const t = tables();
    change(t);
    throwsCode(assert, () => tidelane.buildCatalog(t), 'INVALID_CATALOG');
  }
});

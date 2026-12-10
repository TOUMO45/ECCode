'use strict';
const test = require('node:test');
const assert = require('node:assert');
const days = require('../src/calendar/days');
const { parseClock, parseStamp } = require('../src/calendar/clock');
const { tidelane, catalog, throwsCode } = require('./helpers');

test('dates round-trip and impossible dates are refused', () => {
  assert.strictEqual(days.formatDay(days.parseDate('2026-06-17')), '2026-06-17');
  assert.strictEqual(days.parseDate('1970-01-01'), 0);
  throwsCode(assert, () => days.parseDate('2026-02-30'), 'INVALID_INPUT');
  throwsCode(assert, () => days.parseDate('2026-6-17'), 'INVALID_INPUT');
});

test('weekdays', () => {
  assert.strictEqual(days.weekdayName(days.parseDate('2026-06-17')), 'Wed');
  assert.strictEqual(days.weekdayName(days.parseDate('2026-01-04')), 'Sun');
  assert.strictEqual(days.isWeekday(days.parseDate('2026-06-20')), false);
});

test('month ranges', () => {
  assert.deepStrictEqual(Object.values(days.monthRange('2026-02')).map(days.formatDay), ['2026-02-01', '2026-02-28']);
  assert.deepStrictEqual(Object.values(days.monthRange('2028-02')).map(days.formatDay), ['2028-02-01', '2028-02-29']);
  assert.deepStrictEqual(Object.values(days.monthRange('2026-04')).map(days.formatDay), ['2026-04-01', '2026-04-30']);
  assert.deepStrictEqual(Object.values(days.monthRange('2026-05')).map(days.formatDay), ['2026-05-01', '2026-05-31']);
  throwsCode(assert, () => days.monthRange('2026-13'), 'INVALID_INPUT');
});

test('clock times and timestamps', () => {
  assert.strictEqual(parseClock('16:00'), 960);
  assert.deepStrictEqual(parseStamp('2026-06-17T08:05'), { day: days.parseDate('2026-06-17'), minutes: 485 });
  throwsCode(assert, () => parseClock('24:00'), 'INVALID_INPUT');
  throwsCode(assert, () => parseStamp('2026-06-17T08:05Z'), 'INVALID_INPUT');
});

test('national holidays are not working days', () => {
  const lis = tidelane.depotCalendar(catalog(), 'LIS');
  assert.strictEqual(lis.isWorkingDay('2026-06-10'), false);
  assert.strictEqual(lis.isWorkingDay('2026-06-11'), true);
  const mad = tidelane.depotCalendar(catalog(), 'MAD');
  assert.strictEqual(mad.isWorkingDay('2026-12-08'), false);
  assert.strictEqual(mad.isWorkingDay('2026-06-10'), true);
});

test('a depot\'s own local holidays are not working days there', () => {
  assert.strictEqual(tidelane.depotCalendar(catalog(), 'MAD').isWorkingDay('2026-05-15'), false);
  assert.strictEqual(tidelane.depotCalendar(catalog(), 'OPO').isWorkingDay('2026-06-24'), false);
});

test('adding working days skips weekends and holidays', () => {
  const lis = tidelane.depotCalendar(catalog(), 'LIS');
  assert.strictEqual(lis.addWorkingDays('2026-06-17', 0), '2026-06-17');
  assert.strictEqual(lis.addWorkingDays('2026-06-17', 1), '2026-06-18');
  assert.strictEqual(lis.addWorkingDays('2026-06-19', 1), '2026-06-22');
  assert.strictEqual(lis.addWorkingDays('2026-06-08', 2), '2026-06-11');
});

test('working days between two days', () => {
  const mad = tidelane.depotCalendar(catalog(), 'MAD');
  assert.strictEqual(mad.workingDaysBetween('2026-06-17', '2026-06-17'), 0);
  assert.strictEqual(mad.workingDaysBetween('2026-06-17', '2026-06-16'), 0);
  assert.strictEqual(mad.workingDaysBetween('2026-06-17', '2026-06-22'), 3);
  assert.strictEqual(mad.workingDaysBetween('2026-12-04', '2026-12-09'), 2);
});

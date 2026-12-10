'use strict';
// Section 10 (R45, R46): day passes, what they cover, and the daily cap.
// March 2027: Mon 1, Tue 2, Wed 3, Thu 4, Sat 6, Wed 17 (a holiday where the test says so).
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, input, booking, noShow, cancelled, dayPass, line, ofKind, bk } = require('./helper');

test('passes: a day pass costs 3500 on a workday and 2500 on a weekend day or holiday; lines by date (R45, R59)', () => {
  const res = run(input({ holidays: ['2027-03-17'], events: [dayPass('2027-03-17'), dayPass('2027-03-06'), dayPass('2027-03-02')] }));
  assert.deepEqual(ofKind(res, 'day_pass'), [
    { kind: 'day_pass', ref: 'ana/2027-03-02', credits: 0, amount: 3500 },
    { kind: 'day_pass', ref: 'ana/2027-03-06', credits: 0, amount: 2500 },
    { kind: 'day_pass', ref: 'ana/2027-03-17', credits: 0, amount: 2500 },
  ]);
});

test('passes: a day pass covers that day\'s pod and huddle blocks, added blocks included (R28, R33)', () => {
  const res = run(input({ events: [dayPass('2027-03-02'), booking('h1', 'huddle', '2027-03-02T16:45', '2027-03-02T17:00'), booking('p1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00')] }));
  assert.deepEqual(bk(res, 'h1'), { credits: 0, amount: 0 });
  assert.deepEqual(bk(res, 'p1'), { credits: 0, amount: 0 });
});

test('passes: a day pass does not cover board or studio (R33, R64)', () => {
  const res = run(input({ events: [dayPass('2027-03-02'), booking('d1', 'board', '2027-03-02T10:00', '2027-03-02T11:00'), booking('s1', 'studio', '2027-03-02T13:00', '2027-03-02T15:00')] }));
  assert.deepEqual(bk(res, 'd1'), { credits: 0, amount: 8940 });
  assert.deepEqual(bk(res, 's1'), { credits: 0, amount: 15800 });
});

test('passes: a day pass covers only its own member and date (R33)', () => {
  const res = run(input({
    plan: 'team', seats: 2, members: ['ana', 'ben'],
    events: [dayPass('2027-03-02'), booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00', { member: 'ben' }), booking('a1', 'pod', '2027-03-03T10:00', '2027-03-03T11:00')],
  }));
  assert.deepEqual(bk(res, 'b1'), { credits: 8, amount: 0 });
  assert.deepEqual(bk(res, 'a1'), { credits: 8, amount: 0 });
});

test('passes: the daily cap takes off pod and huddle cash above the day-pass price (R46)', () => {
  // eight peak huddle blocks: 7320; workday cap 3500
  const res = run(input({ events: [booking('h1', 'huddle', '2027-03-02T09:00', '2027-03-02T11:00')] }));
  assert.deepEqual(bk(res, 'h1'), { credits: 0, amount: 7320 });
  assert.deepEqual(line(res, 'daily_cap', 'ana/2027-03-02'), { kind: 'daily_cap', ref: 'ana/2027-03-02', credits: 0, amount: -3820 });
});

test('passes: the daily cap on a weekend day is 2500 (R45, R46)', () => {
  // twelve off-peak pod blocks: 2940
  const res = run(input({ events: [booking('p1', 'pod', '2027-03-06T10:00', '2027-03-06T13:00')] }));
  assert.equal(line(res, 'daily_cap', 'ana/2027-03-06').amount, -440);
});

test('passes: on a holiday, blocks are off-peak and the daily cap is 2500 (R4, R45, R46)', () => {
  const res = run(input({ holidays: ['2027-03-17'], events: [booking('p1', 'pod', '2027-03-17T10:00', '2027-03-17T13:00')] }));
  assert.deepEqual(bk(res, 'p1'), { credits: 0, amount: 2940 });
  assert.equal(line(res, 'daily_cap', 'ana/2027-03-17').amount, -440);
});

test('passes: the daily cap adds up the day\'s booking lines after the room discount (R46, R48)', () => {
  // core: the Monday board takes all 160 credits (20 peak blocks x 8). Tuesday: huddle 7320 - 732 = 6588, pod 790 - 79 = 711.
  const res = run(input({
    plan: 'core',
    events: [booking('d1', 'board', '2027-03-01T09:00', '2027-03-01T14:00'), booking('h1', 'huddle', '2027-03-02T09:00', '2027-03-02T11:00'), booking('p1', 'pod', '2027-03-02T11:00', '2027-03-02T11:30')],
  }));
  assert.deepEqual(bk(res, 'd1'), { credits: 160, amount: 0 });
  assert.deepEqual(bk(res, 'h1'), { credits: 0, amount: 6588 });
  assert.deepEqual(bk(res, 'p1'), { credits: 0, amount: 711 });
  assert.equal(line(res, 'daily_cap', 'ana/2027-03-02').amount, -3799);
});

test('passes: board and studio bookings are not in the daily cap (R46)', () => {
  const res = run(input({
    events: [booking('p1', 'pod', '2027-03-02T10:00', '2027-03-02T12:00'), booking('d1', 'board', '2027-03-02T13:00', '2027-03-02T14:00'), booking('s1', 'studio', '2027-03-02T14:00', '2027-03-02T16:00')],
  }));
  assert.equal(bk(res, 'p1').amount, 3160);
  assert.equal(ofKind(res, 'daily_cap').length, 0);
});

test('passes: no-show bookings count toward the daily cap, no-show fees do not (R46)', () => {
  // 3160 (first no-show, no fee) + 395 (second no-show, fee 1500) = 3555 -> cap 55
  const res = run(input({ events: [noShow('n1', 'pod', '2027-03-03T10:00', '2027-03-03T12:00'), noShow('n2', 'pod', '2027-03-03T13:00', '2027-03-03T13:15')] }));
  assert.equal(line(res, 'no_show_fee', 'n2').amount, 1500);
  assert.equal(line(res, 'daily_cap', 'ana/2027-03-03').amount, -55);
});

test('passes: late-cancel fees are not in the daily cap (R46)', () => {
  const res = run(input({ events: [booking('p1', 'pod', '2027-03-02T10:00', '2027-03-02T12:00'), cancelled('h1', 'huddle', '2027-03-02T13:00', '2027-03-02T14:00', '2027-03-02T09:00')] }));
  assert.equal(line(res, 'late_cancel', 'h1').amount, 1830);
  assert.equal(ofKind(res, 'daily_cap').length, 0);
});

test('passes: daily caps are one line per member and date, ordered by date (R46, R59)', () => {
  const res = run(input({ events: [booking('p1', 'pod', '2027-03-06T10:00', '2027-03-06T13:00'), booking('h1', 'huddle', '2027-03-02T09:00', '2027-03-02T11:00')] }));
  assert.deepEqual(ofKind(res, 'daily_cap'), [
    { kind: 'daily_cap', ref: 'ana/2027-03-02', credits: 0, amount: -3820 },
    { kind: 'daily_cap', ref: 'ana/2027-03-06', credits: 0, amount: -440 },
  ]);
});

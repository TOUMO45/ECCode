'use strict';
// Sections 2 and 6 (R4-R6, R27-R31): clock blocks, peak and off-peak, room minimums.
// All on a payg account (no credits, no room discount), so a booking line is the plain cash price of its blocks.
// March 2027: Mon 1, Tue 2, Wed 3, Sat 6, Sun 7, Wed 17.
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, input, booking, bk } = require('./helper');

const one = (b, more = {}) => run(input({ events: [b], ...more }));

test('blocks: a booking bills the clock blocks it spans: 08:50-09:20 is three blocks (R27)', () => {
  // 08:45 off-peak 245, 09:00 peak 395, 09:15 peak 395
  assert.deepEqual(bk(one(booking('b1', 'pod', '2027-03-02T08:50', '2027-03-02T09:20')), 'b1'), { credits: 0, amount: 1035 });
});

test('blocks: a booking inside one clock block bills that block (R27)', () => {
  assert.deepEqual(bk(one(booking('b1', 'pod', '2027-03-02T10:05', '2027-03-02T10:10')), 'b1'), { credits: 0, amount: 395 });
});

test('blocks: an end on a block boundary does not bill the next block (R27)', () => {
  // 09:00, 09:15, 09:30, 09:45: four peak blocks
  assert.deepEqual(bk(one(booking('b1', 'pod', '2027-03-02T09:00', '2027-03-02T10:00')), 'b1'), { credits: 0, amount: 1580 });
});

test('blocks: a booking that spans more than its length suggests bills every block (R27)', () => {
  // 13:10-14:05 (55 minutes) spans 13:00, 13:15, 13:30, 13:45, 14:00: five peak board blocks
  assert.deepEqual(bk(one(booking('b1', 'board', '2027-03-02T13:10', '2027-03-02T14:05')), 'b1'), { credits: 0, amount: 11175 });
});

test('blocks: peak starts at 09:00 on a workday (R6, R30)', () => {
  // Wednesday huddle 08:30, 08:45 off-peak (610), 09:00, 09:15 peak (915)
  assert.deepEqual(bk(one(booking('b1', 'huddle', '2027-03-03T08:30', '2027-03-03T09:30')), 'b1'), { credits: 0, amount: 3050 });
});

test('blocks: peak ends at 17:00, the 17:00 block is off-peak (R6, R30)', () => {
  // 16:30, 16:45 peak (395); 17:00, 17:15 off-peak (245)
  assert.deepEqual(bk(one(booking('b1', 'pod', '2027-03-02T16:30', '2027-03-02T17:30')), 'b1'), { credits: 0, amount: 1280 });
});

test('blocks: Saturday and Sunday are off-peak all day (R4, R6)', () => {
  assert.deepEqual(bk(one(booking('b1', 'pod', '2027-03-06T10:00', '2027-03-06T11:00')), 'b1'), { credits: 0, amount: 980 });
  assert.deepEqual(bk(one(booking('b1', 'pod', '2027-03-07T16:30', '2027-03-07T17:15')), 'b1'), { credits: 0, amount: 735 });
});

test('blocks: a holiday on a weekday is off-peak all day; the next day is not (R4, R6)', () => {
  const res = run(input({ holidays: ['2027-03-17'], events: [booking('h1', 'pod', '2027-03-17T10:00', '2027-03-17T11:00'), booking('h2', 'pod', '2027-03-18T10:00', '2027-03-18T11:00')] }));
  assert.deepEqual(bk(res, 'h1'), { credits: 0, amount: 980 });
  assert.deepEqual(bk(res, 'h2'), { credits: 0, amount: 1580 });
});

test('blocks: a board booking short of its minimum gets blocks added after its last block (R28, example A)', () => {
  // spans 16:15, 16:30, 16:45 (peak 2235 each), adds 17:00 (off-peak 1490)
  assert.deepEqual(bk(one(booking('b1', 'board', '2027-03-09T16:20', '2027-03-09T16:50')), 'b1'), { credits: 0, amount: 8195 });
});

test('blocks: an added block is priced by its own start time, here moving into peak (R28, R30)', () => {
  // spans 08:30, 08:45 (off-peak 1490), 09:00 (peak 2235); adds 09:15 (peak 2235)
  assert.deepEqual(bk(one(booking('b1', 'board', '2027-03-02T08:40', '2027-03-02T09:05')), 'b1'), { credits: 0, amount: 7450 });
});

test('blocks: the huddle minimum is two blocks (R28)', () => {
  // spans 16:45 (peak 915), adds 17:00 (off-peak 610)
  assert.deepEqual(bk(one(booking('b1', 'huddle', '2027-03-02T16:45', '2027-03-02T17:00')), 'b1'), { credits: 0, amount: 1525 });
});

test('blocks: a studio booking bills at least eight blocks at its flat price (R28)', () => {
  assert.deepEqual(bk(one(booking('b1', 'studio', '2027-03-02T10:00', '2027-03-02T10:30')), 'b1'), { credits: 0, amount: 15800 });
});

test('blocks: added blocks may run past closing time and are off-peak (R28)', () => {
  // spans 21:30, 21:45, adds 22:00, 22:15: four off-peak board blocks
  assert.deepEqual(bk(one(booking('b1', 'board', '2027-03-02T21:30', '2027-03-02T22:00')), 'b1'), { credits: 0, amount: 5960 });
});

test('blocks: two bookings that span the same clock block each bill it (R31)', () => {
  const res = run(input({ events: [booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:10'), booking('b2', 'pod', '2027-03-02T10:10', '2027-03-02T10:20')] }));
  assert.deepEqual(bk(res, 'b1'), { credits: 0, amount: 395 });
  assert.deepEqual(bk(res, 'b2'), { credits: 0, amount: 790 });
});

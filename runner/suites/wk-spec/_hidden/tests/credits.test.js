'use strict';
// Sections 7 and 8 (R32-R41): paying blocks with credits, buckets, expiry, the team member limit, month end.
// March 2027: Mon 1, Tue 2, Wed 3, Thu 4, Fri 5, Sat 6, Mon 8, Wed 10, Thu 11, Tue 16, Sat 20.
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, input, booking, noShow, cancelled, dayPass, planChange, bk } = require('./helper');

test('credits: flex pays pod blocks with credits, 2 per peak block (R34)', () => {
  const res = run(input({ plan: 'flex', events: [booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00')] }));
  assert.deepEqual(bk(res, 'b1'), { credits: 8, amount: 0 });
  assert.deepEqual(res.credits, { carriedIn: 0, granted: 40, used: 8, expired: 0, forfeited: 12, carriedOut: 20, carriedOutExpires: '2027-04-30' });
});

test('credits: credit costs follow the room and peak or off-peak of each block (R30)', () => {
  const res = run(input({ plan: 'flex', events: [booking('h1', 'huddle', '2027-03-06T10:00', '2027-03-06T11:00'), booking('d1', 'board', '2027-03-02T08:30', '2027-03-02T09:30')] }));
  assert.deepEqual(bk(res, 'h1'), { credits: 8, amount: 0 }); // 4 off-peak huddle blocks x 2
  assert.deepEqual(bk(res, 'd1'), { credits: 26, amount: 0 }); // 5 + 5 off-peak, 8 + 8 peak
});

test('credits: a block is all credits or all cash, and a later cheaper block can still use credits (R34, R36)', () => {
  // 41 credits: d1's first five peak blocks take 40, its sixth (8) is cash. p1's 16:45 block (2) is cash, its 17:00 block (1) takes the last credit.
  const res = run(input({
    plan: 'flex', carryover: [{ credits: 1, expires: '2027-03-31' }],
    events: [booking('d1', 'board', '2027-03-01T10:00', '2027-03-01T11:30'), booking('p1', 'pod', '2027-03-01T16:45', '2027-03-01T17:15')],
  }));
  assert.deepEqual(bk(res, 'd1'), { credits: 40, amount: 2235 });
  assert.deepEqual(bk(res, 'p1'), { credits: 1, amount: 395 });
  assert.deepEqual(res.credits, { carriedIn: 1, granted: 40, used: 41, expired: 0, forfeited: 0, carriedOut: 0, carriedOutExpires: null });
});

test('credits: the bucket that expires first is used first, whatever the input order (R39)', () => {
  // 2 Mar: 5 from the bucket expiring 5 Mar, 3 from the one expiring 20 Mar. 10 Mar: its last 7, then 1 from the grant.
  const res = run(input({
    plan: 'core', carryover: [{ credits: 10, expires: '2027-03-20' }, { credits: 5, expires: '2027-03-05' }],
    events: [booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00'), booking('b2', 'pod', '2027-03-10T10:00', '2027-03-10T11:00')],
  }));
  assert.deepEqual(res.credits, { carriedIn: 15, granted: 160, used: 16, expired: 0, forfeited: 79, carriedOut: 80, carriedOutExpires: '2027-04-30' });
});

test('credits: a carry-in bucket is usable on its expiry date, not after it (R38)', () => {
  const res = run(input({
    plan: 'flex', carryover: [{ credits: 20, expires: '2027-03-10' }],
    events: [booking('b1', 'pod', '2027-03-10T10:00', '2027-03-10T10:15'), booking('b2', 'pod', '2027-03-11T10:00', '2027-03-11T10:15')],
  }));
  assert.deepEqual(res.credits, { carriedIn: 20, granted: 40, used: 4, expired: 18, forfeited: 18, carriedOut: 20, carriedOutExpires: '2027-04-30' });
});

test('credits: one block may take credits from two buckets (R39, example B)', () => {
  // 08:45 off-peak: 1 from the bucket; 09:00 peak: its last 1 and 1 from the grant
  const res = run(input({ plan: 'core', carryover: [{ credits: 2, expires: '2027-03-05' }], events: [booking('b1', 'pod', '2027-03-04T08:45', '2027-03-04T09:15')] }));
  assert.deepEqual(bk(res, 'b1'), { credits: 3, amount: 0 });
  assert.deepEqual(res.credits, { carriedIn: 2, granted: 160, used: 3, expired: 0, forfeited: 79, carriedOut: 80, carriedOutExpires: '2027-04-30' });
});

test('credits: after its expiry a carry-in bucket pays nothing, and what is left expires (R38, R41)', () => {
  const res = run(input({
    plan: 'payg', carryover: [{ credits: 10, expires: '2027-03-05' }],
    events: [booking('b1', 'pod', '2027-03-05T10:00', '2027-03-05T10:15'), booking('b2', 'pod', '2027-03-08T10:00', '2027-03-08T10:15')],
  }));
  assert.deepEqual(bk(res, 'b1'), { credits: 2, amount: 0 });
  assert.deepEqual(bk(res, 'b2'), { credits: 0, amount: 395 });
  assert.deepEqual(res.credits, { carriedIn: 10, granted: 0, used: 2, expired: 8, forfeited: 0, carriedOut: 0, carriedOutExpires: null });
});

test('credits: studio blocks are always cash, with no room discount (R35, R47)', () => {
  const res = run(input({ plan: 'core', events: [booking('s1', 'studio', '2027-03-02T10:00', '2027-03-02T12:00')] }));
  assert.deepEqual(bk(res, 's1'), { credits: 0, amount: 15800 });
  assert.equal(res.credits.used, 0);
});

test('credits: bookings are paid in start order, not input order (R32)', () => {
  // 40 credits: the Wednesday board takes 32, the Thursday one gets 8 for its first block and pays 3 x 2235
  const res = run(input({ plan: 'flex', events: [booking('late', 'board', '2027-03-04T10:00', '2027-03-04T11:00'), booking('early', 'board', '2027-03-03T10:00', '2027-03-03T11:00')] }));
  assert.deepEqual(bk(res, 'early'), { credits: 32, amount: 0 });
  assert.deepEqual(bk(res, 'late'), { credits: 8, amount: 6705 });
});

test('credits: bookings with the same start are paid in id order, by code units ("B" before "a") (R32)', () => {
  // "a" was cancelled 30 minutes ahead: a no-show (paid like a used booking), and outside the overlap check
  const res = run(input({ plan: 'flex', events: [cancelled('a', 'board', '2027-03-02T10:00', '2027-03-02T11:00', '2027-03-02T09:30'), booking('B', 'board', '2027-03-02T10:00', '2027-03-02T11:00')] }));
  assert.deepEqual(bk(res, 'B'), { credits: 32, amount: 0 });
  assert.deepEqual(bk(res, 'a'), { credits: 8, amount: 6705 });
});

test('credits: a later segment\'s grant cannot pay before the segment starts (R24, R38)', () => {
  // payg until 15 Mar, core from 16 Mar: core grants floor(160 x 16 / 31) = 82
  const res = run(input({ plan: 'payg', events: [planChange('2027-03-16', 'core'), booking('b1', 'pod', '2027-03-10T10:00', '2027-03-10T10:15'), booking('b2', 'pod', '2027-03-16T10:00', '2027-03-16T10:15')] }));
  assert.deepEqual(bk(res, 'b1'), { credits: 0, amount: 395 });
  assert.deepEqual(bk(res, 'b2'), { credits: 2, amount: 0 });
  assert.equal(res.credits.granted, 82);
});

test('credits: an earlier segment\'s grant stays usable after a change, and the last plan\'s cap decides the carry-out (R38, R41)', () => {
  // flex for 15 days grants floor(40 x 15 / 31) = 19; payg on the last day has a cap of 0
  const res = run(input({ plan: 'flex', events: [planChange('2027-03-16', 'payg'), booking('b1', 'pod', '2027-03-20T10:00', '2027-03-20T11:00')] }));
  assert.deepEqual(bk(res, 'b1'), { credits: 4, amount: 0 });
  assert.deepEqual(res.credits, { carriedIn: 0, granted: 19, used: 4, expired: 0, forfeited: 15, carriedOut: 0, carriedOutExpires: null });
});

test('credits: each segment\'s grant is floored, not rounded (R24)', () => {
  // flex 15 days: 19.35 -> 19; core 16 days: 82.58 -> 82
  const res = run(input({ plan: 'flex', events: [planChange('2027-03-16', 'core')] }));
  assert.equal(res.credits.granted, 101);
});

test('credits: the carry-over cap is the cap of the plan in effect on the last day (R41)', () => {
  // core 19 days grants 98, flex 12 days grants 15; flex's cap is 20
  const res = run(input({ plan: 'core', events: [planChange('2027-03-20', 'flex')] }));
  assert.deepEqual(res.credits, { carriedIn: 0, granted: 113, used: 0, expired: 0, forfeited: 93, carriedOut: 20, carriedOutExpires: '2027-04-30' });
});

test('credits: carried-out credits expire on the last day of the next month, across years and leap days (R41)', () => {
  assert.equal(run(input({ month: '2027-12', plan: 'flex' })).credits.carriedOutExpires, '2028-01-31');
  assert.equal(run(input({ month: '2028-01', plan: 'flex' })).credits.carriedOutExpires, '2028-02-29');
  assert.equal(run(input({ month: '2027-01', plan: 'flex' })).credits.carriedOutExpires, '2027-02-28');
});

test('credits: a team member may use at most floor(40 % of carried-in + granted) credits (R40)', () => {
  // limit floor(0.4 x (7 + 120)) = 50. a1: six peak board blocks (48), the 7th and 8th would pass 50: cash 4470, less 15 % (670.5 -> 671).
  // a2: 48 + 2 = 50 fits. a3: 52 would not: cash 395 less 59. ben still uses credits from the shared pool.
  const res = run(input({
    plan: 'team', seats: 1, members: ['ana', 'ben'], carryover: [{ credits: 7, expires: '2027-03-31' }],
    events: [
      booking('a1', 'board', '2027-03-02T09:00', '2027-03-02T11:00'),
      booking('a2', 'pod', '2027-03-03T10:00', '2027-03-03T10:15'),
      booking('a3', 'pod', '2027-03-04T10:00', '2027-03-04T10:15'),
      booking('b1', 'pod', '2027-03-04T11:00', '2027-03-04T11:15', { member: 'ben' }),
    ],
  }));
  assert.deepEqual(bk(res, 'a1'), { credits: 48, amount: 3799 });
  assert.deepEqual(bk(res, 'a2'), { credits: 2, amount: 0 });
  assert.deepEqual(bk(res, 'a3'), { credits: 0, amount: 336 });
  assert.deepEqual(bk(res, 'b1'), { credits: 2, amount: 0 });
  assert.deepEqual(res.credits, { carriedIn: 7, granted: 120, used: 52, expired: 0, forfeited: 15, carriedOut: 60, carriedOutExpires: '2027-04-30' });
});

test('credits: the shared team pool can run out before a member reaches the limit (R34, R40)', () => {
  // limit 48 each; x1 and x2 take 48 each, leaving 24 for x3: three blocks, the fourth is cash 2235 less 15 % (335.25 -> 335)
  const res = run(input({
    plan: 'team', seats: 1, members: ['ana', 'ben', 'cy'],
    events: [
      booking('x1', 'board', '2027-03-01T09:00', '2027-03-01T10:30'),
      booking('x2', 'board', '2027-03-01T09:00', '2027-03-01T10:30', { member: 'ben' }),
      booking('x3', 'board', '2027-03-02T10:00', '2027-03-02T11:00', { member: 'cy' }),
    ],
  }));
  assert.deepEqual(bk(res, 'x1'), { credits: 48, amount: 0 });
  assert.deepEqual(bk(res, 'x2'), { credits: 48, amount: 0 });
  assert.deepEqual(bk(res, 'x3'), { credits: 24, amount: 1900 });
});

test('credits: a day pass covers pod and huddle blocks, so they use no credits; board still does (R33, R64)', () => {
  const res = run(input({ plan: 'core', events: [dayPass('2027-03-02'), booking('p1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00'), booking('d1', 'board', '2027-03-02T14:00', '2027-03-02T15:00')] }));
  assert.deepEqual(bk(res, 'p1'), { credits: 0, amount: 0 });
  assert.deepEqual(bk(res, 'd1'), { credits: 32, amount: 0 });
  assert.equal(res.credits.used, 32);
});

test('credits: a no-show booking uses credits like a used one (R43)', () => {
  const res = run(input({ plan: 'flex', events: [noShow('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:30')] }));
  assert.deepEqual(bk(res, 'b1'), { credits: 4, amount: 0 });
  assert.equal(res.credits.used, 4);
});

test('credits: an added minimum block costs the credits of its own time (R28, R30)', () => {
  // huddle spans 08:45 (off-peak, 2) and gets 09:00 added (peak, 3)
  const res = run(input({ plan: 'flex', events: [booking('h1', 'huddle', '2027-03-02T08:45', '2027-03-02T09:00')] }));
  assert.deepEqual(bk(res, 'h1'), { credits: 5, amount: 0 });
});

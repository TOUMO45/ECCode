'use strict';
// Sections 13 and 15 (R57-R60, R63, R64): the invoice's exact shape and line order, and whole months where
// many rules apply at once. Every expected value is worked out in the comments from SPEC.md alone.
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, input, booking, noShow, cancelled, dayPass, planChange, linesOf, bk, line } = require('./helper');

const L = (kind, ref, credits, amount) => ({ kind, ref, credits, amount });

// A team month (EUR, ROOMS15). Seats 1: fee 19900, grant 120. Carry-in 4 (expires 9 Mar).
// Member limit floor(0.4 x (4 + 120)) = 49. Active: ben, ana, cy -> 2 extra seats, 19900.
// Booking order: k1 (1 Mar 09:00), k3 (2 Mar 09:00), k4 (2 Mar 11:00), k9 (free), k5 (2 Mar 17:00), k6 (3 Mar),
// k7 (4 Mar), k8 (5 Mar), k2 (17 Mar).
// - k1 ana board, 6 peak blocks x 8 = 48 credits (4 carry-in + 44 grant): ana at 48.
// - k3 ana huddle 09:00-11:00, 8 peak blocks of 3: 48 + 3 > 49, all cash 7320, less 15 % (1098) = 6222.
// - k4 ana pod 11:00, peak 2: 48 + 2 > 49, cash 395 less 59 (59.25) = 336.
// - k5 ana pod 17:00, off-peak 1: 48 + 1 = 49 fits: 1 credit.
// - k6 cy studio, a no-show (cy's first, no fee): 8 x 1975 = 15800, no discount.
// - k7 cy pod, a no-show (cy's second): 2 credits, fee 1500.
// - k8 ben huddle, cancelled 14 hours ahead: late, half of 4 x 915 = 1830.
// - k2 ben pod on the holiday 17 Mar, covered by ben's day pass (2500 on a holiday): 0.
// - k9 ana, cancelled days ahead: free, no line.
// Daily cap: ana on 2 Mar, 6222 + 336 + 0 = 6558 > 3500: -3058.
// ROOMS15: bookings 22358 + cap -3058 = 19300, 15 % = 2895.
// Subtotal 62035, tax 21 % = 13027.35 -> 13027, total 75062.
// Credits: used 48 + 1 + 2 = 51; carry-in all used; grant left 120 - 44 - 1 - 2 = 73: 60 carried (cap 60 x 1), 13 forfeited.
const TEAM_MONTH = () => input({
  plan: 'team', seats: 1, members: ['ben', 'ana', 'cy'], carryover: [{ credits: 4, expires: '2027-03-09' }], promo: 'ROOMS15', holidays: ['2027-03-17'],
  events: [
    dayPass('2027-03-17', 'ben'),
    booking('k1', 'board', '2027-03-01T09:00', '2027-03-01T10:30'),
    booking('k2', 'pod', '2027-03-17T10:00', '2027-03-17T11:00', { member: 'ben' }),
    booking('k3', 'huddle', '2027-03-02T09:00', '2027-03-02T11:00'),
    booking('k4', 'pod', '2027-03-02T11:00', '2027-03-02T11:15'),
    booking('k5', 'pod', '2027-03-02T17:00', '2027-03-02T17:15'),
    noShow('k6', 'studio', '2027-03-03T10:00', '2027-03-03T10:30', { member: 'cy' }),
    noShow('k7', 'pod', '2027-03-04T10:00', '2027-03-04T10:15', { member: 'cy' }),
    cancelled('k8', 'huddle', '2027-03-05T10:00', '2027-03-05T11:00', '2027-03-04T20:00', { member: 'ben' }),
    cancelled('k9', 'pod', '2027-03-02T12:00', '2027-03-02T13:00', '2027-02-27T12:00'),
  ],
});
const TEAM_MONTH_INVOICE = {
  month: '2027-03',
  currency: 'EUR',
  lines: [
    L('plan_fee', 'team', 0, 19900),
    L('extra_seats', null, 0, 19900),
    L('day_pass', 'ben/2027-03-17', 0, 2500),
    L('booking', 'k1', 48, 0),
    L('booking', 'k3', 0, 6222),
    L('booking', 'k4', 0, 336),
    L('booking', 'k5', 1, 0),
    L('booking', 'k6', 0, 15800),
    L('booking', 'k7', 2, 0),
    L('no_show_fee', 'k7', 0, 1500),
    L('late_cancel', 'k8', 0, 1830),
    L('booking', 'k2', 0, 0),
    L('daily_cap', 'ana/2027-03-02', 0, -3058),
    L('promo', 'ROOMS15', 0, -2895),
  ],
  subtotal: 62035,
  tax: 13027,
  rounding: 0,
  total: 75062,
  credits: { carriedIn: 4, granted: 120, used: 51, expired: 0, forfeited: 13, carriedOut: 60, carriedOutExpires: '2027-04-30' },
};

// A June 2027 month (30 days; Tue 1, Thu 3, Thu 10, Fri 11, Mon 14 = holiday, Tue 15, Wed 16, Sat 26), CHF, HALFFEE.
// flex 1-10 Jun: fee 9900 x 10 / 30 = 3300, grant floor(13.3) = 13. core 11-30 Jun: fee 16600, grant floor(106.7) = 106.
// Carry-in buckets, by expiry: 2 Jun (5), 4 Jun (3), 12 Jun (9).
// - p1 3 Jun pod 08:30-10:00: 1, 1, 2, 2, 2, 2 = 10 credits: the 2 Jun bucket is past its expiry; 3 from the 4 Jun
//   bucket, 7 from the 12 Jun bucket (2 left).
// - p2 10 Jun board 4 peak blocks of 8: usable 2 + flex 13 = 15: the first block takes 2 + 6 (flex 7 left), the
//   other three are cash 3 x 2235 = 6705, flex has no discount.
// - p3 11 Jun board: usable flex 7 + core 106: 32 credits (flex 0, core 81 left).
// - p4 14 Jun huddle on the holiday: off-peak, 4 x 2 = 8 credits (core 73).
// - p5 15 Jun studio, a no-show (the first, no fee): 15800.
// - p6 16 Jun pod 09:00, cancelled 60 minutes ahead: a no-show (the second): 2 credits (core 71), fee 1500.
// - p7 cancelled exactly 24 hours ahead: free. p8 cancelled 150 minutes ahead: late, half of 3660 = 1830.
// - a day pass on Saturday 26 Jun: 2500.
// HALFFEE: half of 3300 + 16600 = 9950. No minimum (core on 30 Jun).
// Subtotal 38285; tax 8.1 % = 3101.085 -> 3101; 41386 -> 41385 (rounding -1).
// Credits: carried in 17, granted 119, used 60, expired 5 (the 2 Jun bucket), core 71 left, cap 80: all carried.
const JUNE_MONTH = () => input({
  month: '2027-06', currency: 'CHF', plan: 'flex', promo: 'HALFFEE', holidays: ['2027-06-14', '2026-06-16'],
  carryover: [{ credits: 9, expires: '2027-06-12' }, { credits: 3, expires: '2027-06-04' }, { credits: 5, expires: '2027-06-02' }],
  events: [
    booking('p1', 'pod', '2027-06-03T08:30', '2027-06-03T10:00'),
    booking('p2', 'board', '2027-06-10T09:00', '2027-06-10T10:00'),
    planChange('2027-06-11', 'core'),
    booking('p3', 'board', '2027-06-11T09:00', '2027-06-11T10:00'),
    booking('p4', 'huddle', '2027-06-14T10:00', '2027-06-14T11:00'),
    noShow('p5', 'studio', '2027-06-15T10:00', '2027-06-15T12:00'),
    cancelled('p6', 'pod', '2027-06-16T09:00', '2027-06-16T09:15', '2027-06-16T08:00'),
    cancelled('p7', 'board', '2027-06-21T10:00', '2027-06-21T11:00', '2027-06-20T10:00'),
    cancelled('p8', 'huddle', '2027-06-22T14:00', '2027-06-22T15:00', '2027-06-22T11:30'),
    dayPass('2027-06-26'),
  ],
});
const JUNE_MONTH_INVOICE = {
  month: '2027-06',
  currency: 'CHF',
  lines: [
    L('plan_fee', 'flex', 0, 3300),
    L('plan_fee', 'core', 0, 16600),
    L('day_pass', 'ana/2027-06-26', 0, 2500),
    L('booking', 'p1', 10, 0),
    L('booking', 'p2', 8, 6705),
    L('booking', 'p3', 32, 0),
    L('booking', 'p4', 8, 0),
    L('booking', 'p5', 0, 15800),
    L('booking', 'p6', 2, 0),
    L('no_show_fee', 'p6', 0, 1500),
    L('late_cancel', 'p8', 0, 1830),
    L('promo', 'HALFFEE', 0, -9950),
  ],
  subtotal: 38285,
  tax: 3101,
  rounding: -1,
  total: 41385,
  credits: { carriedIn: 17, granted: 119, used: 60, expired: 5, forfeited: 0, carriedOut: 71, carriedOutExpires: '2027-07-31' },
};

test('output: a quiet month is exactly the documented shape (R57, R60)', () => {
  assert.deepEqual(run(input({ month: '2027-04', currency: 'GBP', plan: 'flex' })), {
    month: '2027-04',
    currency: 'GBP',
    lines: [L('plan_fee', 'flex', 0, 9900)],
    subtotal: 9900,
    tax: 1980,
    rounding: 0,
    total: 11880,
    credits: { carriedIn: 0, granted: 40, used: 0, expired: 0, forfeited: 20, carriedOut: 20, carriedOutExpires: '2027-05-31' },
  });
});

test('output: every line has exactly the keys kind, ref, credits and amount (R57)', () => {
  for (const l of linesOf(run(TEAM_MONTH()))) assert.deepEqual(Object.keys(l).sort(), ['amount', 'credits', 'kind', 'ref'], JSON.stringify(l));
});

test('output: lines come in the documented order (R59)', () => {
  assert.deepEqual(linesOf(run(TEAM_MONTH())).map((l) => [l.kind, l.ref]), TEAM_MONTH_INVOICE.lines.map((l) => [l.kind, l.ref]));
});

test('output: the credits object balances carried-in and granted against used, expired, forfeited and carried out (R41, R60)', () => {
  assert.deepEqual(run(JUNE_MONTH()).credits, JUNE_MONTH_INVOICE.credits);
});

test('interplay: a team month with a member limit, a day pass, no-shows, a late cancel, a daily cap and ROOMS15 (whole invoice)', () => {
  assert.deepEqual(run(TEAM_MONTH()), TEAM_MONTH_INVOICE);
});

test('interplay: a June with a plan change, expiring carry-in buckets, a holiday, no-shows and HALFFEE in CHF (whole invoice)', () => {
  assert.deepEqual(run(JUNE_MONTH()), JUNE_MONTH_INVOICE);
});

test('interplay: the team month\'s member limit, per block (R34, R40)', () => {
  const res = run(TEAM_MONTH());
  assert.deepEqual([bk(res, 'k1'), bk(res, 'k3'), bk(res, 'k4'), bk(res, 'k5')], [{ credits: 48, amount: 0 }, { credits: 0, amount: 6222 }, { credits: 0, amount: 336 }, { credits: 1, amount: 0 }]);
});

test('interplay: the June buckets: expiry order, a bucket past its expiry, and a grant not yet started (R38, R39)', () => {
  const res = run(JUNE_MONTH());
  assert.deepEqual([bk(res, 'p1'), bk(res, 'p2'), bk(res, 'p3')], [{ credits: 10, amount: 0 }, { credits: 8, amount: 6705 }, { credits: 32, amount: 0 }]);
});

test('interplay: a no-show covered by a day pass costs nothing but still pays its fee (R33, R43, R44)', () => {
  const res = run(input({ events: [dayPass('2027-03-02'), noShow('n1', 'pod', '2027-03-01T10:00', '2027-03-01T10:15'), noShow('n2', 'pod', '2027-03-02T10:00', '2027-03-02T11:00')] }));
  assert.deepEqual(bk(res, 'n2'), { credits: 0, amount: 0 });
  assert.deepEqual(line(res, 'no_show_fee', 'n2'), L('no_show_fee', 'n2', 0, 1500));
});

test('interplay: a free cancellation frees its time for another booking of the same member (R20.8, R26)', () => {
  const res = run(input({ events: [cancelled('c1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00', '2027-02-28T10:00'), booking('c2', 'pod', '2027-03-02T10:00', '2027-03-02T11:00')] }));
  assert.deepEqual(linesOf(res).map((l) => [l.kind, l.ref, l.amount]), [['plan_fee', 'payg', 0], ['booking', 'c2', 1580]]);
});

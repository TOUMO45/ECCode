'use strict';
// Sections 5, 11, 12, 13 and 14: plan fees and proration, team seats, room discounts, promos, the minimum,
// tax and CHF rounding, and where amounts are rounded. March 2027 has 31 days (Mon 1, Tue 2, Sat 6).
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, input, booking, cancelled, dayPass, planChange, line, ofKind, linesOf, bk } = require('./helper');

const kinds = (res) => linesOf(res).map((l) => [l.kind, l.ref, l.amount]);
const DRAIN_CORE = () => booking('drain', 'board', '2027-03-01T09:00', '2027-03-01T14:00'); // 20 peak blocks: all 160 core credits

// ---- plans

test('plans: a whole month of flex: fee 9900, 40 credits granted (R23, R24)', () => {
  const res = run(input({ plan: 'flex' }));
  assert.deepEqual(res.lines, [{ kind: 'plan_fee', ref: 'flex', credits: 0, amount: 9900 }]);
  assert.equal(res.credits.granted, 40);
});

test('plans: a change in the middle of the month prorates each fee by days, rounded (R21, R23)', () => {
  // core 1-15 Mar: 24900 x 15 / 31 = 12048.39; flex 16-31 Mar: 9900 x 16 / 31 = 5109.68
  const res = run(input({ plan: 'core', events: [planChange('2027-03-16', 'flex')] }));
  assert.deepEqual(ofKind(res, 'plan_fee'), [
    { kind: 'plan_fee', ref: 'core', credits: 0, amount: 12048 },
    { kind: 'plan_fee', ref: 'flex', credits: 0, amount: 5110 },
  ]);
});

test('plans: proration counts the days of a leap-year February (R3, R23, R24)', () => {
  // core 15-29 Feb 2028: 24900 x 15 / 29 = 12879.31; grant 160 x 15 / 29 = 82.76
  const res = run(input({ month: '2028-02', plan: 'payg', events: [planChange('2028-02-15', 'core')] }));
  assert.deepEqual(ofKind(res, 'plan_fee').map((l) => [l.ref, l.amount]), [['payg', 0], ['core', 12879]]);
  assert.equal(res.credits.granted, 82);
});

test('plans: a change on the 1st leaves no segment for the starting plan (R21)', () => {
  const res = run(input({ plan: 'core', events: [planChange('2027-03-01', 'flex')] }));
  assert.deepEqual(res.lines, [{ kind: 'plan_fee', ref: 'flex', credits: 0, amount: 9900 }]);
  assert.equal(res.credits.granted, 40);
});

test('plans: team pays per seat, plus 9950 for each active member beyond the seats; a free cancellation makes a member active (R50, R51)', () => {
  // active: ana (day pass), ben (booking), cy (a booking cancelled for free); dee is listed but not active
  const res = run(input({
    plan: 'team', seats: 2, members: ['ana', 'ben', 'cy', 'dee'],
    events: [dayPass('2027-03-02'), booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:15', { member: 'ben' }), cancelled('c1', 'pod', '2027-03-03T10:00', '2027-03-03T11:00', '2027-02-20T10:00', { member: 'cy' })],
  }));
  assert.deepEqual(res.lines.slice(0, 2), [
    { kind: 'plan_fee', ref: 'team', credits: 0, amount: 39800 },
    { kind: 'extra_seats', ref: null, credits: 0, amount: 9950 },
  ]);
});

test('plans: no extra-seats line when the active members fit; grant and cap are per seat (R24, R41, R51)', () => {
  const res = run(input({ plan: 'team', seats: 3, members: ['ana', 'ben', 'cy', 'dee'], events: [booking('a1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00'), dayPass('2027-03-04', 'dee')] }));
  assert.equal(ofKind(res, 'extra_seats').length, 0);
  assert.equal(line(res, 'plan_fee', 'team').amount, 59700);
  assert.deepEqual(res.credits, { carriedIn: 0, granted: 360, used: 8, expired: 0, forfeited: 172, carriedOut: 180, carriedOutExpires: '2027-04-30' });
});

test('plans: the payg minimum tops a small invoice up to 1000 (R52)', () => {
  const res = run(input({ events: [booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:15')] }));
  assert.deepEqual(res.lines, [
    { kind: 'plan_fee', ref: 'payg', credits: 0, amount: 0 },
    { kind: 'booking', ref: 'b1', credits: 0, amount: 395 },
    { kind: 'minimum', ref: null, credits: 0, amount: 605 },
  ]);
  assert.equal(res.subtotal, 1000);
});

test('plans: no minimum when nothing is billed (R52)', () => {
  const res = run(input({ events: [cancelled('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:15', '2027-02-01T10:00')] }));
  assert.equal(ofKind(res, 'minimum').length, 0);
  assert.equal(res.subtotal, 0);
  assert.equal(res.total, 0);
});

test('plans: the minimum follows the plan on the last day: none after a change from payg to flex (R52)', () => {
  // flex for 31 Mar only: 9900 / 31 = 319.35
  const res = run(input({ plan: 'payg', events: [planChange('2027-03-31', 'flex')] }));
  assert.deepEqual(kinds(res), [['plan_fee', 'payg', 0], ['plan_fee', 'flex', 319]]);
  assert.equal(res.subtotal, 319);
});

test('plans: the minimum applies after a change from flex to payg (R52)', () => {
  const res = run(input({ plan: 'flex', events: [planChange('2027-03-02', 'payg')] }));
  assert.deepEqual(kinds(res), [['plan_fee', 'flex', 319], ['plan_fee', 'payg', 0], ['minimum', null, 681]]);
  assert.equal(res.subtotal, 1000);
});

// ---- room discounts

test('discounts: core takes 10 % off booking cash, the discount rounded half up before it is subtracted (R47, R48)', () => {
  // 395: discount 39.5 -> 40, line 355. 245: discount 24.5 -> 25, line 220.
  const res = run(input({ plan: 'core', events: [DRAIN_CORE(), booking('p1', 'pod', '2027-03-02T10:00', '2027-03-02T10:15'), booking('p2', 'pod', '2027-03-06T10:00', '2027-03-06T10:15')] }));
  assert.deepEqual(bk(res, 'p1'), { credits: 0, amount: 355 });
  assert.deepEqual(bk(res, 'p2'), { credits: 0, amount: 220 });
});

test('discounts: team takes 15 % off booking cash (R47, R48)', () => {
  // the member limit is 48: the drain takes 48, then three off-peak huddle blocks are cash 1830, discount 274.5 -> 275
  const res = run(input({ plan: 'team', seats: 1, events: [booking('drain', 'board', '2027-03-01T09:00', '2027-03-01T10:30'), booking('h1', 'huddle', '2027-03-06T10:00', '2027-03-06T10:45')] }));
  assert.deepEqual(bk(res, 'drain'), { credits: 48, amount: 0 });
  assert.deepEqual(bk(res, 'h1'), { credits: 0, amount: 1555 });
});

test('discounts: the discount is the one of the plan in effect on the booking\'s date (R22, R47)', () => {
  // core on 1 Mar only: fee 24900 / 31 = 803.23, grant floor(160 / 31) = 5, too few for one board block (8).
  // 1 Mar: 8940 less 10 % = 8046. 2 Mar (payg): 8940.
  const res = run(input({ plan: 'core', events: [planChange('2027-03-02', 'payg'), booking('d1', 'board', '2027-03-01T10:00', '2027-03-01T11:00'), booking('d2', 'board', '2027-03-02T10:00', '2027-03-02T11:00')] }));
  assert.deepEqual(bk(res, 'd1'), { credits: 0, amount: 8046 });
  assert.deepEqual(bk(res, 'd2'), { credits: 0, amount: 8940 });
  assert.equal(line(res, 'plan_fee', 'core').amount, 803);
});

// ---- promos

test('promos: HALFFEE takes half of the plan-fee lines, rounded once on their sum (R49)', () => {
  // flex 14 days 4471, core 17 days 13655; half of 18126 is 9063 (halving each line would give 9064)
  const res = run(input({ plan: 'flex', promo: 'HALFFEE', events: [planChange('2027-03-15', 'core')] }));
  assert.deepEqual(kinds(res), [['plan_fee', 'flex', 4471], ['plan_fee', 'core', 13655], ['promo', 'HALFFEE', -9063]]);
});

test('promos: a promo with a half cent rounds the positive amount up, then negates it (R49, R61)', () => {
  // core 2 days 1606, flex 29 days 9261; half of 10867 is 5433.5 -> 5434
  const res = run(input({ plan: 'core', promo: 'HALFFEE', events: [planChange('2027-03-03', 'flex')] }));
  assert.equal(line(res, 'promo', 'HALFFEE').amount, -5434);
});

test('promos: HALFFEE does not discount extra seats (R49)', () => {
  const res = run(input({ plan: 'team', seats: 1, members: ['ana', 'ben'], promo: 'HALFFEE', events: [dayPass('2027-03-02'), dayPass('2027-03-02', 'ben')] }));
  assert.equal(line(res, 'promo', 'HALFFEE').amount, -9950);
});

test('promos: ROOMS15 is 15 % of booking lines net of daily caps, studio included, fees and day passes excluded (R49)', () => {
  // bookings 7320 + 15800 + 245 = 23365, cap -3820: base 19545, 15 % = 2931.75 -> 2932
  const res = run(input({
    promo: 'ROOMS15',
    events: [
      booking('h1', 'huddle', '2027-03-02T09:00', '2027-03-02T11:00'),
      booking('s1', 'studio', '2027-03-03T10:00', '2027-03-03T12:00'),
      booking('p1', 'pod', '2027-03-06T10:00', '2027-03-06T10:15'),
      dayPass('2027-03-04'),
      cancelled('p2', 'pod', '2027-03-05T10:00', '2027-03-05T10:15', '2027-03-05T07:00'),
    ],
  }));
  assert.equal(line(res, 'daily_cap', 'ana/2027-03-02').amount, -3820);
  assert.equal(line(res, 'promo', 'ROOMS15').amount, -2932);
});

test('promos: no promo line when the promo amount is 0 (R49)', () => {
  const res = run(input({ promo: 'HALFFEE', events: [booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:15')] }));
  assert.equal(ofKind(res, 'promo').length, 0);
  const res2 = run(input({ plan: 'flex', promo: 'ROOMS15', events: [booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:15')] }));
  assert.equal(ofKind(res2, 'promo').length, 0);
});

test('promos: the minimum is checked after the promo (R52, R63)', () => {
  // booking 1035, ROOMS15 155.25 -> 155: 880 is under 1000, so a minimum of 120
  const res = run(input({ promo: 'ROOMS15', events: [booking('b1', 'pod', '2027-03-02T08:50', '2027-03-02T09:20')] }));
  assert.deepEqual(kinds(res), [['plan_fee', 'payg', 0], ['booking', 'b1', 1035], ['promo', 'ROOMS15', -155], ['minimum', null, 120]]);
  assert.equal(res.subtotal, 1000);
});

// ---- tax, CHF rounding, totals

test('totals: EUR tax is 21 % of the subtotal, a half cent rounded up (R54, R61)', () => {
  // board 16:30-17:00: 2235 + 2235 + added 1490 + 1490 = 7450; tax 1564.5 -> 1565
  const res = run(input({ events: [booking('b1', 'board', '2027-03-02T16:30', '2027-03-02T17:00')] }));
  assert.deepEqual([res.subtotal, res.tax, res.rounding, res.total], [7450, 1565, 0, 9015]);
});

test('totals: tax is computed once on the subtotal, not line by line (R54, R62)', () => {
  // five 245 lines: 1225 x 21 % = 257.25 -> 257 (per line it would be 5 x 51 = 255)
  const events = ['10:00', '10:30', '11:00', '11:30', '12:00'].map((t, i) => booking(`p${i}`, 'pod', `2027-03-06T${t}`, `2027-03-06T${t.slice(0, 3)}${Number(t.slice(3)) + 15}`));
  const res = run(input({ events }));
  assert.deepEqual([res.subtotal, res.tax, res.total], [1225, 257, 1482]);
});

test('totals: GBP tax is 20 % (R54)', () => {
  const res = run(input({ plan: 'flex', currency: 'GBP' }));
  assert.deepEqual([res.subtotal, res.tax, res.rounding, res.total], [9900, 1980, 0, 11880]);
});

test('totals: CHF tax is 8.1 % and a total ending in 3 or 4 (mod 5) rounds up (R54, R55)', () => {
  // huddle Sat 3 blocks 1830; tax 148.23 -> 148; 1978 -> 1980
  const res = run(input({ currency: 'CHF', events: [booking('h1', 'huddle', '2027-03-06T10:00', '2027-03-06T10:45')] }));
  assert.deepEqual([res.subtotal, res.tax, res.rounding, res.total], [1830, 148, 2, 1980]);
});

test('totals: a CHF total ending in 1 or 2 (mod 5) rounds down (R55)', () => {
  // core: 24900, tax 2016.9 -> 2017; 26917 -> 26915
  const res = run(input({ plan: 'core', currency: 'CHF' }));
  assert.deepEqual([res.subtotal, res.tax, res.rounding, res.total], [24900, 2017, -2, 26915]);
  // payg: 980 + minimum 20 = 1000; tax 81; 1081 -> 1080
  const res2 = run(input({ currency: 'CHF', events: [booking('p1', 'pod', '2027-03-06T10:00', '2027-03-06T11:00')] }));
  assert.deepEqual([res2.subtotal, res2.tax, res2.rounding, res2.total], [1000, 81, -1, 1080]);
});

test('totals: CHF tax on a half cent rounds up before the total is rounded (R54, R55, R61)', () => {
  // a Saturday day pass: 2500 x 8.1 % = 202.5 -> 203; 2703 -> 2705
  const res = run(input({ currency: 'CHF', events: [dayPass('2027-03-06')] }));
  assert.deepEqual([res.subtotal, res.tax, res.rounding, res.total], [2500, 203, 2, 2705]);
});

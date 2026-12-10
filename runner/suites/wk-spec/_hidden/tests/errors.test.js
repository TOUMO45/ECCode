'use strict';
// Section 4 (R18-R20): which error, with which path, and in which order the checks run.
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, input, booking, cancelled, dayPass, planChange, err, line } = require('./helper');

const ok = () => booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:30');
const E = (code, path) => ({ code, path });

test('errors: the error result is exactly {error: {code, path}} with no other keys (R18)', () => {
  assert.deepEqual(run({ ...input(), month: '2027-3' }), { error: { code: 'INVALID_INPUT', path: 'month' } });
});

test('errors: an input that is not an object has the path "" (R19.1)', () => {
  assert.deepEqual(err(run(null)), E('INVALID_INPUT', ''));
  assert.deepEqual(err(run([input()])), E('INVALID_INPUT', ''));
});

test('errors: month is checked before currency (R19.2)', () => {
  assert.deepEqual(err(run({ ...input(), month: '2027-13', currency: 'USD' })), E('INVALID_INPUT', 'month'));
  assert.deepEqual(err(run({ ...input(), currency: 'eur' })), E('INVALID_INPUT', 'currency'));
});

test('errors: a team account needs seats, an integer of at least 1 (R11)', () => {
  assert.deepEqual(err(run(input({ plan: 'team', seats: 0, members: ['ana'] }))), E('INVALID_INPUT', 'account.seats'));
  assert.deepEqual(err(run(input({ plan: 'team', seats: 1.5, members: ['ana'] }))), E('INVALID_INPUT', 'account.seats'));
  assert.deepEqual(err(run(input({ plan: 'team', members: ['ana'] }))), E('INVALID_INPUT', 'account.seats'));
});

test('errors: seats are ignored for a plan other than team (R11)', () => {
  const res = run(input({ plan: 'core', seats: 'many' }));
  assert.equal(res.error, undefined, JSON.stringify(res));
  assert.deepEqual(line(res, 'plan_fee', 'core'), { kind: 'plan_fee', ref: 'core', credits: 0, amount: 24900 });
});

test('errors: an account that is not team lists exactly one member (R12)', () => {
  assert.deepEqual(err(run(input({ plan: 'core', members: ['ana', 'ben'] }))), E('INVALID_INPUT', 'account.members'));
});

test('errors: members are distinct non-empty strings, and every problem has the path account.members (R12, R19.4)', () => {
  assert.deepEqual(err(run(input({ plan: 'team', seats: 2, members: ['ana', 'ana'] }))), E('INVALID_INPUT', 'account.members'));
  assert.deepEqual(err(run(input({ plan: 'team', seats: 2, members: ['ana', ''] }))), E('INVALID_INPUT', 'account.members'));
  assert.deepEqual(err(run(input({ plan: 'team', seats: 2, members: [] }))), E('INVALID_INPUT', 'account.members'));
});

test('errors: carry-in buckets: credits, a real expiry date, and an expiry in the billing month (R13, R19.5)', () => {
  const bucket = { credits: 3, expires: '2027-03-10' };
  assert.deepEqual(err(run(input({ carryover: [bucket, { credits: 0, expires: '2027-03-10' }] }))), E('INVALID_INPUT', 'account.carryover[1].credits'));
  assert.deepEqual(err(run(input({ carryover: [{ credits: 3, expires: '2027-03-32' }] }))), E('INVALID_INPUT', 'account.carryover[0].expires'));
  assert.deepEqual(err(run(input({ carryover: [bucket, { credits: 3, expires: '2027-04-01' }] }))), E('OUT_OF_MONTH', 'account.carryover[1].expires'));
});

test('errors: promo is null, HALFFEE or ROOMS15, and may be absent (R14)', () => {
  assert.deepEqual(err(run(input({ promo: 'halffee' }))), E('INVALID_INPUT', 'account.promo'));
  const inp = input({ plan: 'flex' });
  delete inp.account.promo;
  const res = run(inp);
  assert.equal(res.error, undefined, JSON.stringify(res));
  assert.deepEqual(line(res, 'plan_fee', 'flex'), { kind: 'plan_fee', ref: 'flex', credits: 0, amount: 9900 });
});

test('errors: holidays must be real calendar dates, leap years included (R3, R15)', () => {
  assert.deepEqual(err(run(input({ holidays: ['2027-03-17', '2027-02-29'] }))), E('INVALID_INPUT', 'holidays[1]'));
  assert.deepEqual(err(run(input({ holidays: ['2028-02-29', '1900-02-29'] }))), E('INVALID_INPUT', 'holidays[1]'));
  assert.equal(run(input({ holidays: ['2000-02-29', '2026-12-25'] })).error, undefined);
});

test('errors: an event is an object with a known type (R20.1)', () => {
  assert.deepEqual(err(run(input({ events: [ok(), null] }))), E('INVALID_INPUT', 'events[1]'));
  assert.deepEqual(err(run(input({ events: [{ type: 'refund', member: 'ana' }] }))), E('INVALID_INPUT', 'events[0].type'));
});

test('errors: booking fields are checked in the order of the R16 table (R20.2)', () => {
  const b = ok();
  assert.deepEqual(err(run(input({ events: [{ ...b, room: 'desk', start: 'soon' }] }))), E('INVALID_INPUT', 'events[0].room'));
  assert.deepEqual(err(run(input({ events: [{ ...b, id: '' }] }))), E('INVALID_INPUT', 'events[0].id'));
  const noCheckIn = { ...b };
  delete noCheckIn.checkedIn;
  assert.deepEqual(err(run(input({ events: [noCheckIn] }))), E('INVALID_INPUT', 'events[0].checkedIn'));
  assert.deepEqual(err(run(input({ events: [{ ...b, end: '2027-03-02T10:60' }] }))), E('INVALID_INPUT', 'events[0].end'));
  assert.deepEqual(err(run(input({ events: [{ ...b, checkedIn: false, cancelledAt: '2027-03-01 10:00' }] }))), E('INVALID_INPUT', 'events[0].cancelledAt'));
});

test('errors: an unknown member is reported before a date outside the month (R20.3, R20.4)', () => {
  const b = booking('b1', 'pod', '2027-04-02T10:00', '2027-04-02T10:30', { member: 'zed' });
  assert.deepEqual(err(run(input({ events: [b] }))), E('UNKNOWN_MEMBER', 'events[0].member'));
  assert.deepEqual(err(run(input({ events: [dayPass('2027-03-04', 'zed')] }))), E('UNKNOWN_MEMBER', 'events[0].member'));
});

test('errors: dates outside the billing month, with the path of the date field (R20.4)', () => {
  assert.deepEqual(err(run(input({ events: [ok(), booking('b2', 'pod', '2027-04-01T10:00', '2027-04-01T10:30')] }))), E('OUT_OF_MONTH', 'events[1].start'));
  assert.deepEqual(err(run(input({ events: [dayPass('2027-02-28')] }))), E('OUT_OF_MONTH', 'events[0].date'));
  assert.deepEqual(err(run(input({ events: [planChange('2027-04-01', 'core')] }))), E('OUT_OF_MONTH', 'events[0].date'));
});

test('errors: BAD_TIME outside 07:00-22:00, across dates, or when end is not after start (R20.5)', () => {
  const bad = (s, e) => err(run(input({ events: [ok(), booking('b2', 'pod', s, e)] })));
  assert.deepEqual(bad('2027-03-03T06:45', '2027-03-03T08:00'), E('BAD_TIME', 'events[1]'));
  assert.deepEqual(bad('2027-03-03T21:00', '2027-03-03T22:15'), E('BAD_TIME', 'events[1]'));
  assert.deepEqual(bad('2027-03-03T10:00', '2027-03-03T10:00'), E('BAD_TIME', 'events[1]'));
  assert.deepEqual(bad('2027-03-03T11:00', '2027-03-03T10:00'), E('BAD_TIME', 'events[1]'));
  assert.deepEqual(bad('2027-03-03T21:00', '2027-03-04T08:00'), E('BAD_TIME', 'events[1]'));
  const edge = run(input({ events: [booking('b3', 'pod', '2027-03-03T07:00', '2027-03-03T22:00')] }));
  assert.equal(edge.error, undefined, JSON.stringify(edge));
});

test('errors: a cancelled booking cannot be checked in (R20.6)', () => {
  const b = booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:30', { cancelledAt: '2027-02-20T10:00' });
  assert.deepEqual(err(run(input({ events: [b] }))), E('CONFLICT', 'events[0]'));
});

test('errors: booking ids are unique, cancelled bookings included (R20.7)', () => {
  const first = cancelled('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:30', '2027-02-20T10:00');
  const again = booking('b1', 'huddle', '2027-03-05T10:00', '2027-03-05T10:30');
  assert.deepEqual(err(run(input({ events: [first, dayPass('2027-03-04'), again] }))), E('DUPLICATE_ID', 'events[2].id'));
});

test('errors: a member\'s bookings may not overlap; the later one in the array is reported (R20.8)', () => {
  const a = booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00');
  const b = booking('b0', 'board', '2027-03-02T10:59', '2027-03-02T12:00');
  assert.deepEqual(err(run(input({ events: [a, b] }))), E('OVERLAP', 'events[1]'));
  const inside = booking('b2', 'pod', '2027-03-02T10:15', '2027-03-02T10:30');
  assert.deepEqual(err(run(input({ events: [inside, a] }))), E('OVERLAP', 'events[1]'));
});

test('errors: touching bookings, other members\' bookings and cancelled bookings do not overlap (R20.8)', () => {
  const events = [
    booking('a1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00'),
    booking('a2', 'pod', '2027-03-02T11:00', '2027-03-02T12:00'),
    booking('b1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00', { member: 'ben' }),
    cancelled('a3', 'huddle', '2027-03-02T10:30', '2027-03-02T11:30', '2027-03-02T10:00'),
    cancelled('a4', 'board', '2027-03-02T10:30', '2027-03-02T11:30', '2027-02-20T10:00'),
  ];
  const res = run(input({ plan: 'team', seats: 2, members: ['ana', 'ben'], events }));
  assert.equal(res.error, undefined, JSON.stringify(res));
});

test('errors: two day passes for one member and date conflict (R20.9)', () => {
  const events = [dayPass('2027-03-04'), dayPass('2027-03-05'), dayPass('2027-03-04')];
  assert.deepEqual(err(run(input({ events }))), E('CONFLICT', 'events[2]'));
});

test('errors: plan changes: at most one, to another plan, never to or from team (R20.10)', () => {
  assert.deepEqual(err(run(input({ plan: 'flex', events: [planChange('2027-03-10', 'core'), planChange('2027-03-20', 'payg')] }))), E('CONFLICT', 'events[1]'));
  assert.deepEqual(err(run(input({ plan: 'flex', events: [planChange('2027-03-10', 'flex')] }))), E('CONFLICT', 'events[0]'));
  assert.deepEqual(err(run(input({ plan: 'core', events: [planChange('2027-03-10', 'team')] }))), E('CONFLICT', 'events[0]'));
  assert.deepEqual(err(run(input({ plan: 'team', seats: 1, events: [planChange('2027-03-10', 'core')] }))), E('CONFLICT', 'events[0]'));
  assert.deepEqual(err(run(input({ plan: 'flex', events: [planChange('2027-03-10', 'gold')] }))), E('INVALID_INPUT', 'events[0].plan'));
});

test('errors: the first failing check wins, section by section and event by event (R19, R20)', () => {
  // holidays are checked before events
  assert.deepEqual(err(run(input({ holidays: ['2027-3-17'], events: [{ type: 'refund' }] }))), E('INVALID_INPUT', 'holidays[0]'));
  // all checks of events[1] before any check of events[2]
  const events = [ok(), booking('b2', 'pod', '2027-03-03T10:00', '2027-03-03T10:30', { member: 'zed' }), { type: 'refund' }];
  assert.deepEqual(err(run(input({ events }))), E('UNKNOWN_MEMBER', 'events[1].member'));
  // a duplicate id is reported before an overlap of the same event
  const dup = [ok(), booking('b1', 'pod', '2027-03-02T10:15', '2027-03-02T10:45')];
  assert.deepEqual(err(run(input({ events: dup }))), E('DUPLICATE_ID', 'events[1].id'));
  // the account's fields come before holidays and events, carryover before promo
  assert.deepEqual(err(run(input({ carryover: [{ credits: 2, expires: '2027-05-01' }], promo: 'X', holidays: ['x'] }))), E('OUT_OF_MONTH', 'account.carryover[0].expires'));
});

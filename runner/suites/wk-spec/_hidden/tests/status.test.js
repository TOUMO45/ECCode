'use strict';
// Sections 6 and 9 (R25, R26, R42-R44): free and late cancellations, no-shows and their fees.
// payg accounts unless the test says otherwise. March 2027: Mon 1, Tue 2, Wed 3, Thu 4, Sat 6.
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, input, booking, noShow, cancelled, dayPass, line, ofKind, linesOf, bk } = require('./helper');

const kinds = (res) => linesOf(res).map((l) => [l.kind, l.ref]);

test('status: a cancellation exactly 24 hours before the start is free and leaves no line (R25, R26)', () => {
  const res = run(input({ events: [cancelled('b1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00', '2027-03-01T10:00')] }));
  assert.deepEqual(res.lines, [{ kind: 'plan_fee', ref: 'payg', credits: 0, amount: 0 }]);
  assert.equal(res.subtotal, 0);
});

test('status: a cancellation one minute under 24 hours is late and pays half the cash price (R25, R42)', () => {
  // four peak pod blocks: 1580, half 790
  const res = run(input({ events: [cancelled('b1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00', '2027-03-01T10:01')] }));
  assert.deepEqual(line(res, 'late_cancel', 'b1'), { kind: 'late_cancel', ref: 'b1', credits: 0, amount: 790 });
  assert.equal(ofKind(res, 'booking').length, 0);
});

test('status: the late-cancel fee rounds a half cent up (R42, R61)', () => {
  // one off-peak pod block on a Saturday: 245, half 122.5
  const res = run(input({ events: [cancelled('b1', 'pod', '2027-03-06T10:00', '2027-03-06T10:15', '2027-03-06T07:00')] }));
  assert.equal(line(res, 'late_cancel', 'b1').amount, 123);
});

test('status: exactly 120 minutes before is late; 119 minutes before is a no-show (R25)', () => {
  const res = run(input({
    events: [
      cancelled('b1', 'pod', '2027-03-02T12:00', '2027-03-02T12:15', '2027-03-02T10:00'),
      cancelled('b2', 'pod', '2027-03-03T12:00', '2027-03-03T12:15', '2027-03-03T10:01'),
    ],
  }));
  assert.equal(line(res, 'late_cancel', 'b1').amount, 198);
  assert.deepEqual(bk(res, 'b2'), { credits: 0, amount: 395 });
  assert.equal(ofKind(res, 'no_show_fee').length, 0);
});

test('status: the late-cancel fee is at most 4000 (R42)', () => {
  // twelve peak board blocks: 26820, half 13410
  const res = run(input({ events: [cancelled('b1', 'board', '2027-03-02T09:00', '2027-03-02T12:00', '2027-03-02T06:00')] }));
  assert.equal(line(res, 'late_cancel', 'b1').amount, 4000);
});

test('status: the late-cancel fee includes the blocks added for the room minimum (R28, R42)', () => {
  // board 16:45 (peak 2235) + added 17:00, 17:15, 17:30 (off-peak 1490 each) = 6705, half 3352.5
  const res = run(input({ events: [cancelled('b1', 'board', '2027-03-02T16:45', '2027-03-02T17:00', '2027-03-02T12:00')] }));
  assert.equal(line(res, 'late_cancel', 'b1').amount, 3353);
});

test('status: a late-cancel fee uses no credits and ignores a day pass (R42, R64)', () => {
  const res = run(input({ plan: 'core', events: [dayPass('2027-03-02'), cancelled('b1', 'pod', '2027-03-02T10:00', '2027-03-02T11:00', '2027-03-02T08:00')] }));
  assert.deepEqual(line(res, 'late_cancel', 'b1'), { kind: 'late_cancel', ref: 'b1', credits: 0, amount: 790 });
  assert.equal(res.credits.used, 0);
});

test('status: a late-cancel fee gets no room discount (R42, R47)', () => {
  // core has a 10 % room discount; huddle 2 peak blocks 1830, half 915
  const res = run(input({ plan: 'core', events: [cancelled('b1', 'huddle', '2027-03-02T10:00', '2027-03-02T10:30', '2027-03-01T12:00')] }));
  assert.equal(line(res, 'late_cancel', 'b1').amount, 915);
});

test('status: a booking neither checked in nor cancelled is a no-show and is billed in full (R25, R43)', () => {
  const res = run(input({ events: [noShow('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:30')] }));
  assert.deepEqual(bk(res, 'b1'), { credits: 0, amount: 790 });
});

test('status: a member\'s first no-show has no fee, the second pays 1500 right after its booking line (R44, R59)', () => {
  const res = run(input({ events: [noShow('b1', 'pod', '2027-03-02T10:00', '2027-03-02T10:15'), noShow('b2', 'pod', '2027-03-03T10:00', '2027-03-03T10:15')] }));
  assert.deepEqual(res.lines, [
    { kind: 'plan_fee', ref: 'payg', credits: 0, amount: 0 },
    { kind: 'booking', ref: 'b1', credits: 0, amount: 395 },
    { kind: 'booking', ref: 'b2', credits: 0, amount: 395 },
    { kind: 'no_show_fee', ref: 'b2', credits: 0, amount: 1500 },
  ]);
});

test('status: the free first no-show is the first in booking order, not in input order (R32, R44)', () => {
  const res = run(input({ events: [noShow('a', 'pod', '2027-03-03T10:00', '2027-03-03T10:15'), noShow('z', 'pod', '2027-03-02T10:00', '2027-03-02T10:15')] }));
  assert.deepEqual(ofKind(res, 'no_show_fee').map((l) => l.ref), ['a']);
});

test('status: bookings with the same start are ordered by id in code-unit order ("C" before "b") (R32, R44)', () => {
  // "C" was cancelled 30 minutes ahead: a no-show, and not part of the overlap check
  const res = run(input({ events: [noShow('b', 'pod', '2027-03-02T10:00', '2027-03-02T10:15'), cancelled('C', 'pod', '2027-03-02T10:00', '2027-03-02T10:15', '2027-03-02T09:30')] }));
  assert.deepEqual(kinds(res), [['plan_fee', 'payg'], ['booking', 'C'], ['booking', 'b'], ['no_show_fee', 'b']]);
});

test('status: in a team, each member has their own free first no-show (R44)', () => {
  const res = run(input({
    plan: 'team', seats: 2, members: ['ana', 'ben'],
    events: [
      noShow('a1', 'pod', '2027-03-02T10:00', '2027-03-02T10:15'),
      noShow('b1', 'pod', '2027-03-03T10:00', '2027-03-03T10:15', { member: 'ben' }),
      noShow('a2', 'pod', '2027-03-04T10:00', '2027-03-04T10:15'),
    ],
  }));
  assert.deepEqual(ofKind(res, 'no_show_fee').map((l) => l.ref), ['a2']);
});

test('status: a cancellation after the start counts as a no-show (R25, R44)', () => {
  const res = run(input({ events: [noShow('b1', 'pod', '2027-03-01T10:00', '2027-03-01T10:15'), cancelled('b2', 'pod', '2027-03-02T10:00', '2027-03-02T10:15', '2027-03-02T10:05')] }));
  assert.deepEqual(bk(res, 'b2'), { credits: 0, amount: 395 });
  assert.equal(line(res, 'no_show_fee', 'b2').amount, 1500);
  assert.equal(ofKind(res, 'late_cancel').length, 0);
});

test('status: a free cancellation uses no credits (R26)', () => {
  const res = run(input({ plan: 'core', events: [cancelled('b1', 'board', '2027-03-02T10:00', '2027-03-02T12:00', '2027-02-27T09:00')] }));
  assert.deepEqual(res.lines, [{ kind: 'plan_fee', ref: 'core', credits: 0, amount: 24900 }]);
  assert.equal(res.credits.used, 0);
});

test('status: the time before the start is counted across the month boundary (R7, R25)', () => {
  // cancelled 23 hours ahead, in February: late; one off-peak pod block 245, half 122.5
  const res = run(input({ events: [cancelled('b1', 'pod', '2027-03-01T08:00', '2027-03-01T08:15', '2027-02-28T09:00')] }));
  assert.equal(line(res, 'late_cancel', 'b1').amount, 123);
});

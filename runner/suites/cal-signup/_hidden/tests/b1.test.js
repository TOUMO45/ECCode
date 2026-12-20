'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const load = require('./load');

const T = { timeout: 5000 };
const TODAY = '2026-11-05';
// A form on which no field is wrong: no plus sign or spaces in the email, a 10-character password, and a birth
// day far from TODAY's date in the year.
const GOOD = { email: 'dana@example.org', username: 'Dana', password: 'blue7moon9', birth: '1985-02-14' };
const check = (fields, taken = [], today = TODAY) => load().validateSignup({ ...GOOD, ...fields }, { today, taken });

test('B1: isEmail accepts a tag after a plus sign', T, () => {
  assert.strictEqual(load().isEmail('ann+news@mail.example.com'), true);
});

test('B1: isEmail accepts two plus signs', T, () => {
  assert.strictEqual(load().isEmail('a+b+c@d.org'), true);
});

test('B1: isEmail accepts a plus sign next to dots', T, () => {
  assert.strictEqual(load().isEmail('first.last+tag@sub.domain.io'), true);
});

test('B1: isEmail accepts a plus sign before a digit', T, () => {
  assert.strictEqual(load().isEmail('x+1@y.de'), true);
});

test('B1: a form with a plus sign in the email is accepted', T, () => {
  const r = check({ email: 'joe+shop@example.com' });
  assert.deepStrictEqual([r.ok, r.value && r.value.email], [true, 'joe+shop@example.com']);
});

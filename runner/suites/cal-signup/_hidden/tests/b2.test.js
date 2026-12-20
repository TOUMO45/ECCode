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

test('B2: 8 characters with a letter and a digit are enough', T, () => {
  assert.strictEqual(load().passwordProblem('abcdefg1'), null);
});

test('B2: 8 characters starting with digits are enough', T, () => {
  assert.strictEqual(load().passwordProblem('1234567a'), null);
});

test('B2: 8 letters lack a digit', T, () => {
  assert.strictEqual(load().passwordProblem('abcdefgh'), 'no_digit');
});

test('B2: 8 digits lack a letter', T, () => {
  assert.strictEqual(load().passwordProblem('12345678'), 'no_letter');
});

test('B2: a form with an 8-character password is accepted', T, () => {
  assert.strictEqual(check({ password: 'pa55word' }).ok, true);
});

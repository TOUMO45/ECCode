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
const fields = (r) => (r.errors || []).map((e) => e.field);

test('B3: an invalid username is listed before a password without a digit', T, () => {
  assert.deepStrictEqual(check({ username: 'ab', password: 'abcdefghij' }).errors, [
    { field: 'username', code: 'invalid' },
    { field: 'password', code: 'no_digit' },
  ]);
});

test('B3: a taken username is listed before a password without a letter', T, () => {
  assert.deepStrictEqual(check({ username: 'dana', password: '1234567890' }, ['dana']).errors, [
    { field: 'username', code: 'taken' },
    { field: 'password', code: 'no_letter' },
  ]);
});

test('B3: four wrong fields are listed email, username, password, birth', T, () => {
  const r = check({ email: 'nope', username: '9lives', password: 'abcdefghij', birth: '2020-13-01' });
  assert.deepStrictEqual(fields(r), ['email', 'username', 'password', 'birth']);
});

test('B3: username, password and birth errors keep their order', T, () => {
  const r = check({ username: '_x_', password: 'qwertyuiop', birth: '2015-06-01' });
  assert.deepStrictEqual(fields(r), ['username', 'password', 'birth']);
});

test('B3: a long username is listed before a password of digits only', T, () => {
  const r = check({ username: 'Way too long a username here', password: '0987654321' });
  assert.deepStrictEqual(fields(r), ['username', 'password']);
});

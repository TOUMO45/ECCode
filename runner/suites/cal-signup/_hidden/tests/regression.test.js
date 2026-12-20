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

test('regression: a good form gives the cleaned value', T, () => {
  const r = check({ email: 'Dana@Example.COM', username: '  Dana   Reed ' });
  assert.deepStrictEqual(r, { ok: true, value: { email: 'dana@example.com', username: 'Dana Reed', birth: '1985-02-14' } });
});

test('regression: a username of 2 characters is invalid', T, () => {
  assert.deepStrictEqual(check({ username: 'Al' }).errors, [{ field: 'username', code: 'invalid' }]);
});

test('regression: a username with a sign other than _ and - is invalid', T, () => {
  assert.deepStrictEqual(check({ username: 'dana!' }).errors, [{ field: 'username', code: 'invalid' }]);
});

test('regression: a password without a digit is refused', T, () => {
  assert.deepStrictEqual(check({ password: 'nodigitshere' }).errors, [{ field: 'password', code: 'no_digit' }]);
});

test('regression: a password without a letter is refused', T, () => {
  assert.deepStrictEqual(check({ password: '1234567890' }).errors, [{ field: 'password', code: 'no_letter' }]);
});

test('regression: a short password is too_short', T, () => {
  assert.deepStrictEqual(check({ password: 'ab1' }).errors, [{ field: 'password', code: 'too_short' }]);
});

test('regression: 30 February is not a real day', T, () => {
  assert.deepStrictEqual(check({ birth: '2007-02-30' }).errors, [{ field: 'birth', code: 'invalid' }]);
});

test('regression: a person who turns 18 next year is too young', T, () => {
  assert.deepStrictEqual(check({ birth: '2008-12-01' }).errors, [{ field: 'birth', code: 'too_young' }]);
});

test('regression: an email without a dot in the domain is invalid', T, () => {
  assert.deepStrictEqual(check({ email: 'dana@localhost' }).errors, [{ field: 'email', code: 'invalid' }]);
});

test('regression: a username taken in the same case is refused', T, () => {
  assert.deepStrictEqual(check({ username: 'dana' }, ['bob', 'dana']).errors, [{ field: 'username', code: 'taken' }]);
});

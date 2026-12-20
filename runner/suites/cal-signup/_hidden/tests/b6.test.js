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

test('B6: a person is 18 on their 18th birthday', T, () => {
  assert.strictEqual(load().ageOn('2008-06-15', '2026-06-15'), 18);
});

test('B6: a person is 30 on their 30th birthday', T, () => {
  assert.strictEqual(load().ageOn('2000-01-01', '2030-01-01'), 30);
});

test('B6: a person is 18 on a 31 December birthday', T, () => {
  assert.strictEqual(load().ageOn('2008-12-31', '2026-12-31'), 18);
});

test('B6: a form on the 18th birthday is accepted', T, () => {
  assert.strictEqual(check({ birth: '2008-11-05' }).ok, true);
});

test('B6: a form on the 18th birthday in March is accepted', T, () => {
  assert.strictEqual(check({ birth: '2008-03-01' }, [], '2026-03-01').ok, true);
});

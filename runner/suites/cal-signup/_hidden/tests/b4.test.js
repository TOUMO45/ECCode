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

test('B4: anna is taken when Anna is', T, () => {
  assert.strictEqual(load().isTaken('anna', ['Anna']), true);
});

test('B4: Anna is taken when ANNA is, among other names', T, () => {
  assert.strictEqual(load().isTaken('Anna', ['Carl', 'ANNA']), true);
});

test('B4: a form with a taken name in other case is refused', T, () => {
  assert.deepStrictEqual(check({ username: 'ANNA' }, ['anna']).errors, [{ field: 'username', code: 'taken' }]);
});

test('B4: case is ignored for names with digits and signs', T, () => {
  assert.deepStrictEqual(check({ username: 'Bob_1' }, ['bob_1']).errors, [{ field: 'username', code: 'taken' }]);
});

test('B4: case is ignored for names with spaces', T, () => {
  assert.strictEqual(check({ username: 'Mary  Ann' }, ['mary ann']).ok, false);
});

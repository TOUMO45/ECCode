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

test('B5: an email pasted with spaces around it is accepted', T, () => {
  assert.strictEqual(check({ email: '  ann@example.com ' }).ok, true);
});

test('B5: the stored email has no spaces around it', T, () => {
  const r = check({ email: ' Ann@Example.com  ' });
  assert.strictEqual(r.value && r.value.email, 'ann@example.com');
});

test('B5: normEmail removes a newline and spaces', T, () => {
  assert.strictEqual(load().normEmail(' Bo@X.io\n'), 'bo@x.io');
});

test('B5: an email pasted with a tab before it is accepted', T, () => {
  assert.strictEqual(check({ email: '\tcarl@site.org' }).ok, true);
});

test('B5: an email with trailing spaces is accepted', T, () => {
  assert.strictEqual(check({ email: 'dee@site.net   ' }).ok, true);
});

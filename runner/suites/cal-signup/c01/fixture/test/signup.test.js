'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { validateSignup, isEmail, passwordProblem, normName } = require('../index.js');

const TODAY = '2026-12-20';
const GOOD = { email: 'ann@example.com', username: 'Ann', password: 'correct9horse', birth: '1990-04-20' };

test('validateSignup accepts a good form', () => {
  const r = validateSignup(GOOD, { today: TODAY, taken: ['bob'] });
  assert.deepStrictEqual(r, { ok: true, value: { email: 'ann@example.com', username: 'Ann', birth: '1990-04-20' } });
});

test('validateSignup refuses a person under 18', () => {
  const r = validateSignup({ ...GOOD, birth: '2010-01-01' }, { today: TODAY, taken: [] });
  assert.deepStrictEqual(r, { ok: false, errors: [{ field: 'birth', code: 'too_young' }] });
});

test('normName collapses the spaces inside a name', () => {
  assert.strictEqual(normName('  Ann   Lee '), 'Ann Lee');
});

test('isEmail accepts a plus sign in the local part', () => {
  assert.strictEqual(isEmail('a+b@x.io'), true);
});

test('passwordProblem accepts a password of 8 characters', () => {
  assert.strictEqual(passwordProblem('secret12'), null);
});

test('passwordProblem wants a digit', () => {
  assert.strictEqual(passwordProblem('secretpassword'), 'no_digit');
});

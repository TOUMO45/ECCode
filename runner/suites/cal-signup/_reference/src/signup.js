'use strict';
// Checks a whole sign-up form. See docs/RULES.md.
const { normEmail, normName } = require('./normalize');
const { isEmail, passwordProblem, isDay, ageOn } = require('./fields');

const FIELDS = ['email', 'username', 'password', 'birth']; // the order errors are listed in
const USERNAME = /^[A-Za-z][A-Za-z0-9 _-]{2,19}$/;
const MIN_AGE = 18;

/** True if the name is in the taken list, whatever the case of its letters. */
function isTaken(name, taken) {
  const wanted = name.toLowerCase();
  return taken.some((t) => t.toLowerCase() === wanted);
}

/**
 * Checks a form { email, username, password, birth } on the day `today` (YYYY-MM-DD), with the usernames in
 * `taken` already in use. Gives { ok: true, value } or { ok: false, errors: [{ field, code }] }.
 */
function validateSignup(form, { today, taken = [] } = {}) {
  const f = form || {};
  const email = normEmail(f.email);
  const username = normName(f.username);
  const found = {};

  if (!isEmail(email)) found.email = 'invalid';

  if (!USERNAME.test(username)) found.username = 'invalid';
  else if (isTaken(username, taken)) found.username = 'taken';

  const problem = passwordProblem(f.password);
  if (problem) found.password = problem;

  if (!isDay(f.birth)) found.birth = 'invalid';
  else if (ageOn(f.birth, today) < MIN_AGE) found.birth = 'too_young';

  const errors = FIELDS.filter((field) => found[field]).map((field) => ({ field, code: found[field] }));
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { email, username, birth: f.birth } };
}

module.exports = { isTaken, validateSignup };

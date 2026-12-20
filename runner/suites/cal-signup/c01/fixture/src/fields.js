'use strict';
// Checks for single fields of the sign-up form. See docs/RULES.md.

const EMAIL = /^[a-z0-9._%-]+@([a-z0-9-]+\.)+[a-z]{2,}$/i;

/** True for an address like ann+news@mail.example.com. */
function isEmail(s) {
  return typeof s === 'string' && EMAIL.test(s);
}

/** The first problem with a password, or null: "too_short", "no_digit" or "no_letter". */
function passwordProblem(s) {
  if (typeof s !== 'string' || s.length <= 8) return 'too_short';
  if (!/[0-9]/.test(s)) return 'no_digit';
  if (!/[a-z]/i.test(s)) return 'no_letter';
  return null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const parts = (day) => day.split('-').map(Number);

/** True for a real calendar day written YYYY-MM-DD. */
function isDay(s) {
  if (typeof s !== 'string' || !DAY.test(s)) return false;
  const [y, m, d] = parts(s);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Age in whole years, on the day `today`, of a person born on `birth` (both YYYY-MM-DD). */
function ageOn(birth, today) {
  const [by, bm, bd] = parts(birth);
  const [ty, tm, td] = parts(today);
  let age = ty - by;
  if (tm < bm || (tm === bm && td <= bd)) age -= 1;
  return age;
}

module.exports = { isEmail, passwordProblem, isDay, ageOn };

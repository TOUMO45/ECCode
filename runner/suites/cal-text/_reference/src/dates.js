'use strict';
// Calendar days written YYYY-MM-DD. They are UTC calendar days: no time and no time zone. See docs/RULES.md.

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** The number of days in month m (1 to 12) of year y. */
function daysInMonth(y, m) {
  return m === 2 && isLeap(y) ? 29 : DAYS_IN_MONTH[m - 1];
}

/** { y, m, d } of a day written YYYY-MM-DD. Throws a RangeError for anything else. */
function parseDay(s) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!match) throw new RangeError(`not a day: ${s}`);
  const [y, m, d] = match.slice(1).map(Number);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) throw new RangeError(`no such day: ${s}`);
  return { y, m, d };
}

const pad = (n, size) => String(n).padStart(size, '0');
const format = (y, m, d) => `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;

/** The day n days after `day`; n may be negative. */
function addDays(day, n) {
  let { y, m, d } = parseDay(day);
  d += n;
  while (d > daysInMonth(y, m)) {
    d -= daysInMonth(y, m);
    m += 1;
    if (m > 12) [y, m] = [y + 1, 1];
  }
  while (d < 1) {
    m -= 1;
    if (m < 1) [y, m] = [y - 1, 12];
    d += daysInMonth(y, m);
  }
  return format(y, m, d);
}

const utc = (day) => {
  const { y, m, d } = parseDay(day);
  return Date.UTC(y, m - 1, d);
};

/** The number of days from a to b: 1 from a day to the next, negative when b is before a. */
function daysBetween(a, b) {
  return Math.round((utc(b) - utc(a)) / MS_PER_DAY);
}

/** The English name of the day of the week, "Monday" to "Sunday". */
function weekday(day) {
  return NAMES[new Date(utc(day)).getUTCDay()];
}

module.exports = { parseDay, addDays, daysBetween, daysInMonth, weekday };

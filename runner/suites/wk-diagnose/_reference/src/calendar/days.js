'use strict';
// Calendar dates as day numbers: whole days since 1970-01-01. A day number has no time of day and no time
// zone, so date arithmetic is integer arithmetic. Conversions go through Date.UTC and the getUTC* methods
// only, never through the machine's local time zone (docs/calendar.md: no time zones anywhere).
const { fail } = require('../errors');

const MS_PER_DAY = 86400000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad2 = (n) => String(n).padStart(2, '0');

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Days in month `month` (1-12) of `year`. */
function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  // The knuckle rule: 31 days for Jan, Mar, May, Jul, Aug, Oct, Dec; 30 for the others.
  return 31 - (((month - 1) % 7) % 2);
}

/** The day number of year-month-day. No validation: dayFromParts(2026, 2, 30) is 2 March. */
function dayFromParts(year, month, day) {
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}

/** Day number -> 'YYYY-MM-DD'. */
function formatDay(day) {
  const d = new Date(day * MS_PER_DAY);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** 'YYYY-MM-DD' -> day number. Anything else, or a date that does not exist (2026-02-30), is INVALID_INPUT. */
function parseDate(text, what = 'date') {
  const m = typeof text === 'string' ? DATE_RE.exec(text) : null;
  if (!m) fail('INVALID_INPUT', `${what} must be a date YYYY-MM-DD, got ${JSON.stringify(text)}`);
  const day = dayFromParts(Number(m[1]), Number(m[2]), Number(m[3]));
  // Date.UTC rolls 2026-02-30 over to 2026-03-02; a round trip catches it.
  if (formatDay(day) !== text) fail('INVALID_INPUT', `${what} ${text} is not a calendar date`);
  return day;
}

function isDateString(text) {
  if (typeof text !== 'string' || !DATE_RE.test(text)) return false;
  const m = DATE_RE.exec(text);
  return formatDay(dayFromParts(Number(m[1]), Number(m[2]), Number(m[3]))) === text;
}

/** 0 = Sunday ... 6 = Saturday. 1970-01-01 (day 0) was a Thursday. */
function weekday(day) {
  return (((day + 4) % 7) + 7) % 7;
}

function weekdayName(day) {
  return WEEKDAY_NAMES[weekday(day)];
}

/** 'Mon' -> 1 ... ; undefined for anything else. */
function weekdayNumber(name) {
  const i = WEEKDAY_NAMES.indexOf(name);
  return i < 0 ? undefined : i;
}

/** Monday to Friday. Says nothing about holidays: see DepotCalendar.isWorkingDay for that. */
function isWeekday(day) {
  const w = weekday(day);
  return w >= 1 && w <= 5;
}

/** 'YYYY-MM' -> { year, month }; INVALID_INPUT otherwise. */
function parseMonth(text, what = 'month') {
  const m = typeof text === 'string' ? MONTH_RE.exec(text) : null;
  const month = m && Number(m[2]);
  if (!m || month < 1 || month > 12) fail('INVALID_INPUT', `${what} must be YYYY-MM, got ${JSON.stringify(text)}`);
  return { year: Number(m[1]), month };
}

/** The first and last day (both included) of month 'YYYY-MM', as day numbers. */
function monthRange(text) {
  const { year, month } = parseMonth(text);
  return { first: dayFromParts(year, month, 1), last: dayFromParts(year, month, daysInMonth(year, month)) };
}

/** Day number -> 'YYYY-MM', the month it falls in. */
function monthKey(day) {
  return formatDay(day).slice(0, 7);
}

/** All day numbers of month 'YYYY-MM', in order. */
function daysOfMonth(text) {
  const { first, last } = monthRange(text);
  const out = [];
  for (let d = first; d <= last; d++) out.push(d);
  return out;
}

module.exports = {
  MS_PER_DAY,
  WEEKDAY_NAMES,
  isLeapYear,
  daysInMonth,
  dayFromParts,
  formatDay,
  parseDate,
  isDateString,
  weekday,
  weekdayName,
  weekdayNumber,
  isWeekday,
  parseMonth,
  monthRange,
  monthKey,
  daysOfMonth,
};

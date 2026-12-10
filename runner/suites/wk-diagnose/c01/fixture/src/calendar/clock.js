'use strict';
// Wall-clock times and timestamps. A time is 'HH:MM' (00:00 to 23:59); a timestamp is 'YYYY-MM-DDTHH:MM'.
// Both are the local time of the depot where the event happens, and stay that way: tidelane never converts
// between time zones (docs/calendar.md). A timestamp is held as { day, minutes } with minutes after midnight.
const { fail } = require('../errors');
const { parseDate, formatDay } = require('./days');

const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const STAMP_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/;
const MINUTES_PER_DAY = 1440;

/** 'HH:MM' -> minutes after midnight. */
function parseClock(text, what = 'time') {
  const m = typeof text === 'string' ? CLOCK_RE.exec(text) : null;
  if (!m) fail('INVALID_INPUT', `${what} must be a time HH:MM, got ${JSON.stringify(text)}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** minutes after midnight -> 'HH:MM'. */
function formatClock(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** 'YYYY-MM-DDTHH:MM' -> { day, minutes }. Seconds and zone suffixes ('Z', '+01:00') are not accepted. */
function parseStamp(text, what = 'timestamp') {
  const m = typeof text === 'string' ? STAMP_RE.exec(text) : null;
  if (!m) fail('INVALID_INPUT', `${what} must be a timestamp YYYY-MM-DDTHH:MM, got ${JSON.stringify(text)}`);
  return { day: parseDate(m[1], what), minutes: parseClock(m[2], what) };
}

function formatStamp({ day, minutes }) {
  return `${formatDay(day)}T${formatClock(minutes)}`;
}

/** Orders two timestamps: negative when a is earlier. */
function compareStamps(a, b) {
  return a.day - b.day || a.minutes - b.minutes;
}

/** The timestamp at `clock` ('HH:MM') on `day`. */
function at(day, clock) {
  return { day, minutes: parseClock(clock) };
}

module.exports = { MINUTES_PER_DAY, parseClock, formatClock, parseStamp, formatStamp, compareStamps, at };

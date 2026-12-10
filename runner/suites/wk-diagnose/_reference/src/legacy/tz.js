'use strict';
// DEPRECATED (tidelane 1.x). The 1.x API took timestamps in UTC and converted them to depot-local time here.
// Since 2.0 every time is depot-local and nothing is converted (docs/calendar.md). Kept for the reporting
// team's re-print of 2025 statements; nothing in src/ uses it.

const OFFSETS = Object.freeze({
  PT: { standard: 0, summer: 60 },
  ES: { standard: 60, summer: 120 },
});

/** Last Sunday of a month (1-12) of a year, as a UTC day number. */
function lastSunday(year, month) {
  const lastDay = new Date(Date.UTC(year, month, 0));
  const back = lastDay.getUTCDay();
  return Date.UTC(year, month - 1, lastDay.getUTCDate() - back) / 86400000;
}

/** EU summer time: from 01:00 UTC on the last Sunday of March to 01:00 UTC on the last Sunday of October. */
function isSummerTime(utcMs) {
  const year = new Date(utcMs).getUTCFullYear();
  const start = lastSunday(year, 3) * 86400000 + 3600000;
  const end = lastSunday(year, 10) * 86400000 + 3600000;
  return utcMs >= start && utcMs < end;
}

/** Minutes to add to UTC to get local time in `country` at `utcMs`. */
function offsetMinutes(country, utcMs) {
  const o = OFFSETS[country];
  if (!o) throw new Error(`no offsets for ${country}`);
  return isSummerTime(utcMs) ? o.summer : o.standard;
}

/** '2025-06-17T15:20Z' (UTC) -> '2025-06-17T16:20' (local at a depot in `country`). */
function utcToLocal(stamp, country) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})Z$/.exec(stamp);
  if (!m) throw new Error(`not a UTC stamp: ${stamp}`);
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const local = new Date(utc + offsetMinutes(country, utc) * 60000);
  const p = (n) => String(n).padStart(2, '0');
  return `${local.getUTCFullYear()}-${p(local.getUTCMonth() + 1)}-${p(local.getUTCDate())}T${p(local.getUTCHours())}:${p(local.getUTCMinutes())}`;
}

/** The reverse of utcToLocal (ambiguous in the repeated autumn hour; 1.x took the first). */
function localToUtc(stamp, country) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(stamp);
  if (!m) throw new Error(`not a local stamp: ${stamp}`);
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const guess = naive - offsetMinutes(country, naive) * 60000;
  const utc = naive - offsetMinutes(country, guess) * 60000;
  const d = new Date(utc);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}Z`;
}

module.exports = { utcToLocal, localToUtc, offsetMinutes, isSummerTime };

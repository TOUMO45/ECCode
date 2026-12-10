'use strict';
// The working-day calendar of one depot (docs/calendar.md). Days are day numbers (calendar/days.js).
const { isWeekday, formatDay, parseDate } = require('./days');
const { fail } = require('../errors');

// Far more than any real gap between two working days; stops a broken calendar from looping forever.
const MAX_GAP_DAYS = 366;

class DepotCalendar {
  /** @param {string} code depot code; @param {Set<number>} holidays the depot's holidays */
  constructor(code, holidays) {
    this.code = code;
    this.holidays = holidays;
  }

  /** Monday to Friday and not a holiday at this depot. */
  isWorkingDay(day) {
    return isWeekday(day) && !this.holidays.has(day);
  }

  /** The first working day after `day` (never `day` itself). */
  nextWorkingDay(day) {
    for (let d = day + 1; d <= day + MAX_GAP_DAYS; d++) {
      if (this.isWorkingDay(d)) return d;
    }
    return fail('INVALID_CATALOG', `depot ${this.code} has no working day within a year after ${formatDay(day)}`);
  }

  /** The n-th working day after `day`; `day` itself is never counted. n = 0 gives `day`. */
  addWorkingDays(day, n) {
    if (!Number.isInteger(n) || n < 0) throw new TypeError(`working days must be a whole number >= 0, got ${n}`);
    let d = day;
    for (let i = 0; i < n; i++) d = this.nextWorkingDay(d);
    return d;
  }

  /** Working days after `from` and on or before `to`; 0 when `to` is not after `from`. */
  workingDaysBetween(from, to) {
    let n = 0;
    for (let d = from + 1; d <= to; d++) {
      if (this.isWorkingDay(d)) n++;
    }
    return n;
  }

  /** The same calendar with 'YYYY-MM-DD' strings in and out (the public API, docs/api.md). */
  publicView() {
    const date = (text, what) => parseDate(text, what);
    return Object.freeze({
      code: this.code,
      isWorkingDay: (text) => this.isWorkingDay(date(text, 'date')),
      addWorkingDays: (text, n) => {
        if (!Number.isInteger(n) || n < 0) fail('INVALID_INPUT', `n must be a whole number >= 0, got ${n}`);
        return formatDay(this.addWorkingDays(date(text, 'date'), n));
      },
      workingDaysBetween: (from, to) => this.workingDaysBetween(date(from, 'from'), date(to, 'to')),
    });
  }
}

module.exports = { DepotCalendar };

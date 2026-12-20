'use strict';
// The weekly report of the team diary. See docs/RULES.md.
const { slugify } = require('./slug');
const { addDays, weekday } = require('./dates');
const { wrapText } = require('./wrap');

const WIDTH = 40;

/** Earliest first. Times are written HH:MM, so they compare as strings. */
const byTime = (a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0);

/** The lines of one entry: its time and text, wrapped. */
function entryLines({ time, text }) {
  return wrapText(`${time} ${text}`, WIDTH).map((line, i) => (i === 0 ? `- ${line}` : `  ${line}`));
}

/** The report of the 7 days from startDay, for entries { day, time, text }. */
function weekReport(entries, startDay) {
  const out = [`Week of ${startDay}`];
  for (let i = 0; i < 7; i++) {
    const day = addDays(startDay, i);
    const name = weekday(day);
    out.push('', `## ${name} ${day} {#${slugify(`${name} ${day}`)}}`);
    const todays = entries.filter((e) => e.day === day).sort(byTime);
    if (todays.length === 0) out.push('(nothing)');
    for (const entry of todays) out.push(...entryLines(entry));
  }
  return `${out.join('\n')}\n`;
}

module.exports = { weekReport };

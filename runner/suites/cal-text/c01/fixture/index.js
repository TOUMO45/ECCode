'use strict';
// daynote: text and date helpers, and the weekly report of a team diary. docs/RULES.md is the contract.
const { slugify } = require('./src/slug');
const { parseDay, addDays, daysBetween, daysInMonth, weekday } = require('./src/dates');
const { wrapText } = require('./src/wrap');
const { weekReport } = require('./src/report');

module.exports = { slugify, parseDay, addDays, daysBetween, daysInMonth, weekday, wrapText, weekReport };

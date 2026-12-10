'use strict';
// DEPRECATED (tidelane 1.x): the 2025 holidays, hard-coded. Since 2.0 holidays live in data/holidays.json
// (national per country plus local per depot, docs/calendar.md). Kept for the re-print of 2025 statements;
// nothing in src/ uses it.

const NATIONAL_2025 = Object.freeze({
  PT: ['2025-01-01', '2025-04-18', '2025-04-20', '2025-04-25', '2025-05-01', '2025-06-10', '2025-06-19', '2025-08-15', '2025-10-05', '2025-11-01', '2025-12-01', '2025-12-08', '2025-12-25'],
  ES: ['2025-01-01', '2025-01-06', '2025-04-18', '2025-05-01', '2025-08-15', '2025-11-01', '2025-12-06', '2025-12-08', '2025-12-25'],
});

// 1.x had one list per country: regional holidays were added to the whole country.
const REGIONAL_2025 = Object.freeze({
  PT: ['2025-06-13', '2025-06-24'],
  ES: ['2025-04-17', '2025-05-02', '2025-05-15', '2025-09-11', '2025-09-24'],
});

function holidays2025(country) {
  return [...(NATIONAL_2025[country] || []), ...(REGIONAL_2025[country] || [])].sort();
}

function isHoliday2025(country, date) {
  return holidays2025(country).includes(date);
}

module.exports = { holidays2025, isHoliday2025 };

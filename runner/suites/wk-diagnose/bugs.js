'use strict';
// The planted causes of the four tickets (ticket 1 has two), as exact edits from the reference (fixed) to
// the fixture (buggy).
// build-fixture.js applies all of them; validate.js applies subsets to check that each ticket's tests need
// every cause of that ticket, and no cause of another ticket.

module.exports = [
  {
    id: 'B1-rounding',
    ticket: 1,
    file: 'src/money/arith.js',
    fixed: `  const n = a * b;
  const sign = n < 0 ? -1 : 1;
  const abs = Math.abs(n);
  const q = Math.floor(abs / d);
  const r = abs - q * d;
  const v = 2 * r >= d ? q + 1 : q;
  return sign * v || 0; // never -0
`,
    buggy: `  const n = a * b;
  const q = Math.floor(n / d);
  const r = n - q * d; // 0 <= r < d, for negative n too
  return 2 * r >= d ? q + 1 : q;
`,
  },
  {
    id: 'B1-holidays',
    ticket: 1,
    file: 'src/calendar/holidays.js',
    fixed: `  // Parse each country's list once; every depot then gets its own copy.
  const byCountry = new Map();
  const sets = new Map();
  for (const depot of depots) {
    if (!byCountry.has(depot.country)) {
      byCountry.set(depot.country, dateList(national[depot.country], \`national.\${depot.country}\`));
    }
    const days = new Set(byCountry.get(depot.country));
`,
    buggy: `  // Parse each country's list once.
  const byCountry = new Map();
  const sets = new Map();
  for (const depot of depots) {
    if (!byCountry.has(depot.country)) {
      byCountry.set(depot.country, new Set(dateList(national[depot.country], \`national.\${depot.country}\`)));
    }
    const days = byCountry.get(depot.country);
`,
  },
  {
    id: 'B2-cutoff',
    ticket: 2,
    file: 'src/catalog/depots.js',
    fixed: `const DEPOT_FIELDS = ['code', 'name', 'country', 'cutoff'];`,
    buggy: `const DEPOT_FIELDS = ['code', 'name', 'country', 'cutOff'];`,
  },
  {
    id: 'B3-segregation',
    ticket: 3,
    file: 'src/dg/table.js',
    fixed: `      if (!out.has(b)) out.set(b, new Set());
      out.get(b).add(a);
`,
    buggy: `      const back = out.get(b);
      if (back) back.add(a);
`,
  },
  {
    id: 'B4-month-length',
    ticket: 4,
    file: 'src/calendar/days.js',
    fixed: `  return 31 - (((month - 1) % 7) % 2);`,
    buggy: `  return 31 - (((month - 1) % 2) % 7);`,
  },
];

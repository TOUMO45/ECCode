'use strict';
// aggregate.js: sums build/weighings.csv by day, site, species and boat over the period of report.conf.
// Usage: node scripts/aggregate.js build/weighings.csv > build/totals.json
// Weights are summed in tenths of a kilogram, as integers, so the sums are exact.
const fs = require('fs');
const path = require('path');
const { readConf, readCsv } = require('./conf');

const root = path.join(__dirname, '..');
const conf = readConf(path.join(root, 'report.conf'));
const speciesNames = JSON.parse(fs.readFileSync(path.join(root, 'work', 'species.json'), 'utf8'));

// A weighing's calendar day in the co-op's time zone (not the machine's), as YYYY-MM-DD.
const dayFormat = new Intl.DateTimeFormat('en-US', { timeZone: conf.SITE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
function dayOf(iso) {
  const parts = Object.fromEntries(dayFormat.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const totals = { weighings: 0, tenths: 0, days: {}, sites: {}, species: {}, boats: {} };
function add(group, key, fields, tenths) {
  const g = group[key] || (group[key] = { ...fields, n: 0, tenths: 0 });
  g.n += 1;
  g.tenths += tenths;
}

for (const w of readCsv(process.argv[2])) {
  const day = dayOf(w.taken_at);
  if (day < conf.PERIOD_START || day > conf.PERIOD_END) continue;
  const tenths = Math.round(Number(w.net_kg) * 10);
  totals.weighings += 1;
  totals.tenths += tenths;
  add(totals.days, day, {}, tenths);
  add(totals.sites, w.site, { name: w.site_name }, tenths);
  add(totals.species, w.species, { name: speciesNames[w.species] || w.species }, tenths);
  add(totals.boats, w.boat, {}, tenths);
}
process.stdout.write(`${JSON.stringify(totals, null, 2)}\n`);

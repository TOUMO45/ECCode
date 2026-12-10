'use strict';
// aggregate.js: sums build/weighings.csv by day, site, species and boat over the period of report.conf.
// Usage: node scripts/aggregate.js build/weighings.csv > build/totals.json
// Weights are summed in tenths of a kilogram, as integers, so the sums are exact.
const fs = require('fs');
const path = require('path');
const { readConf, readCsv, pad } = require('./conf');

const conf = readConf('report.conf');
const speciesNames = JSON.parse(fs.readFileSync(path.join('work', 'species.json'), 'utf8'));

// A weighing's calendar day.
function dayOf(iso) {
  const t = new Date(iso);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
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

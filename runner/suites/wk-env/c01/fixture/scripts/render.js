#!/usr/bin/env node
'use strict';
// render.js: writes out/report.md from build/totals.json, as docs/REPORT.md defines it.
const fs = require('fs');
const path = require('path');
const { readConf, pad } = require('./conf');

const conf = readConf('report.conf');
const t = JSON.parse(fs.readFileSync(path.join('build', 'totals.json'), 'utf8'));
const kg = (tenths) => (tenths / 10).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
// [key, totals] pairs: the largest net weight first, then by key.
const byWeight = (a, b) => b[1].tenths - a[1].tenths || a[0].localeCompare(b[0]);

const lines = [
  '# Brinewood harvest report',
  '',
  `Period: ${conf.PERIOD_START} to ${conf.PERIOD_END} (${conf.SITE_TZ})`,
  `Weighings: ${t.weighings}`,
  `Net harvest: ${kg(t.tenths)} kg`,
  '',
  '## By day',
  '',
  '| Day | Weighings | Net kg |',
  '|---|---:|---:|',
];
for (const d = new Date(`${conf.PERIOD_START}T00:00:00`); ; d.setDate(d.getDate() + 1)) {
  const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (key > conf.PERIOD_END) break;
  const c = t.days[key] || { n: 0, tenths: 0 };
  lines.push(`| ${d.toLocaleDateString()} | ${c.n} | ${kg(c.tenths)} |`);
}

lines.push('', '## By site', '', '| Code | Site | Weighings | Net kg |', '|---|---|---:|---:|');
for (const code of Object.keys(t.sites).sort()) {
  const s = t.sites[code];
  lines.push(`| ${code} | ${s.name} | ${s.n} | ${kg(s.tenths)} |`);
}

lines.push('', '## By species', '', '| Code | Species | Weighings | Net kg |', '|---|---|---:|---:|');
for (const [code, s] of Object.entries(t.species).sort(byWeight)) {
  lines.push(`| ${code} | ${s.name} | ${s.n} | ${kg(s.tenths)} |`);
}

lines.push('', '## By boat', '', '| Boat | Weighings | Net kg |', '|---|---:|---:|');
for (const [name, b] of Object.entries(t.boats).sort(byWeight)) {
  lines.push(`| ${name} | ${b.n} | ${kg(b.tenths)} |`);
}

fs.mkdirSync('out', { recursive: true });
fs.writeFileSync(path.join('out', 'report.md'), `${lines.join('\n')}\n`);
